"""Parfumo CSV → catalog.json.gz + report.md (docs/design.md 7절).

실제 데이터:  py pipeline/build_catalog.py
가짜 데이터:  py pipeline/build_catalog.py --fixture
(앱 폴더에서 실행. Python 기본 기능만 씀)
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import hmac
import json
import math
import os
from collections import Counter, defaultdict
from collections.abc import Collection
from dataclasses import dataclass, field
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))  # 같은 폴더의 규칙 파일
import catalog_rules as R  # noqa: E402
import decant_join as D  # noqa: E402

APP_DIR = Path(__file__).resolve().parent.parent
ENGINE_VERSION = 8  # v8: 강도 없는 향수에 P1 추정치(pipeline/estimate.py), 앱 계산은 그대로 · v7: 어코드·노트 강도(Decant), 일치도 × 강도 몫, 선호를 뺀 등급 · v6: 강 3.0 · v5: 프로필 = 함께 든 노트의 몫 빼기 + 복사 오류 제외 · 2026-10-31 v3: 프로필 특징 강조(PPMI)·최소 등장 수 20, 강 2.0, 등급 0.87/0.79 · v4: 어코드 0.35 : 노트 0.55


@dataclass
class Perfume:
    key: str
    brand: str
    name: str
    year: int | None
    concentration: str | None
    rating: float | None
    rating_count: int
    accords: list[str]
    layers: dict[str, list[str]]  # top/middle/base → note keys (순서 유지, 중복 제거)
    perfumers: tuple[str, ...] = ()

    @property
    def all_notes(self) -> set[str]:
        return {n for ns in self.layers.values() for n in ns}


@dataclass
class BuildResult:
    catalog: dict
    report: dict = field(default_factory=dict)


def clean_perfume_name(name: str, brand: str, year: int | None, concentration: str | None) -> str:
    """이름 끝이 그 향수 자신의 " 브랜드 연도 농도" / " 브랜드 연도" / " 브랜드 농도"와 정확히 같을 때만 잘라 낸다(2026-11-13 담당자 결정).
    브랜드만 붙은 끝(" 브랜드")은 자르지 않는다 — "212 Carolina Verrata"·"1270 Fravin"처럼 진짜 이름이다(실제 32개).
    자른 뒤 이름이 비면 그대로 둔다. 앱 app/src/catalog/perfumeNames.ts와 같은 규칙."""
    ends = []
    if year and concentration:
        ends.append(f" {brand} {year} {concentration}")
    if year:
        ends.append(f" {brand} {year}")
    if concentration:
        ends.append(f" {brand} {concentration}")
    for end in ends:
        if name.endswith(end) and name[: -len(end)].strip():
            return name[: -len(end)].rstrip()
    return name


def perfume_name_fields(name: str, brand: str, year: int | None, concentration: str | None) -> dict:
    """카탈로그 줄의 이름 칸: 정리한 name, 바뀌었으면 원래 이름 nameRaw"""
    clean = clean_perfume_name(name, brand, year, concentration)
    return {"name": clean} if clean == name else {"name": clean, "nameRaw": name}


def _int(v):
    return None if R.is_na(v) else int(float(v))


def _float(v):
    return None if R.is_na(v) else float(v)


def read_csv(path: Path) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


SECRET_ENV = "SCENT_KEY_SECRET"


def key_hash(key: str) -> str:
    """정리 목록의 향수 key를 비밀 키를 섞은 HMAC으로 둔다 (2026-11-04). 원본 주소는 공개라 키 없는 해시는 되돌릴 수 있다."""
    secret = os.environ.get(SECRET_ENV)
    if not secret:
        raise SystemExit(f"환경 변수 {SECRET_ENV}가 없습니다. 설정 방법은 저장소 README의 '데이터 정리 목록의 비밀 키'를 보세요.")
    return hmac.new(secret.encode("utf-8"), key.encode("utf-8"), hashlib.sha256).hexdigest()


def read_key_hashes(path: Path) -> set[str]:
    return {r["key_hmac"] for r in read_csv(path)}


def keys_from_hashes(rows: list[dict], path: Path) -> set[str]:
    """해시 목록 → 원본의 향수 key. 원본에서 못 찾는 항목이 있으면 멈춘다."""
    hashes = read_key_hashes(path)
    keys = {k for k in (R.perfume_key(r["URL"]) for r in rows) if key_hash(k) in hashes}
    if len(keys) != len(hashes):
        raise SystemExit(f"{path.name}: {len(hashes)}개 중 원본에서 찾은 것은 {len(keys)}개입니다. 원본이나 목록이 바뀌었습니다.")
    return keys


def read_aliases(path: Path | None) -> dict[str, str]:
    if path is None or not path.exists():
        return {}
    return {R.note_key(r["alias"]): R.note_key(r["canonical"]) for r in read_csv(path)}


def read_junk(path: Path | None) -> set[str]:
    if path is None or not path.exists():
        return set()
    return {R.note_key(r["note_key"]) for r in read_csv(path)}


def read_overrides(path: Path | None) -> dict[str, str]:
    if path is None or not path.exists():
        return {}
    return {R.note_key(r["note_key"]): r["family_code"].strip() for r in read_csv(path)}


def read_brand_fixes(path: Path | None) -> dict[str, str]:
    """원본의 브랜드 표기 오류 → 바른 이름 (사람이 고친 표, 2026-10-31)"""
    if path is None or not path.exists():
        return {}
    return {r["raw"].strip(): r["fixed"].strip() for r in read_csv(path)}


def read_korean(path: Path | None) -> dict[str, tuple[str, str]]:
    if path is None or not path.exists():
        return {}
    return {
        R.note_key(r["note_key"]): (r["name_ko"].strip(), (r.get("description_ko") or "").strip())
        for r in read_csv(path)
    }


def _perfumers(value: str | None) -> tuple[str, ...]:
    return tuple(sorted(x for x in R.split_list(value) if x))


NEAR_COPY_MAX_VOTE_DIFF = 5  # 실제 데이터의 거의 복사 4쌍은 모두 차이 1~2 (2026-10-31)


COPY_FIELDS = ["set", "kind", "key", "brand", "name", "year", "rating_count", "decision", "reason", "perfumer_clue_brands"]
COPY_PUBLIC_FIELDS = ["set", "kind", "brand", "year", "decision", "reason", "perfumer_clue_brands"]


def public_copy_record(record: dict) -> dict:
    """공개 저장소에 올리는 복사 오류 기록: 향수 이름과 평가 수를 뺀다(사유에 적힌 원본 향수 이름 포함)."""
    public = {k: record[k] for k in COPY_PUBLIC_FIELDS}
    if public["reason"].startswith("복사본 — 원본은 "):
        public["reason"] = "복사본 (" + public["reason"][public["reason"].rindex("(") + 1:]
    return public


def mark_copy_suspects(perfumes: list[Perfume], rows: list[dict], brand_of) -> tuple[list[Perfume], list[dict]]:
    """원본 데이터셋의 복사 오류 (2026-10-31 담당자 결정): 브랜드가 다른데 노트·평가 수·어코드·조향사가 모두 같은 묶음.
    원본 데이터셋(TidyTuesday Parfumo)에서 한 향수의 상세 정보(노트·어코드·평점·조향사)가 다른 향수에 들어간 것으로 보인다.
    묶음 안에서 원본을 가릴 수 있으면 원본만 남기고, 못 가리면 묶음 전체를 후보에서 뺀다(지우지 않고 목록으로 남김).
    원본 가리기: ① 그 조향사가 그 브랜드에서 다른 향수도 만든 향수가 하나뿐이면 그것
                ② 출시 연도가 브랜드의 다른 향수들보다 10년 넘게 이른(말이 안 되는) 향수를 빼고 하나만 남으면 그것
    평가 수·어코드가 다른 묶음(진짜 클론일 수 있음)은 건드리지 않는다."""
    by_brand_perfumer: dict[str, Counter] = defaultdict(Counter)
    years: dict[str, list[int]] = defaultdict(list)
    for r in rows:
        brand = brand_of(r)
        for name in _perfumers(r.get("Perfumers")):
            by_brand_perfumer[brand][name] += 1
        y = _int(r.get("Release_Year"))
        if y:
            years[brand].append(y)

    def related(p: Perfume) -> int:  # 같은 브랜드에서 같은 조향사가 만든 다른 향수 수
        return sum(by_brand_perfumer[p.brand][name] - 1 for name in p.perfumers)

    def implausible_year(p: Perfume) -> bool:
        ys = sorted(years[p.brand])
        return bool(p.year and len(ys) >= 3 and p.year < ys[len(ys) // 10] - 10)

    sets: dict[tuple, list[Perfume]] = defaultdict(list)
    for p in perfumes:
        sig = (tuple(tuple(p.layers[layer]) for layer in ("top", "middle", "base")),
               p.rating_count, tuple(p.accords), p.perfumers)
        sets[sig].append(p)
    excluded: set[str] = set()
    records: list[dict] = []

    def settle(no: int, members: list[Perfume], kind: str) -> None:
        """묶음에서 원본을 가려 원본만 남기고, 못 가리면 묶음째 뺀다. kind: copy(완전 복사) / near_copy(거의 복사)"""
        members = sorted(members, key=lambda p: p.key)
        rel = [p for p in members if related(p) > 0]
        plausible = [p for p in members if not implausible_year(p)]
        if len(rel) == 1:
            original, reason = rel[0], "조향사가 이 브랜드에서 다른 향수도 만듦"
        elif len({p.brand for p in rel}) >= 2:  # 조향사 단서가 양쪽 브랜드에 다 맞으면 못 가린 것 (2026-10-31 담당자 요청)
            original, reason = None, "조향사 단서가 여러 브랜드에 맞음 → 묶음 전체 제외"
        elif len(plausible) == 1:
            original, reason = plausible[0], "다른 향수들은 출시 연도가 브랜드 역사와 맞지 않음"
        else:
            original, reason = None, "원본을 가릴 단서 없음 → 묶음 전체 제외"
        prefix = "" if kind == "copy" else "거의 복사(평가 수만 조금 다름): "
        for p in members:
            keep = p is original
            if not keep:
                excluded.add(p.key)
            why = reason if keep or original is None else f"복사본 — 원본은 {original.brand} — {original.name} ({reason})"
            records.append({"set": no, "key": p.key, "brand": p.brand, "name": p.name, "year": p.year or "",
                            "rating_count": p.rating_count, "kind": kind,
                            "decision": "kept_original" if keep else "excluded",
                            "reason": prefix + why, "perfumer_clue_brands": len({q.brand for q in rel})})

    for no, members in enumerate((m for m in sets.values() if len({p.brand for p in m}) > 1), 1):
        settle(no, members, "copy")
    # 거의 복사 (2026-10-31): 브랜드가 다르고 노트·어코드가 같은데 평가 수만 NEAR_COPY_MAX_VOTE_DIFF 이하로 다름.
    # 수집 시점 차이로 평가 수만 달라진 복사로 보인다. 담당자 결정으로 완전 복사와 같게 원본만 남기거나 묶음째 뺀다
    near: dict[tuple, list[Perfume]] = defaultdict(list)
    for p in perfumes:
        if p.key not in excluded:
            near[(tuple(tuple(sorted(p.layers[layer])) for layer in ("top", "middle", "base")), tuple(p.accords))].append(p)
    no = max((r["set"] for r in records), default=0)
    for members in near.values():
        flagged = list({p.key: p for a in members for b in members
                        if a.brand != b.brand and abs(a.rating_count - b.rating_count) <= NEAR_COPY_MAX_VOTE_DIFF
                        for p in (a, b)}.values())
        if flagged:
            no += 1
            settle(no, flagged, "near_copy")
    return [p for p in perfumes if p.key not in excluded], records


def deconvolve(perfumes: list[Perfume], vec: dict[str, dict[str, float]],
               start: dict[str, dict[str, float]], iterations: int,
               weights: dict[str, dict[str, float]] | None = None) -> dict[str, dict[str, float]]:
    """함께 든 노트의 몫 빼기 (design.md 8-2절, 2026-10-31 담당자 결정, engine v5).
    향수의 어코드 비중 ≈ 그 향수 노트 프로필들의 평균 이라고 보고, 음수 없는 최소제곱으로 노트 프로필을 푼다
    (곱셈 갱신, 특징 강조 프로필에서 출발). 머스크가 든 플로럴 향수의 플로럴은 함께 든 장미·자스민이 가져가고
    머스크에는 자기 몫만 남는다. numpy를 쓴다(pipeline/requirements.txt).
    weights(engine v7): 향수 key → 노트 강도 몫. 없는 향수는 모든 노트를 같은 몫으로 본다."""
    import numpy as np

    keys = sorted(start)
    idx = {k: i for i, k in enumerate(keys)}
    Y = np.array([[vec[p.key].get(a, 0.0) / 100.0 for a in R.ACCORD_KEYS] for p in perfumes])
    X = np.zeros((len(perfumes), len(keys)))
    for row, p in enumerate(perfumes):
        notes = p.all_notes
        share = (weights or {}).get(p.key)
        for k in notes:
            X[row, idx[k]] = share[k] if share else 1.0 / len(notes)
    F = np.array([[start[k][a] for a in R.ACCORD_KEYS] for k in keys])
    F = F / np.maximum(F.sum(axis=1, keepdims=True), 1e-12) + 1e-3
    XtY, XtX = X.T @ Y, X.T @ X
    for _ in range(iterations):
        F *= XtY / (XtX @ F + 1e-12)
    return {k: {a: float(F[idx[k], j]) for j, a in enumerate(R.ACCORD_KEYS)} for k in keys}


def build(rows: list[dict], params: R.Params, aliases: dict[str, str],
          overrides: dict[str, str], korean: dict[str, tuple[str, str]],
          version: str, source_note: str, junk: set[str] = frozenset(),
          brand_fixes: dict[str, str] | None = None, decant: dict | None = None,
          source_name: str = "Parfumo", exclude: Collection[str] = frozenset(),
          keep_separate: Collection[str] = frozenset(), keep_merged: Collection[str] = frozenset(),
          estimate: bool = False) -> BuildResult:
    """decant(engine v7): {rows, accord_map, aliases}. 없으면 강도 없이 v6처럼 만든다(비교용).
    exclude: 뺄 향수 key. 합치기·복사 판정이 끝난 뒤에 빼므로, 없던 행이 되살아나거나 다른 행의 판정이 바뀌지 않는다.
    keep_separate: 이름이 같아도 합치지 않을 향수 key (담당자가 다른 향수로 확인한 것, manual/separate_keys.csv).
    keep_merged: 노트 겹침이 낮아도 합칠 향수 key (담당자 결정, manual/merge_keys.csv).
    estimate: 강도 없는 향수에 P1 추정치를 넣는다(engine v8, 앱 카탈로그). 비교·측정용 빌드는 끈다."""
    report: dict = {"rows": len(rows)}
    display_name: dict[str, Counter] = defaultdict(Counter)  # note key → 원래 표기들

    def canon(raw: str) -> str:
        k = R.note_key(raw)
        k = aliases.get(k, k)
        display_name[k][raw.strip()] += 1
        return k

    # 2·3: 정리 + 후보 표시
    candidates: list[Perfume] = []
    junk_accords = 0
    junk_notes = 0
    for r in rows:
        accords = []
        for a in R.split_list(r["Main_Accords"]):
            ak = R.accord_key(a)
            if ak in R.JUNK_ACCORDS or ak not in R.ACCORDS:
                junk_accords += 1
                continue
            if ak not in accords:
                accords.append(ak)
        layers = {}
        for layer, col in (("top", "Top_Notes"), ("middle", "Middle_Notes"), ("base", "Base_Notes")):
            seen: list[str] = []
            for n in R.split_list(r[col]):
                if R.note_key(n) in junk:  # 원본에 섞인 실재하지 않는 노트 이름 (manual/junk_notes.csv)
                    junk_notes += 1
                    continue
                k = canon(n)
                if k not in seen:
                    seen.append(k)
            layers[layer] = seen
        votes = _int(r["Rating_Count"]) or 0
        if not all(layers.values()) or sum(len(v) for v in layers.values()) < 3:
            continue
        if not accords or votes < params.min_votes:
            continue
        candidates.append(Perfume(
            key=R.perfume_key(r["URL"]), brand=(brand_fixes or {}).get(r["Brand"].strip(), r["Brand"].strip()),
            name=R.restore_name(r.get("Number"), r["Name"]),
            year=_int(r["Release_Year"]),
            concentration=None if R.is_na(r["Concentration"]) else r["Concentration"].strip(),
            rating=_float(r["Rating_Value"]), rating_count=votes,
            accords=accords[:5], layers=layers, perfumers=_perfumers(r.get("Perfumers")),
        ))
    report["junk_accord_values"] = junk_accords
    report["junk_note_values"] = junk_notes
    report["candidates_before_dedupe"] = len(candidates)

    # 4: 중복 합치기 (평가 수 많은 것 하나만). 이름이 같아도 대표와 노트 겹침이 기준 미만이면 다른 향수로 남긴다 (2026-11-05 담당자 결정)
    named: dict[tuple[str, str], list[Perfume]] = defaultdict(list)
    for p in candidates:
        named[(p.brand, p.key) if p.key in keep_separate else R.dedupe_name(p.brand, p.name)].append(p)
    perfumes = []
    report["merge_split_groups"] = report["merge_split_rows"] = 0
    for members in named.values():
        reps: list[Perfume] = []
        for p in sorted(members, key=lambda p: -p.rating_count):  # 평가 수가 같으면 원본 순서대로 (앞 행이 대표)
            if not reps or (p.key not in keep_merged and not any(R.same_notes(q.all_notes, p.all_notes) for q in reps)):
                reps.append(p)
        perfumes += reps
        report["merge_split_groups"] += len(reps) > 1
        report["merge_split_rows"] += len(reps) - 1
    perfumes.sort(key=lambda p: p.key)
    report["duplicates_merged"] = len(candidates) - len(perfumes)
    keys = Counter(p.key for p in perfumes)
    dup_keys = [k for k, c in keys.items() if c > 1]
    if dup_keys:
        raise SystemExit(f"향수 key가 겹칩니다: {dup_keys[:10]}")
    # 4-1: 원본 데이터셋의 복사 오류 빼기 (2026-10-31)
    def brand_of(r: dict) -> str:
        return (brand_fixes or {}).get(r["Brand"].strip(), r["Brand"].strip())

    perfumes, copy_records = mark_copy_suspects(perfumes, rows, brand_of)
    report["copy_suspects"] = copy_records
    report["excluded_rows"] = sum(p.key in exclude for p in perfumes)
    perfumes = [p for p in perfumes if p.key not in exclude]
    report["copy_sets"] = len({r["set"] for r in copy_records if r["kind"] == "copy"})
    report["copy_excluded"] = sum(1 for r in copy_records if r["kind"] == "copy" and r["decision"] == "excluded")
    report["copy_kept_original"] = sum(1 for r in copy_records if r["kind"] == "copy" and r["decision"] == "kept_original")
    report["near_copy"] = sum(1 for r in copy_records if r["kind"] == "near_copy")
    report["near_copy_excluded"] = sum(1 for r in copy_records if r["kind"] == "near_copy" and r["decision"] == "excluded")
    report["candidates"] = len(perfumes)
    group_of = R.split_groups_by_notes(
        [(p.key, R.group_key(p.brand, p.name, p.concentration), p.all_notes, p.rating_count) for p in perfumes])
    report["groups_split_by_notes"] = sum(1 for g in set(group_of.values()) if "#" in g)
    groups = Counter(group_of.values())
    report["groups_with_versions"] = sum(1 for c in groups.values() if c > 1)
    # 노트 데이터(층별 노트)가 완전히 같은 향수 묶음 (2026-10-31): 같은 향수의 농도 버전이 아니면 클론·중복 등록
    same_notes: dict[tuple, list[Perfume]] = defaultdict(list)
    for p in perfumes:
        same_notes[tuple(tuple(sorted(p.layers[layer])) for layer in ("top", "middle", "base"))].append(p)
    clone_sets = [ps for ps in same_notes.values() if len({group_of[p.key] for p in ps}) > 1]
    report["identical_note_sets"] = sum(1 for ps in same_notes.values() if len(ps) > 1)
    report["clone_sets"] = len(clone_sets)
    report["clone_perfumes"] = sum(len(ps) for ps in clone_sets)
    report["clone_sets_cross_brand"] = sum(1 for ps in clone_sets if len({p.brand for p in ps}) > 1)
    n = len(perfumes)

    # 5: 어코드 벡터와 전체 평균
    vec = {p.key: R.rank_weights(p.accords) for p in perfumes}
    g = {a: sum(vec[p.key].get(a, 0.0) for p in perfumes) / n for a in R.ACCORD_KEYS}

    # 5-1: 어코드·노트 강도 (engine v7). 노트 계열과 프로필의 출발점은 위 순위 비중으로 정하고, 프로필을 풀 때만 강도를 쓴다
    shares: dict[str, dict[str, float]] = {}
    note_share: dict[str, dict[str, float]] = {}
    if decant:
        index = D.source_index(decant["rows"], decant["aliases"], decant.get("brand_aliases"))
        matched = 0
        for p in perfumes:
            hit = D.match(p.brand, p.name, p.year, p.all_notes, index)
            if not hit:
                continue
            matched += 1
            s = D.accord_shares(hit["accords"], decant["accord_map"])
            if s:
                shares[p.key] = s
            w = D.note_weights(p.all_notes, hit["notes"], hit["votes"])
            if w:
                note_share[p.key] = w
        report["decant_matched"] = matched
    report["decant_accord_shares"] = len(shares)
    report["decant_note_weights"] = len(note_share)

    # 6: 노트 프로필 (8-2절)
    by_note: dict[str, list[Perfume]] = defaultdict(list)
    for p in perfumes:
        for k in p.all_notes:
            by_note[k].append(p)
    df = {k: len(ps) for k, ps in by_note.items()}
    excess: dict[str, dict[str, float]] = {}
    for k, ps in by_note.items():
        m = {a: sum(vec[p.key].get(a, 0.0) for p in ps) / len(ps) for a in R.ACCORD_KEYS}
        excess[k] = {a: max(0.0, m[a] - g[a]) for a in R.ACCORD_KEYS}

    # 7: 노트 계열 = 평균 초과분 1위 어코드의 계열 (사람이 고친 표 우선)
    family_of: dict[str, str] = {}
    for k, e in excess.items():
        if k in overrides:
            family_of[k] = overrides[k]
            continue
        top = max(R.ACCORD_KEYS, key=lambda a: (e[a], -R.ACCORD_KEYS.index(a)))
        if e[top] == 0.0:  # 모든 어코드가 평균 이하: 평균 그 자체의 1위로
            ps = by_note[k]
            m = {a: sum(vec[p.key].get(a, 0.0) for p in ps) / len(ps) for a in R.ACCORD_KEYS}
            top = max(R.ACCORD_KEYS, key=lambda a: (m[a], -R.ACCORD_KEYS.index(a)))
        family_of[k] = R.ACCORDS[top][1]

    # 프로필의 재료(특징): 계열은 위처럼 평균 초과분으로 정하고, 프로필은 params.profile_method로 만든다.
    # ppmi(특징 강조) = m·max(0, ln(m/g)): 평균보다 "몇 배" 많은지를 보므로 레몬처럼 여러 어코드에 퍼진 노트도
    # 제 특징(시트러스)이 살아난다 (2026-10-31 담당자 결정, docs/NOTES.md)
    feature: dict[str, dict[str, float]] = {}
    for k, ps in by_note.items():
        if params.profile_method == "diff":
            feature[k] = excess[k]
            continue
        m = {a: sum(vec[p.key].get(a, 0.0) for p in ps) / len(ps) for a in R.ACCORD_KEYS}
        feature[k] = {a: m[a] * max(0.0, math.log(m[a] / g[a])) if m[a] > 0 and g[a] > 0 else 0.0
                      for a in R.ACCORD_KEYS}

    if params.profile_method == "deconv":
        final_vec = {p.key: shares.get(p.key, vec[p.key]) for p in perfumes}
        feature = deconvolve(perfumes, final_vec, feature, params.deconv_iterations, note_share)

    # 계열 평균(끌어당기기 목표) f_c: 같은 계열 노트들의 특징을 df로 가중 평균.
    # 적게 나오는 노트(df < min_profile_df)는 특징이 부풀려지기 쉬워 평균에 넣지 않는다 (그런 노트뿐이면 모두 넣음)
    def family_prior(reliable_only: bool) -> dict[str, dict[str, float]]:
        fam_sum: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
        fam_w: Counter = Counter()
        for k, e in feature.items():
            if reliable_only and df[k] < params.min_profile_df:
                continue
            c = family_of[k]
            fam_w[c] += df[k]
            for a in R.ACCORD_KEYS:
                fam_sum[c][a] += df[k] * e[a]
        return {c: {a: fam_sum[c][a] / fam_w[c] for a in R.ACCORD_KEYS} for c in fam_w}

    fam_prior = {**family_prior(False), **family_prior(True)}

    def normalized(v: dict[str, float]) -> dict[str, float] | None:
        t = sum(v.values())
        return None if t == 0 else {a: v[a] / t for a in R.ACCORD_KEYS}

    profile: dict[str, list[float]] = {}
    for k, e in feature.items():
        f = fam_prior[family_of[k]]
        if df[k] < params.min_profile_df:
            p = normalized(f)  # 적게 나오는 노트: 계열 평균 프로필 그대로
        else:
            shrunk = {a: (df[k] * e[a] + params.shrink_k * f[a]) / (df[k] + params.shrink_k) for a in R.ACCORD_KEYS}
            p = normalized(shrunk) or normalized(f)
        profile[k] = [round(p[a], 6) for a in R.ACCORD_KEYS] if p else [0.0] * len(R.ACCORD_KEYS)

    # 8: 공개 범위
    def tier(k: str) -> str:
        if df[k] >= params.browse_min_df:
            return "browse"
        if df[k] >= params.search_min_df:
            return "search"
        return "hidden"

    tiers = {k: tier(k) for k in df}
    occurrences = sum(len(p.all_notes) for p in perfumes)
    hidden_occ = sum(1 for p in perfumes for k in p.all_notes if tiers[k] == "hidden")
    report["notes_total"] = len(df)
    report["notes_browse"] = sum(1 for t in tiers.values() if t == "browse")
    report["notes_search"] = sum(1 for t in tiers.values() if t == "search")
    report["notes_hidden"] = sum(1 for t in tiers.values() if t == "hidden")
    report["unmapped_ratio"] = hidden_occ / occurrences if occurrences else 0.0

    # 9: 궁합 노트 (정규화 PMI, 목록에 보이는 노트를 짝으로)
    co: Counter = Counter()
    for p in perfumes:
        ns = sorted(k for k in p.all_notes if tiers[k] != "hidden")
        for i in range(len(ns)):
            for j in range(i + 1, len(ns)):
                co[(ns[i], ns[j])] += 1
    pmi: dict[str, list[tuple[float, str]]] = defaultdict(list)
    for (a, b), c in co.items():
        if c < params.pairing_min_co:
            continue
        # NPMI: 흔한 노트(머스크 등)나 아주 드문 노트로 쏠리지 않게 -1~1로 정규화
        score = 1.0 if c == n else math.log(c * n / (df[a] * df[b])) / -math.log(c / n)
        if tiers[b] == "browse":
            pmi[a].append((score, b))
        if tiers[a] == "browse":
            pmi[b].append((score, a))
    pairings = {k: [b for _, b in sorted(v, key=lambda t: (-t[0], t[1]))[:3]] for k, v in pmi.items()}

    # 10: 한글명·설명
    fam_name = dict(R.FAMILIES)
    no_korean = [k for k, t in tiers.items() if t != "hidden" and k not in korean]
    report["selectable_without_korean"] = len(no_korean)

    notes_out = []
    for k in sorted(df, key=lambda k: (-df[k], k)):
        name_en = display_name[k].most_common(1)[0][0]
        ko, desc = korean.get(k, (None, ""))
        notes_out.append({
            "key": k,
            "nameEn": name_en,
            "nameKo": ko or name_en,
            "family": family_of[k],
            "df": df[k],
            "tier": tiers[k],
            "profile": profile[k],
            "pairings": pairings.get(k, []),
            "description": desc or f"{fam_name[family_of[k]]} 계열의 노트",
        })

    # 강도는 연결된 향수에만 넣는다. 반올림한 값을 Python·TypeScript 엔진이 똑같이 읽는다
    def strength_fields(p: Perfume) -> dict:
        out: dict = {}
        if p.key in shares:
            out["accordShares"] = {a: round(v, 3) for a, v in sorted(shares[p.key].items())}
        if p.key in note_share:
            out["noteWeights"] = {k: round(v, 5) for k, v in sorted(note_share[p.key].items())}
        return out

    perfumes_out = [{
        "key": p.key, "brand": p.brand, **perfume_name_fields(p.name, p.brand, p.year, p.concentration), "year": p.year,
        "concentration": p.concentration, "rating": p.rating, "ratingCount": p.rating_count,
        "accords": p.accords, "top": p.layers["top"], "middle": p.layers["middle"], "base": p.layers["base"],
        "group": group_of[p.key], **strength_fields(p),
    } for p in perfumes]

    catalog = {
        "version": version,
        "engineVersion": ENGINE_VERSION,
        "source": {"name": source_name, "note": source_note},
        "families": [{"code": c, "nameKo": ko, "wheelOrder": i + 1} for i, (c, ko) in enumerate(R.FAMILIES)],
        "accords": [{"key": a, "nameKo": ko, "family": fam} for a, (ko, fam) in R.ACCORDS.items()],
        "globalMean": [round(g[a], 6) for a in R.ACCORD_KEYS],
        "notes": notes_out,
        "perfumes": perfumes_out,
    }
    if estimate:
        import estimate as EST

        report.update(EST.apply(catalog))
    report["families_of_selectable_notes"] = dict(Counter(
        family_of[k] for k, t in tiers.items() if t != "hidden").most_common())
    report["no_korean_examples"] = sorted(no_korean, key=lambda k: -df[k])[:30]
    return BuildResult(catalog, report)


def write_catalog(catalog: dict, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(catalog, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    # mtime=0: 같은 입력이면 같은 파일 (커밋된 테스트 카탈로그가 괜히 바뀌지 않게)
    with gzip.GzipFile(out, "wb", mtime=0) as f:
        f.write(data)


def write_report(result: BuildResult, out: Path, title: str) -> None:
    r = result.report
    lines = [
        f"# {title}",
        "",
        f"- 만든 날: {dt.date.today().isoformat()} · 카탈로그 버전 `{result.catalog['version']}`",
        f"- 원본 행: {r['rows']:,} · 잘못된 어코드 값 버림: {r['junk_accord_values']:,} · 실재하지 않는 노트 이름 버림: {r['junk_note_values']:,}",
        f"- 후보(중복 합치기 전): {r['candidates_before_dedupe']:,} · 중복 합침: {r['duplicates_merged']:,} · **후보: {r['candidates']:,}**",
        f"- 이름이 같아도 노트가 달라 합치지 않은 행: {r.get('merge_split_rows', 0):,} ({r.get('merge_split_groups', 0):,}묶음, 2026-11-05)",
        f"- 농도만 다른 버전이 있는 향수 묶음: {r['groups_with_versions']:,} (추천에서는 묶음마다 하나만)",
        f"- 복사 오류 의심(브랜드가 다른데 노트·평가 수·어코드·조향사가 모두 같음): {r.get('copy_sets', 0):,}묶음 · "
        f"원본만 남김 {r.get('copy_kept_original', 0):,}묶음 · 후보에서 뺀 향수 {r.get('copy_excluded', 0):,}개 · 거의 복사(평가 수만 1~5 다름) {r.get('near_copy', 0):,}개 중 {r.get('near_copy_excluded', 0):,}개 후보에서 뺌 (`pipeline/data/out/private_docs/copy_suspects.csv`(비공개, 2026-11-11부터), 2026-10-31)",
        f"- 데이터 정리로 뺀 향수: {r.get('excluded_rows', 0):,} · 검토 대상으로 표시만 한 향수: {r.get('flagged_rows', 0):,} (`pipeline/manual/{{filtered,review}}_keys.csv`, 2026-11-04)",
        f"- 노트 데이터가 완전히 같은 향수 묶음: {r.get('identical_note_sets', 0):,} · 그중 다른 향수끼리(클론·중복 등록): "
        f"{r.get('clone_sets', 0):,}묶음 · 향수 {r.get('clone_perfumes', 0):,}개 · 브랜드가 다른 것 {r.get('clone_sets_cross_brand', 0):,}묶음 (2026-10-31)",
        f"- 이름은 같지만 노트가 절반 넘게 달라 따로 나눈 묶음: {r.get('groups_split_by_notes', 0):,} (연도만 다른 새 향수 등, 2026-10-31)",
        f"- Decant(Fragrantica) 연결: {r.get('decant_matched', 0):,}개 · 어코드 강도 {r.get('decant_accord_shares', 0):,}개 · 노트 강도 {r.get('decant_note_weights', 0):,}개 (engine v7)",
        f"- 강도 추정치(engine v8, P1): 어코드 {r.get('estimated_accords', 0):,}개 · 노트 {r.get('estimated_notes', 0):,}개 (estimatedAccords·estimatedNotes로 표시)",
        f"- 노트: 전체 {r['notes_total']:,} · 목록 {r['notes_browse']:,} · 검색 전용 {r['notes_search']:,} · 고를 수 없음 {r['notes_hidden']:,}",
        f"- **미매핑 비율(후보 향수의 노트 중 고를 수 없는 노트의 비율): {r['unmapped_ratio']:.1%}** (기준 5% 이하)",
        f"- 한글명이 없는 고를 수 있는 노트: {r['selectable_without_korean']:,}",
        "",
        "## 고를 수 있는 노트의 계열",
        "",
        "| 계열 | 노트 수 |",
        "|---|---|",
        *[f"| {c} | {k} |" for c, k in r["families_of_selectable_notes"].items()],
        "",
        "## 한글명이 없는 노트 (많이 쓰이는 순, 30개까지)",
        "",
        ", ".join(r["no_korean_examples"]) or "없음",
        "",
    ]
    out.write_text("\n".join(lines), encoding="utf-8")


def build_fixture() -> BuildResult:
    """가짜 테스트 데이터(tests/fixtures)로 만든다. 테스트도 이 함수를 쓴다."""
    fx = APP_DIR / "tests" / "fixtures"
    manual = APP_DIR / "pipeline" / "manual"
    return build(
        read_csv(fx / "synthetic_parfumo.csv"), R.FIXTURE, {}, read_overrides(fx / "note_family_override.csv"),
        read_korean(fx / "notes_ko.csv"), version="test-1",
        source_note="테스트용 가짜 데이터 (tests/fixtures)",
        decant={"rows": json.loads((fx / "synthetic_decant.json").read_text(encoding="utf-8")),
                "accord_map": D.read_accord_map(manual / "fragrantica_accords.csv"),
                "aliases": D.read_note_aliases(manual / "fragrantica_note_aliases.csv")},
        estimate=True,
    )


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--fixture", action="store_true", help="가짜 테스트 데이터로 테스트 카탈로그를 만든다")
    args = ap.parse_args()

    if args.fixture:
        result = build_fixture()
        out = APP_DIR / "tests" / "fixtures" / "test_catalog.json.gz"
        write_catalog(result.catalog, out)
        print(f"테스트 카탈로그: {out.relative_to(APP_DIR)} ({result.report['candidates']}개 향수)")
        return

    raw = APP_DIR / "pipeline" / "data" / "raw" / "parfumo_data_clean.csv"
    if not raw.exists():
        raise SystemExit("원본이 없습니다. 먼저  py pipeline/fetch.py")
    manual = APP_DIR / "pipeline" / "manual"
    decant_db = APP_DIR / "pipeline" / "data" / "raw" / "decant" / "perfumes.db"
    if not decant_db.exists():
        raise SystemExit("Decant 데이터가 없습니다. 먼저  py pipeline/fetch_decant.py")
    version = dt.date.today().strftime("%Y.%m.%d")
    rows = read_csv(raw)
    exclude = keys_from_hashes(rows, manual / "filtered_keys.csv")
    flags = read_key_hashes(manual / "review_keys.csv")
    result = build(
        rows, R.REAL, read_aliases(manual / "aliases.csv"),
        read_overrides(manual / "note_family_override.csv"), read_korean(manual / "notes_ko.csv"),
        version=version, source_name="Parfumo, Fragrantica(Decant)",
        source_note="Parfumo (TidyTuesday 2024-12-10 정리본) + Decant의 Fragrantica 어코드·노트 강도(CC BY-NC-SA 4.0, 변형함). "
                    "함량 측정값이 아니라 커뮤니티가 느낀 강도 기반 추정치. "
                    "강도 자료가 없는 향수의 값은 같은 자료에서 배운 추정치이고 estimatedAccords·estimatedNotes로 표시",
        decant={"rows": D.load_rows(decant_db), "accord_map": D.read_accord_map(manual / "fragrantica_accords.csv"),
                "aliases": D.read_note_aliases(manual / "fragrantica_note_aliases.csv"),
                "brand_aliases": D.read_brand_aliases(manual / "decant_brand_aliases.csv")},
        junk=read_junk(manual / "junk_notes.csv"), brand_fixes=read_brand_fixes(manual / "brand_fixes.csv"), exclude=exclude,
        keep_separate=keys_from_hashes(rows, manual / "separate_keys.csv"),
        keep_merged=keys_from_hashes(rows, manual / "merge_keys.csv"), estimate=True,
    )
    result.report["flagged_rows"] = sum(key_hash(p["key"]) in flags for p in result.catalog["perfumes"])
    out = APP_DIR / "pipeline" / "data" / "out" / "catalog.json.gz"
    write_catalog(result.catalog, out)
    # 앱에 넣는 카탈로그 (커밋하지 않음, .gitignore)
    assets = APP_DIR / "app" / "assets" / "catalog" / "catalog.json.gz"
    write_catalog(result.catalog, assets)
    write_report(result, APP_DIR / "pipeline" / "report.md", "카탈로그 보고서")
    # 전체 기록은 커밋하지 않는다(.gitignore). 브랜드·연도가 든 요약본도 이제 공개 저장소에 두지 않는다(plan_b_portfolio.md 1-4 P1)
    with (out.parent / "copy_suspects_full.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COPY_FIELDS)
        w.writeheader()
        w.writerows(result.report["copy_suspects"])
    with R.private_doc("copy_suspects.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COPY_PUBLIC_FIELDS)
        w.writeheader()
        w.writerows(public_copy_record(e) for e in result.report["copy_suspects"])
    print(f"카탈로그: {out.relative_to(APP_DIR)} · 후보 {result.report['candidates']:,} · "
          f"미매핑 {result.report['unmapped_ratio']:.1%} · 크기 {out.stat().st_size / 1024:.0f}KB")


if __name__ == "__main__":
    main()
