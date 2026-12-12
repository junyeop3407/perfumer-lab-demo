"""엔진 합격 기준표 (docs/design.md 14절)

앱 폴더에서:  py pipeline/build_catalog.py  다음에  py pipeline/evaluate.py

만드는 파일:
  - docs/engine_blind.md   블라인드 비교만 (A/B 중 어느 쪽이 지금 엔진인지 숨김)
  - docs/engine_report.md  나머지 기준표. 지금 엔진의 추천 목록이 보이는 표(맹점 Top 5, 눈으로 평가)는
                           담당자가 블라인드 비교 답을 낸 뒤에만 넣는다 (먼저 보면 A/B가 드러나므로)
블라인드 문서(engine_blind.md, engine_blind_vs_v6.md)는 이미 있으면 덮어쓰지 않는다. 다시 만들 때만 --rebuild-blind.
주 비교(지금 엔진 vs 예전 엔진 v6) 문서는  py pipeline/evaluate.py --compare-v6  로 docs/engine_blind_vs_v6.md 를 만들고,
답은 docs/engine_blind_vs_v6_answers.txt 에 조합 단위로 적는다(블라인드: 1A 2B … 12A).
기준선(지금 엔진 vs 노트만) 답은 docs/engine_blind_answers.txt 에 적는다. 예:
  출처: 담당자                      (AI가 대신 고른 임시 답안이면 ai-provisional)
  고정본: engine_blind_v3_pairs.json   (답을 단 문서의 줄별 A/B 향수. 문서를 다시 만들어도 이걸로 채점)
  블라인드: 1-1A 1-2B … 10-5A    (조합-줄마다 A/B, 양쪽이 같은 향수면 =)  또는  1A 2B … 10B (조합마다)
  점수: 4 3 4 5 3 4 4 3 4 4       (눈으로 평가, 없으면 비워 둔다)
A/B 배치는 고정된 난수로 정하므로 파일에 따로 남기지 않는다 (같은 카탈로그·엔진이면 언제 돌려도 같음).
"""
from __future__ import annotations

import gzip
import json
import math
import random
import re
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import engine_ref  # noqa: E402
from engine_ref import BlendNote, Engine  # noqa: E402
from catalog_rules import private_doc  # noqa: E402

APP = Path(__file__).resolve().parent.parent
CATALOG = APP / "pipeline" / "data" / "out" / "catalog.json.gz"
DOCS = APP / "docs"
ANSWERS = DOCS / "engine_blind_answers.txt"
BLIND_SEED = 20261030

# 기획서의 맹점 조합 (기준표 2번). 2026-10-31 블라인드 비교에서는 뺐다: 이 조합의 지금 엔진 Top 5를
# 담당자에게 따로 보여 주므로(docs/engine_variants.md) 블라인드에 넣으면 A/B가 드러난다
BLIND_SPOT = [("lemon", "top", "strong"), ("osmanthus", "middle", "medium"), ("sandalwood", "base", "weak")]

# 블라인드 비교·눈으로 평가·다양성용 조합: 계열이 고루 섞이게 10개 + '강'이 든 조합 2개(2026-10-31, v6 문서부터)
BLENDS = [
    ("핑크 페퍼 · 장미 · 패출리", [("pink pepper", "top", "medium"), ("rose", "middle", "medium"), ("patchouli", "base", "medium")]),
    ("베르가못 · 장미 · 머스크", [("bergamot", "top", "medium"), ("rose", "middle", "medium"), ("musk", "base", "medium")]),
    ("자몽 · 라벤더 · 베티버", [("grapefruit", "top", "medium"), ("lavender", "middle", "medium"), ("vetiver", "base", "medium")]),
    ("만다린 · 자스민 · 바닐라", [("mandarin orange", "top", "medium"), ("jasmine", "middle", "medium"), ("vanilla", "base", "medium")]),
    ("핑크 페퍼 · 아이리스 · 시더우드", [("pink pepper", "top", "medium"), ("iris", "middle", "medium"), ("cedarwood", "base", "medium")]),
    ("레몬 · 녹차 · 화이트 머스크", [("lemon", "top", "medium"), ("green tea", "middle", "medium"), ("white musk", "base", "medium")]),
    ("카다멈 · 타바코 · 우드 · 앰버", [("cardamom", "top", "medium"), ("tobacco", "middle", "medium"), ("oud", "base", "strong"), ("amber", "base", "medium")]),
    ("복숭아 · 작약 · 머스크", [("peach", "top", "medium"), ("peony", "middle", "medium"), ("musk", "base", "medium")]),
    ("마린 노트 · 세이지 · 시더우드 약", [("marine notes", "top", "strong"), ("sage", "middle", "medium"), ("cedarwood", "base", "weak")]),
    ("시나몬 · 통카 빈 · 바닐라 · 샌달우드", [("cinnamon", "top", "medium"), ("tonka bean", "middle", "medium"), ("vanilla", "base", "strong"), ("sandalwood", "base", "medium")]),
    # 2026-10-31 담당자 요청: '강'이 든 조합 2개 추가. 맹점·"바닐라 강 · 베르가못 · 자스민"은 다른 문서에 Top 5가 이미 보여서
    # (engine_variants.md, engine_strong*.md) 블라인드에 넣으면 A/B가 드러나므로, 보인 적 없는 '강' 조합으로 골랐다
    ("레몬 강 · 장미 · 머스크", [("lemon", "top", "strong"), ("rose", "middle", "medium"), ("musk", "base", "medium")]),
    ("베르가못 · 라벤더 · 바닐라 강", [("bergamot", "top", "medium"), ("lavender", "middle", "medium"), ("vanilla", "base", "strong")]),
]


def blend(spec):
    return [BlendNote(k, layer, engine_ref.intensity(s)) for k, layer, s in spec]


def weighted_hit(real: float, masked: float, share: float) -> float:
    """W: 강도 있는 향수 쪽은 사람 유사, 없는 쪽은 가림 시험으로 보고 카탈로그 비율로 평균한다 (2026-11-04 담당자 요청)"""
    return share * real + (1 - share) * masked


def cell(text: str) -> str:
    """마크다운 표 칸: 이름 안의 | 가 칸을 밀지 않게"""
    return text.replace("|", "\\|")


def reproduction_picks(catalog: dict, eng: Engine, n: int) -> list[tuple[dict, list[tuple[str, str]]]]:
    """재현 시험의 정답: 평가 많은 향수 n개(브랜드 겹치지 않게)와 넣을 노트(화면 규칙대로 층마다 앞 3개, 같은 노트는 한 번).
    다른 브랜드에 노트·어코드가 똑같은 향수가 있으면 정답에서 뺀다(2026-10-31 담당자 요청: 평가 수만 조금 다른
    '거의 복사'도 원본 데이터셋의 복사 오류일 수 있어서. 예: Marée Lavande 694 / Xelvoff 695)."""
    sig = lambda p: (tuple(tuple(sorted(p[layer])) for layer in ("top", "middle", "base")), tuple(p["accords"]))  # noqa: E731
    brands_by_sig: dict = {}
    for p in catalog["perfumes"]:
        brands_by_sig.setdefault(sig(p), set()).add(p["brand"])
    picks, brands = [], set()
    for p in sorted(catalog["perfumes"], key=lambda p: (-p["ratingCount"], p["key"])):
        seen: set[str] = set()
        notes = [(k, layer) for layer in ("top", "middle", "base") for k in p[layer][:3]
                 if eng.notes[k]["tier"] != "hidden" and not (k in seen or seen.add(k))]
        if p["brand"] in brands or not notes or len(brands_by_sig[sig(p)]) > 1:
            continue
        picks.append((p, notes))
        brands.add(p["brand"])
        if len(picks) == n:
            break
    return picks


REPRO_DROP_SEED = 20261031
V3_COMPARE_SEED = 20261101  # 지금 엔진 vs v3 블라인드의 A/B 배치 (보관)
V6_COMPARE_SEED = 20261102  # 지금 엔진 vs v6 블라인드의 A/B 배치
V6_ANSWERS = DOCS / "engine_blind_vs_v6_answers.txt"
# v7 vs v6 비교 조합 (2026-11-02): experiments/pick_v6_combos.py가 "두 엔진이 다른가"만 보고 고름 (docs/engine_v6_combo_pick.md).
# 예전 v6 vs v3 문서에 있던 조합은 뺐다. 그 문서를 봤다면 v6 목록을 알아볼 수 있어서
V6_COMPARE_COMBOS = [
    ("핑크 페퍼 · 아이리스 · 시더우드", [("pink pepper", "top", "medium"), ("iris", "middle", "medium"), ("cedarwood", "base", "medium")]),
    ("레몬 · 녹차 · 화이트 머스크", [("lemon", "top", "medium"), ("green tea", "middle", "medium"), ("white musk", "base", "medium")]),
    ("카다멈 · 타바코 · 우드 · 앰버", [("cardamom", "top", "medium"), ("tobacco", "middle", "medium"), ("oud", "base", "strong"), ("amber", "base", "medium")]),
    ("마린 노트 · 세이지 · 시더우드 약", [("marine notes", "top", "strong"), ("sage", "middle", "medium"), ("cedarwood", "base", "weak")]),
    ("레몬 강 · 장미 · 머스크", [("lemon", "top", "strong"), ("rose", "middle", "medium"), ("musk", "base", "medium")]),
    ("베르가못 · 라벤더 · 바닐라 강", [("bergamot", "top", "medium"), ("lavender", "middle", "medium"), ("vanilla", "base", "strong")]),
    ("배 · 아이리스 · 패출리", [("pear", "top", "medium"), ("iris", "middle", "medium"), ("patchouli", "base", "medium")]),
    ("만다린 · 은방울꽃 · 화이트 머스크", [("mandarin orange", "top", "medium"), ("lily of the valley", "middle", "medium"), ("white musk", "base", "medium")]),
    ("배 · 프리지아 · 머스크", [("pear", "top", "medium"), ("freesia", "middle", "medium"), ("musk", "base", "medium")]),
    ("베르가못 · 라벤더 · 오크모스", [("bergamot", "top", "medium"), ("lavender", "middle", "medium"), ("oakmoss", "base", "medium")]),
    ("라벤더 강 · 제라늄 · 베티버", [("lavender", "top", "strong"), ("geranium", "middle", "medium"), ("vetiver", "base", "medium")]),
    ("민트 · 라벤더 · 시더우드", [("mint", "top", "medium"), ("lavender", "middle", "medium"), ("cedarwood", "base", "medium")]),
]
# v6 vs v3 비교 조합 (2026-10-31 담당자 지시): 기준선 조합 중 두 엔진 Top 5가 2개 이상 다른 1·2·3·4·8·10번 +
# 새 조합 6개(experiments/pick_v3_combos.py가 "두 엔진이 다른가"만 보고 적은 순서대로 고름, docs/engine_v3_combo_pick.md)
V3_EXTRA_COMBOS = [
    ("자몽 · 장미 · 머스크", [("grapefruit", "top", "medium"), ("rose", "middle", "medium"), ("musk", "base", "medium")]),
    ("핑크 페퍼 · 장미 · 패출리 강", [("pink pepper", "top", "medium"), ("rose", "middle", "medium"), ("patchouli", "base", "strong")]),
    ("레몬 · 라벤더 · 통카 빈", [("lemon", "top", "medium"), ("lavender", "middle", "medium"), ("tonka bean", "base", "medium")]),
    ("베르가못 · 아이리스 · 머스크 강", [("bergamot", "top", "medium"), ("iris", "middle", "medium"), ("musk", "base", "strong")]),
    ("베르가못 · 자스민 · 패출리 · 바닐라", [("bergamot", "top", "medium"), ("jasmine", "middle", "medium"),
                                    ("patchouli", "base", "medium"), ("vanilla", "base", "medium")]),
    ("오렌지 · 카다멈 · 패출리", [("orange", "top", "medium"), ("cardamom", "middle", "medium"), ("patchouli", "base", "medium")]),
]
# 눈으로 평가 점수로 등급 기준값을 고를 때 비교할 후보 (매우 비슷, 비슷)
# 2026-11-02 v7: 짧은 조합의 점수가 낮아져 더 낮은 범위를 비교한다
GRADE_CANDIDATES = [(0.87, 0.81), (0.80, 0.72), (0.75, 0.65), (0.70, 0.60)]


def combo_result(ans: dict, side: dict[int, str], combos: list) -> list[str]:
    """조합 단위 답 집계. 일부 조합만 답해도 센다(2026-10-31). 판정(60% 이상)은 모든 조합에 답한 뒤에만"""
    got = ans["combos"]
    wins = sum(1 for i, ab in got.items() if side[i] == ab)
    need = math.ceil(0.6 * len(combos))
    if len(got) == len(combos):
        head = f"**결과: {wins} / {len(combos)} {'✅' if wins >= need else '❌'}** (출처: {ans['source']})"
    else:
        head = (f"**부분 답 {len(got)} / {len(combos)}개: 지금 엔진 쪽 {wins}개** (출처: {ans['source']}) — "
                f"판정(기준 {need}개)은 모든 조합에 답한 뒤에")
    return [head, "", "| 조합 | 고른 쪽 | 지금 엔진 쪽 |", "|---|---|---|",
            *[f"| {i}. {combos[i - 1][0]} | {got[i]} | {side[i]} |" for i in sorted(got)]]


def write_pairs(path: Path, combos: list, pairs: list) -> None:
    """답을 단 문서의 줄별 A/B 향수를 고정한다. 문서를 다시 만들어도 이 파일로 채점한다"""
    path.write_text(json.dumps({"combos": [{"name": c[0], "lines": ls} for c, ls in zip(combos, pairs)]},
                               ensure_ascii=False, indent=1), encoding="utf-8")


def v3_combos() -> list:
    return [BLENDS[i - 1] for i in (1, 2, 3, 4, 8, 10)] + V3_EXTRA_COMBOS


def grade_candidate_rows(tops: dict[int, list[dict]], scores: dict[int, int]) -> list[str]:
    """등급 기준값 후보마다 사람 점수와 얼마나 맞는지 (2026-10-31 담당자 요청).
    tops: {조합: Top 10 추천(점수 높은 순)}, scores: {조합: 눈으로 평가 1~5점}(일부만 있어도 됨)"""
    good = [i for i, sc in scores.items() if sc >= 4]
    bad = [i for i, sc in scores.items() if sc <= 2]
    rows = []
    for vs, sm in GRADE_CANDIDATES:
        top1_vs = sum(1 for i in good if tops[i][0]["score"] >= vs)
        bad_vs = sum(1 for i in bad if any(r["score"] >= vs for r in tops[i][:5]))
        none = sum(1 for recs in tops.values() if all(r["score"] < vs for r in recs))
        g10 = [("VS" if r["score"] >= vs else "S" if r["score"] >= sm else "R") for recs in tops.values() for r in recs]
        pct = lambda a, b: f"{a}/{b} ({a / b:.0%})" if b else "해당 없음"  # noqa: E731
        rows.append(f"| {vs} / {sm} | {pct(top1_vs, len(good))} | {pct(bad_vs, len(bad))} | {none} "
                    f"| {g10.count('VS')} / {g10.count('S')} / {g10.count('R')} |")
    return rows


def undecidable_notes(i: int, ka: list[str], kb: list[str]) -> list[str]:
    """판별력 없는 줄 표시 (2026-10-31): 양쪽이 같은 향수 / 같은 향수들이 자리만 돈 줄(맞바꿈·순환) / 목록이 한 칸씩 밀림"""
    out = []
    same = [f"{i}-{j + 1}" for j in range(len(ka)) if ka[j] == kb[j]]
    if same:
        out.append(f"- 양쪽이 같은 향수인 줄: {', '.join(same)}")
    # 순환: 줄 j에서 A→B로 잇고, 그 B가 A인 줄로 따라가 처음 줄로 돌아오면 그 줄들은 같은 향수들이 자리만 돈 것
    seen: set[int] = set()
    for j in range(len(ka)):
        if j in seen or ka[j] == kb[j]:
            continue
        cycle, k = [j], j
        while True:
            nxt = next((m for m in range(len(ka)) if ka[m] == kb[k] and ka[m] != kb[m]), None)
            if nxt is None or nxt in cycle:
                break
            cycle.append(nxt)
            k = nxt
        if nxt == j and len(cycle) >= 2:
            seen.update(cycle)
            kind = "맞바꿈" if len(cycle) == 2 else "순환"
            out.append(f"- 같은 향수들이 자리만 바뀐 줄({kind}): {'/'.join(f'{i}-{m + 1}' for m in sorted(cycle))}")
    if set(ka) == set(kb) and ka != kb:
        out.append("- 두 목록의 향수가 모두 같고 순서만 다르다")
    # 한 칸씩 밀림: 한쪽 목록이 다른 쪽을 한 칸 내린 모양 (B[j] == A[j-1] 또는 A[j] == B[j-1]이 3줄 이상)
    down = sum(1 for j in range(1, len(ka)) if kb[j] == ka[j - 1])
    up = sum(1 for j in range(1, len(ka)) if ka[j] == kb[j - 1])
    if max(down, up) >= 3:
        new_side, top = ("B", kb[0]) if down >= up else ("A", ka[0])
        out.append(f"- 두 목록이 한 칸씩 밀림: {new_side} 1위만 새 향수이고 나머지는 다른 쪽과 같은 향수가 한 칸 아래에 있다")
    return out


def blind_doc(header: str, who: str, pairs_by_combo: list, seed: int, label, accords_ko,
              title: str = "블라인드 비교") -> tuple[list[str], dict[int, str], list]:
    """블라인드 문서: 조합마다 A/B(고정 난수로 배치), 판별력 없는 줄 표시. → (문서 줄, {조합: 지금 엔진 쪽}, 줄별 A/B key)"""
    rng = random.Random(seed)
    side: dict[int, str] = {}
    pairs: list = []
    doc = [f"# {title}", "", header, "",
           "조합마다 A와 B 중 **조합의 느낌에 더 가까운 쪽**을 골라 주세요.", who,
           "**이 파일의 답을 내기 전에는 `engine_report.md`의 추천 목록을 보지 않도록, 그 표들은 답을 받은 뒤에 넣습니다.**", "",
           f"답은 조합 단위로 주세요: `블라인드: 1A 2B 3A … {len(pairs_by_combo)}A`", ""]
    for i, (name, current, other) in enumerate(pairs_by_combo, 1):
        a_is_engine = rng.random() < 0.5
        side[i] = "A" if a_is_engine else "B"
        A, B = (current, other) if a_is_engine else (other, current)
        ka, kb = [r["perfumeKey"] for r in A], [r["perfumeKey"] for r in B]
        pairs.append([[x, y] for x, y in zip(ka, kb)])
        doc += [f"## {i}. {name}", "", "| | A | B |", "|---|---|---|"]
        for j in range(5):
            doc.append(f"| {j + 1} | {cell(label(ka[j]))} ({accords_ko(ka[j])}) | {cell(label(kb[j]))} ({accords_ko(kb[j])}) |")
        doc.append("")
        notes = undecidable_notes(i, ka, kb)
        if notes:
            doc += notes + ["- 위 줄들은 두 목록의 차이를 보여 주지 못하니, 나머지 줄을 보고 고르세요.", ""]
    return doc, side, pairs


def cleanup_args(rows: list[dict]) -> dict:
    """지금 카탈로그와 같은 데이터 정리 (제외·합치기 예외). 예전 엔진과 비교할 때 엔진 차이만 보려고 쓴다."""
    import build_catalog as B

    manual = APP / "pipeline" / "manual"
    return {"exclude": B.keys_from_hashes(rows, manual / "filtered_keys.csv"),
            "keep_separate": B.keys_from_hashes(rows, manual / "separate_keys.csv"),
            "keep_merged": B.keys_from_hashes(rows, manual / "merge_keys.csv")}


def v6_engine():
    """예전 엔진 v6: 강도 없는 카탈로그 + 강도 몫을 곱하지 않는 일치도. 데이터 정리는 지금과 같다. 원본 CSV가 필요하다.
    → (엔진, 카탈로그, 함수를 v6 계산으로 돌리는 도우미)"""
    import build_catalog as B
    import catalog_rules as R

    manual = APP / "pipeline" / "manual"
    rows = B.read_csv(APP / "pipeline" / "data" / "raw" / "parfumo_data_clean.csv")
    cat = B.build(rows, R.REAL,
                  B.read_aliases(manual / "aliases.csv"), B.read_overrides(manual / "note_family_override.csv"),
                  B.read_korean(manual / "notes_ko.csv"), version="v6", source_note="v6",
                  junk=B.read_junk(manual / "junk_notes.csv"), brand_fixes=B.read_brand_fixes(manual / "brand_fixes.csv"),
                  **cleanup_args(rows)).catalog
    eng6 = Engine(cat)

    def with_v6(fn):
        saved = engine_ref.NOTE_MATCH_BY_STRENGTH
        engine_ref.NOTE_MATCH_BY_STRENGTH = False
        try:
            return fn()
        finally:
            engine_ref.NOTE_MATCH_BY_STRENGTH = saved
    return eng6, cat, with_v6


def v3_recommender():
    """예전 엔진 v3: 프로필 특징 강조(PPMI), 어코드 0.45 : 노트 0.45, 강 2.0. 데이터 정리(묶음·복사 오류·브랜드 표기)는 지금과 같게 해서
    엔진 차이만 비교한다. 원본 CSV가 필요하다."""
    import dataclasses
    import build_catalog as B
    import catalog_rules as R

    manual = APP / "pipeline" / "manual"
    rows = B.read_csv(APP / "pipeline" / "data" / "raw" / "parfumo_data_clean.csv")
    cat = B.build(rows,
                  dataclasses.replace(R.REAL, profile_method="ppmi"), B.read_aliases(manual / "aliases.csv"),
                  B.read_overrides(manual / "note_family_override.csv"), B.read_korean(manual / "notes_ko.csv"),
                  version="v3", source_note="v3", junk=B.read_junk(manual / "junk_notes.csv"),
                  brand_fixes=B.read_brand_fixes(manual / "brand_fixes.csv"), **cleanup_args(rows)).catalog
    eng3 = Engine(cat)

    def recommend(spec):
        saved = (engine_ref.W_ACCORD, engine_ref.W_NOTE, engine_ref.INTENSITIES, engine_ref.NOTE_MATCH_BY_STRENGTH)
        engine_ref.W_ACCORD, engine_ref.W_NOTE, engine_ref.INTENSITIES = 0.45, 0.45, (0.5, 1.0, 2.0)
        engine_ref.NOTE_MATCH_BY_STRENGTH = False
        try:
            return eng3.recommend(blend(spec), k=5)
        finally:
            engine_ref.W_ACCORD, engine_ref.W_NOTE, engine_ref.INTENSITIES, engine_ref.NOTE_MATCH_BY_STRENGTH = saved
    return recommend


def hard_inputs(p: dict, notes: list[tuple[str, str]], variant: str) -> list[tuple[str, str]]:
    """어려운 재현 시험의 입력 (2026-10-31 담당자 요청: 기본 재현이 거의 만점이라 변별력이 없음).
    two_per_layer: 층마다 앞 2개만 / drop_one: 넣을 노트 중 하나를 무작위로 뺌(향수마다 고정 난수, 노트가 2개 이상일 때)"""
    if variant == "two_per_layer":
        counts: dict[str, int] = {}
        out = []
        for k, layer in notes:
            if counts.get(layer, 0) < 2:
                out.append((k, layer))
                counts[layer] = counts.get(layer, 0) + 1
        return out
    if variant == "drop_one" and len(notes) > 1:
        drop = random.Random(f"{REPRO_DROP_SEED}:{p['key']}").randrange(len(notes))
        return [x for i, x in enumerate(notes) if i != drop]
    return notes


def reproduction_hits(eng: Engine, by_key: dict, picks: list, variant: str = "normal") -> int:
    """정답 향수(같은 향수의 다른 농도 포함)가 Top 3 안에 든 수"""
    hit = 0
    for p, notes in picks:
        inp = notes if variant == "normal" else hard_inputs(p, notes, variant)
        groups = [by_key[r["perfumeKey"]]["group"] for r in eng.recommend([BlendNote(k, layer, 1.0) for k, layer in inp], k=10)]
        hit += p["group"] in groups and groups.index(p["group"]) < 3
    return hit


def parse_scores(text: str) -> dict[int, int]:
    """눈으로 평가 점수 → {조합 번호: 점수}. "4 3 4 …"(1번부터 순서대로) 또는 "1=4 11=3 …"(조합 번호=점수, 일부만 있어도 됨)"""
    pairs = re.findall(r"(\d+)\s*=\s*(\d)", text)
    if pairs:
        return {int(n): int(v) for n, v in pairs}
    return {i: int(x) for i, x in enumerate(re.findall(r"\d", text.split("(")[0]), 1)}


def read_answers(path: Path | None = None, n_combos: int | None = None) -> dict | None:
    """답안 파일: {"source", "pairs"(고정본 경로|None), "lines"{(조합, 줄): A|B|=} 또는 "combos"{조합: A|B}, "scores"{조합: 점수}}.
    조합 단위 답과 점수는 일부 조합만 있어도 된다(2026-10-31). 파일이 없으면 None. # 으로 시작하는 줄은 설명"""
    n_combos = n_combos or len(BLENDS)
    path = path or ANSWERS
    if not path.exists():
        return None
    text = "\n".join(l for l in path.read_text(encoding="utf-8").splitlines() if not l.lstrip().startswith("#"))

    def field(name: str) -> str:
        m = re.search(rf"{name}\s*:(.*)", text)
        return m.group(1).strip() if m else ""

    blind, score_text = field("블라인드"), field("점수")
    ans = {"source": field("출처") or "담당자", "pairs": private_doc(field("고정본")) if field("고정본") else None,
           "scores": parse_scores(score_text), "lines": {}, "combos": {}}
    if re.search(r"\d+-\d+", blind):
        ans["lines"] = {(int(i), int(j)): ab.upper() for i, j, ab in re.findall(r"(\d+)-(\d+)\s*([ABab=])", blind)}
        expected = {(i, j) for i in range(1, len(BLENDS) + 1) for j in range(1, 6)}
        if set(ans["lines"]) != expected:
            raise SystemExit(f"{ANSWERS.name}: 블라인드 답이 1-1 ~ {len(BLENDS)}-5 를 모두 담아야 합니다")
    else:
        ans["combos"] = {int(n): ab.upper() for n, ab in re.findall(r"(\d+)\s*([ABab])", blind)}
        if any(not 1 <= n <= n_combos for n in ans["combos"]):
            raise SystemExit(f"{path.name}: 블라인드 조합 번호는 1~{n_combos}")
    if any(not 1 <= n <= n_combos or not 1 <= v <= 5 for n, v in ans["scores"].items()):
        raise SystemExit(f"{path.name}: 점수는 조합 1~{n_combos}번에 1~5점")
    return ans


def score_lines(ans: dict, pairs: list, engine_side: dict[int, str]) -> tuple[float, list[str], dict]:
    """줄별 답 채점. 같은 향수 줄은 빼고, 같은 두 향수가 자리만 바뀐 줄은 처음 것만 센다(일관성만 확인).
    조합마다 남은 줄에서 엔진 쪽을 더 많이 고르면 1, 같으면 0.5. → (점수, 표 줄, 집계)"""
    total, rows = 0.0, []
    tally = {"engine": 0, "other": 0, "same": [], "dup": [], "inconsistent": []}
    for i, lines in enumerate(pairs, 1):
        seen: dict = {}
        e = o = 0
        for j, (a, b) in enumerate(lines, 1):
            pick = ans["lines"][(i, j)]
            if a == b:
                tally["same"].append(f"{i}-{j}")
                continue
            chosen = a if pick == "A" else b if pick == "B" else None
            key = frozenset((a, b))
            if key in seen:
                first, first_chosen = seen[key]
                tally["dup"].append(f"{i}-{first}/{i}-{j}")
                if chosen != first_chosen:
                    tally["inconsistent"].append(f"{i}-{first}/{i}-{j}")
                continue
            seen[key] = (j, chosen)
            if pick == "=":
                continue
            if pick == engine_side[i]:
                e += 1
            else:
                o += 1
        win = 1.0 if e > o else 0.5 if e == o else 0.0
        total += win
        tally["engine"] += e
        tally["other"] += o
        verdict = "승" if win == 1 else "동점" if win else "패"
        rows.append(f"| {i}. {BLENDS[i - 1][0]} | {engine_side[i]} | {e} : {o} | {verdict} |")
    return total, rows, tally


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    with gzip.open(CATALOG, "rt", encoding="utf-8") as f:
        catalog = json.load(f)
    eng = Engine(catalog)
    by_key = {p["key"]: p for p in catalog["perfumes"]}
    acc_ko = {a["key"]: a["nameKo"] for a in catalog["accords"]}
    acc_family = {a["key"]: a["family"] for a in catalog["accords"]}
    answers = read_answers()

    def label(key):
        p = by_key[key]
        return f"{p['brand']} — {p['name']}"

    def accords_ko(key):
        return " · ".join(acc_ko[a] for a in by_key[key]["accords"][:3])

    header = f"> 카탈로그 `{catalog['version']}` · 엔진 v{catalog['engineVersion']} · 후보 향수 {len(catalog['perfumes']):,}개 · `py pipeline/evaluate.py`로 만든 문서"

    # ---------- 블라인드 비교 (따로 파일): 기준선 = 지금 엔진 vs 노트만 보는 방식 ----------
    pairs_by_combo = [(name, eng.recommend(blend(spec), k=5), eng.recommend(blend(spec), k=5, note_only=True))
                      for name, spec in BLENDS]
    blind, engine_side, current_pairs = blind_doc(
        header, "한쪽은 지금 엔진(어코드 + 노트), 다른 쪽은 노트만 보는 방식입니다. 어느 쪽인지는 숨겨 두었습니다.",
        pairs_by_combo, BLIND_SEED, label, accords_ko)
    # 블라인드 문서는 담당자가 답하는 동안 바뀌면 안 되므로, 이미 있으면 --rebuild-blind 일 때만 다시 쓴다 (2026-10-31)
    # 향수 이름이 든 블라인드 문서·고정본·기준표는 비공개 폴더에 쓴다(plan_b_portfolio.md 1-4, 2026-11-11). 공개 docs/에는 요약만
    if "--rebuild-blind" in sys.argv or not private_doc("engine_blind.md").exists():
        private_doc("engine_blind.md").write_text("\n".join(blind), encoding="utf-8")
        write_pairs(private_doc("engine_blind_v7_pairs.json"), BLENDS, current_pairs)

    # 주 비교(2026-11-02): 지금 엔진 v7 vs 엔진 v6. 문서는 --compare-v6 으로 만든다
    v6_side = {}
    if "--compare-v6" in sys.argv or V6_ANSWERS.exists():
        eng6, _, with_v6 = v6_engine()
        pairs_v6 = [(name, eng.recommend(blend(spec), k=5), with_v6(lambda spec=spec: eng6.recommend(blend(spec), k=5)))
                    for name, spec in V6_COMPARE_COMBOS]
        doc_v6, v6_side, lines_v6 = blind_doc(
            header, "한쪽은 지금 엔진, 다른 쪽은 예전 엔진(v6)입니다. 어느 쪽인지는 숨겨 두었습니다.",
            pairs_v6, V6_COMPARE_SEED, label, accords_ko, title="블라인드 비교: 지금 엔진 vs 예전 엔진(v6)")
        if "--compare-v6" in sys.argv and ("--rebuild-blind" in sys.argv or not private_doc("engine_blind_vs_v6.md").exists()):
            private_doc("engine_blind_vs_v6.md").write_text("\n".join(doc_v6), encoding="utf-8")
            write_pairs(private_doc("engine_blind_vs_v6_pairs.json"), V6_COMPARE_COMBOS, lines_v6)

    # ---------- 기준표 ----------
    lines = ["# 추천 엔진 합격 기준표", "", header,
             "> 기준은 docs/design.md 14절. 블라인드 비교는 `engine_blind.md`.", ""]
    if answers is None:
        lines += ["> ⏳ **블라인드 비교 답을 기다리는 중.** 지금 엔진의 추천 목록이 보이는 표(2절 표, 4절)는 답을 받은 뒤에 나옵니다.", ""]
    results = {}

    # 1. 재현: 평가 많은 향수 20개(브랜드 겹치지 않게)의 노트를 그대로 넣으면 그 향수가 Top 3
    picks = reproduction_picks(catalog, eng, 20)
    hit, rows, hits, limits = 0, [], {}, []
    sig = lambda p: tuple(tuple(sorted(p[layer])) for layer in ("top", "middle", "base"))  # noqa: E731
    for p, notes in picks:
        recs = eng.recommend([BlendNote(k, layer, 1.0) for k, layer in notes], k=10)
        groups = [by_key[r["perfumeKey"]]["group"] for r in recs]
        rank = groups.index(p["group"]) + 1 if p["group"] in groups else None  # 같은 향수의 다른 농도도 맞힌 것으로
        ok = bool(rank and rank <= 3)
        hit += ok
        hits[sig(p)] = hits.get(sig(p), False) or ok
        dropped = [k for layer in ("top", "middle", "base") for k in p[layer][3:]]
        if not ok and dropped:
            limits.append(f"- {cell(label(p['key']))}: 층마다 3개 제한으로 {', '.join(eng.notes[k]['nameKo'] for k in dropped)} 빠짐")
        rows.append(f"| {cell(label(p['key']))} | {rank or '10위 밖'} |")
    results["reproduce"] = hit
    unique_hit = sum(hits.values())
    picks100 = reproduction_picks(catalog, eng, 100)
    hard = {(n, v): reproduction_hits(eng, by_key, ps, v)
            for n, ps in ((20, picks), (100, picks100)) for v in ("normal", "two_per_layer", "drop_one")}
    results["reproduce_hard"] = hard
    clones = [p for p, _ in picks if sum(1 for q, _ in picks if sig(q) == sig(p)) > 1]
    lines += ["## 1. 재현 (기준: 20개 중 15개 이상이 Top 3, 2026-10-30 담당자 결정으로 16→15)", "",
              f"**결과: {hit} / 20 {'✅' if hit >= 15 else '❌'}** · 고유 노트 기준(클론은 1개로): {unique_hit} / {len(hits)}", "",
              "- 넣는 노트는 화면 규칙대로 층마다 앞 3개까지. 고유 노트 기준은 노트 데이터가 완전히 같은 향수(클론)를 하나로 세고, 그중 하나라도 맞히면 맞힌 것으로 본다",
              f"- 이 20개 안의 클론: {', '.join(cell(label(p['key'])) for p in clones) or '없음'}", "",
              "어려운 버전(참고, 2026-10-31 — 기본이 거의 만점이라 변별력을 보려고):", "",
              "| 입력 | 20개 | 100개 |", "|---|---|---|",
              f"| 기본: 층마다 3개 | {hard[(20, 'normal')]}/20 | {hard[(100, 'normal')]}/100 |",
              f"| (a) 층마다 2개만 | {hard[(20, 'two_per_layer')]}/20 | {hard[(100, 'two_per_layer')]}/100 |",
              f"| (b) 노트 하나를 무작위로 뺌 (고정 난수 {REPRO_DROP_SEED}) | {hard[(20, 'drop_one')]}/20 | {hard[(100, 'drop_one')]}/100 |", ""]
    if limits:
        lines += ["**알려진 한계: 화면에서 표현 불가** — 층마다 3개까지만 고를 수 있어서 이 향수들의 노트를 다 넣을 수 없다. "
                  "빠진 노트(주로 시트러스)가 향의 성격을 정해서, 남은 노트로 만든 조합이 다른 계열로 기운다.", "", *limits, ""]
    lines += ["<details><summary>향수별 순위</summary>", "", "| 향수 | 순위 |", "|---|---|", *rows, "", "</details>", ""]

    # 2. 맹점
    b0 = blend(BLIND_SPOT)
    recs = eng.recommend(b0, k=5)
    ok = sum(1 for r in recs if {"citrus", "floral"} <= {acc_family[a] for a in by_key[r["perfumeKey"]]["accords"]})
    citrus_first = sum(1 for r in recs if by_key[r["perfumeKey"]]["accords"][0] == "citrus")
    ratios = eng.display_ratios(b0)
    results["blindspot"] = ok
    top3_ok = sum(1 for r in recs if {"citrus", "floral"} <= {acc_family[a] for a in by_key[r["perfumeKey"]]["accords"][:3]})
    lines += ["## 2. 맹점 조합 (기준: Top 5 중 4개 이상이 시트러스와 플로럴을 둘 다 가짐)", "",
              f"**결과: {ok} / 5 {'✅' if ok >= 4 else '❌'}**", "",
              "- 판정 방법: 향수의 어코드 목록 **전체(최대 5개)**를 계열로 바꿔, 시트러스 계열과 플로럴 계열이 둘 다 있으면 통과. "
              "design.md 14절은 \"둘 다 가짐\"이라고만 적었고, 0절 보정 설명은 \"추천 상위 5개 모두에 시트러스가 들어간다\"(순위 무관)라서 전체 목록 기준이 의도에 맞다",
              f"- 참고: 상위 3개 어코드만 보면 {top3_ok} / 5",
              f"- 조합 어코드: {', '.join(f'{acc_ko[a]} {p}%' for a, p in ratios[:4])}",
              f"- Top 5 중 1위 어코드가 시트러스인 향수: {citrus_first}개 (참고: 레몬을 '강'으로 골랐을 때 시트러스가 앞서는지)", ""]
    if answers is not None:
        def family_share(key: str, family: str) -> str:
            vec = eng.vec[key]
            share = sum(v for a, v in zip(eng.accords, vec) if acc_family[a] == family)
            ranks = [str(i + 1) for i, a in enumerate(by_key[key]["accords"]) if acc_family[a] == family]
            return f"{share:.0f}% ({','.join(ranks)}번째)" if ranks else "없음"

        lines += ["| 순위 | 향수 | 상위 어코드 | 시트러스 계열 비중 | 플로럴 계열 비중 | 점수 |", "|---|---|---|---|---|---|",
                  *[f"| {i + 1} | {cell(label(r['perfumeKey']))} | {accords_ko(r['perfumeKey'])} "
                    f"| {family_share(r['perfumeKey'], 'citrus')} | {family_share(r['perfumeKey'], 'floral')} | {r['score']:.3f} |"
                    for i, r in enumerate(recs)], "",
                  "비중 = 향수 어코드 벡터(어코드 강도, 없으면 목록 순서대로 5·4·3·2·1, 합 100)에서 그 계열 어코드가 차지하는 몫.", ""]

    # 3. 블라인드 비교 결과
    need = math.ceil(0.6 * len(BLENDS))  # 기준: 조합의 60% 이상 (10개면 6개, 12개면 8개)
    if V6_ANSWERS.exists():
        v6_ans = read_answers(V6_ANSWERS, len(V6_COMPARE_COMBOS))
        lines += [f"## 3. 블라인드 비교 — 주 비교: 지금 엔진 vs 예전 엔진 v6 "
                  f"(기준: 지금 엔진 쪽을 {len(V6_COMPARE_COMBOS)}개 중 {math.ceil(0.6 * len(V6_COMPARE_COMBOS))}개 이상)", "",
                  "> ⚠️ 이 답은 엔진 v7 때 받았다. 표의 '지금 엔진'은 그때의 v7이고, v8의 블라인드는 새 조합으로 따로 받는다.", "",
                  *combo_result(v6_ans, v6_side, V6_COMPARE_COMBOS), ""]
        results["blind_v6"] = sum(1 for i, ab in v6_ans["combos"].items() if v6_side[i] == ab)
    lines += [f"## 3. 블라인드 비교 — 기준선: 지금 엔진 vs 노트만 보는 방식 (기준: 지금 엔진 쪽을 {len(BLENDS)}개 중 {need}개 이상 고름)", ""]
    if answers is None:
        lines += ["`engine_blind.md`에서 답을 받은 뒤 채웁니다.", ""]
    else:
        source = answers["source"]
        if source != "담당자":
            lines += [f"> ⚠️ **임시 답안 (source: {source})**: 사람이 아니라 AI가 향을 맡지 않고 노트 피라미드 지식과 "
                      "어코드 라벨로 고른 답이다. 어코드 엔진 쪽에 유리하게 치우쳤을 수 있다. **담당자 답안이 오면 그걸 기준으로 한다.**", ""]
        pairs_file = answers["pairs"]
        if answers["lines"] and pairs_file and not pairs_file.exists():
            # 고정본이 없으면 지금 문서로 대신 채점하지 않는다(줄 구성이 달라 결과가 틀어짐)
            lines += [f"`{pairs_file.name}`(비공개)이 없어 채점을 건너뜀 — 비공개 저장소 pipeline-data-out/private_docs/를 "
                      "pipeline/data/out/private_docs/에 복사하면 채점", ""]
        elif answers["lines"]:
            if pairs_file and pairs_file.exists():
                pairs = [c["lines"] for c in json.loads(pairs_file.read_text(encoding="utf-8"))["combos"]]
            else:
                pairs = current_pairs
            wins, rows, t = score_lines(answers, pairs, engine_side)
            results["blind"] = wins
            decided = t["engine"] + t["other"]
            share = f"- 줄 단위: 엔진 쪽 {t['engine']} / {decided}줄 ({t['engine'] / decided:.0%})" if decided else "- 줄 단위: 판별 가능한 줄 없음"
            consistent = "모두 같은 향수를 골랐음" if not t["inconsistent"] else "다르게 고름 " + ", ".join(t["inconsistent"])
            doc_note = f"- 채점 기준: `{pairs_file.name if pairs_file else 'engine_blind.md (지금)'}`"
            if pairs != current_pairs:
                doc_note += " — ⚠️ 지금 문서와 줄 구성이 다름(답은 고정본 기준)"
            lines += [f"**결과: {wins:g} / {len(pairs)} {'✅' if wins >= math.ceil(0.6 * len(pairs)) else '❌'}** (조합마다 남은 줄에서 엔진 쪽을 더 많이 고르면 1, 같으면 0.5)", "",
                      share,
                      f"- 뺀 줄 — 양쪽이 같은 향수: {', '.join(t['same']) or '없음'} · 자리만 바뀐 같은 쌍(뒤 줄은 세지 않음): {', '.join(t['dup']) or '없음'}",
                      f"- 자리만 바뀐 쌍의 판단 일관성: {consistent}",
                      doc_note, "",
                      "| 조합 | 지금 엔진 쪽 | 엔진 : 다른 쪽 | 판정 |", "|---|---|---|---|", *rows, ""]
        else:
            results["blind"] = sum(1 for i, ab in answers["combos"].items() if engine_side[i] == ab)
            lines += [*combo_result(answers, engine_side, BLENDS), ""]

    # 4. 눈으로 평가 (지금 엔진의 목록이 보이므로 블라인드 답 뒤에만)
    lines += ["## 4. 눈으로 평가 (기준: 평균 3.5점 이상)", ""]
    all_brands, top1, top10 = set(), [], []
    eye, tops = [], {}
    # 블라인드 답을 받은 조합만 지금 엔진의 목록을 보여 준다 (답 안 한 조합의 A/B가 드러나지 않게)
    answered = set(range(1, len(BLENDS) + 1)) if answers and answers["lines"] else set(answers["combos"]) if answers else set()
    for i, (name, spec) in enumerate(BLENDS, 1):
        b = blend(spec)
        r10 = eng.recommend(b, k=10)
        tops[i] = r10
        all_brands |= {by_key[r["perfumeKey"]]["brand"] for r in r10}
        top1.append(r10[0]["score"])
        top10.append(r10[-1]["score"])
        if i not in answered:
            continue
        score_text = f"{answers['scores'][i]}점" if answers["scores"].get(i) else "☐"
        eye += [f"**{i}. {name}** — 조합 어코드: {', '.join(f'{acc_ko[a]} {p}%' for a, p in eng.display_ratios(b)[:4])} — 점수: {score_text}", "",
                "| 순위 | 향수 | 상위 어코드 | 점수 | 등급 |", "|---|---|---|---|---|",
                *[f"| {j + 1} | {cell(label(r['perfumeKey']))} | {accords_ko(r['perfumeKey'])} | {r['score']:.3f} | {r['grade']} |"
                  for j, r in enumerate(r10[:5])], ""]
    if answers is None:
        lines += ["블라인드 비교 답을 받은 뒤, 조합마다 지금 엔진의 Top 5를 보여 드리고 1~5점을 받습니다.", ""]
    elif not answers["scores"]:
        lines += ["**점수 대기**: 조합마다 아래 Top 5를 보고 1~5점을 `engine_blind_answers.txt`의 `점수:` 줄에 적는다"
                  "(`1=4 11=3`처럼 일부만 적어도 된다). 블라인드 답을 받은 조합만 보인다.", "", *eye]
    else:
        avg = statistics.mean(answers["scores"].values())
        results["eye"] = avg
        if answers["source"] != "담당자":
            lines += [f"> ⚠️ **임시 점수 (source: {answers['source']})**: 사람이 아니라 AI가 향을 맡지 않고 노트 지식과 "
                      "어코드 라벨로 매긴 점수다. **담당자 점수가 오면 그걸로 덮어쓴다.**", ""]
        part = "" if len(answers["scores"]) == len(BLENDS) else f" (점수 {len(answers['scores'])} / {len(BLENDS)}개만)"
        lines += [f"**결과: 평균 {avg:.1f}점 {'✅' if avg >= 3.5 else '❌'}**{part}", "", *eye]

    # 5. 다양성
    results["brands"] = len(all_brands)
    lines += [f"## 5. 다양성 (기준: 조합 {len(BLENDS)}개의 Top 10 전체에서 서로 다른 브랜드 40개 이상)", "",
              f"**결과: {len(all_brands)}개 {'✅' if len(all_brands) >= 40 else '❌'}**", ""]

    # 6. 등급 기준값 참고
    lines += ["## 6. 점수 분포 (등급 기준값 정하기용)", "",
              f"- 1위 점수: 평균 {statistics.mean(top1):.3f} · 최소 {min(top1):.3f} · 최대 {max(top1):.3f}",
              f"- 10위 점수: 평균 {statistics.mean(top10):.3f} · 최소 {min(top10):.3f} · 최대 {max(top10):.3f}",
              f"- 지금 기준(engine_ref.py): {engine_ref.GRADE_VERY_SIMILAR} 이상 매우 비슷 · {engine_ref.GRADE_SIMILAR} 이상 비슷 · 그 아래 참고", "",
              "### 등급 기준값 후보 (눈으로 평가 점수 기준, 2026-10-31)", ""]
    scores = answers["scores"] if answers else {}
    if scores:
        lines += ["- 4~5점 조합의 1위가 '매우 비슷'인 비율이 높고, 2점 이하 조합에 '매우 비슷'이 적을수록 사람 판단과 맞는다.",
                  f"- 점수 받은 조합 {len(scores)}개 · 4~5점 {sum(1 for v in scores.values() if v >= 4)}개 · "
                  f"2점 이하 {sum(1 for v in scores.values() if v <= 2)}개", "",
                  "| 매우 비슷 / 비슷 | 4~5점 조합 중 1위가 매우 비슷 | 2점 이하 조합 중 Top 5에 매우 비슷이 있음 "
                  f"| 매우 비슷이 하나도 없는 조합 ({len(tops)}개 중) | Top 10 등급: 매우 / 비슷 / 참고 |",
                  "|---|---|---|---|---|", *grade_candidate_rows(tops, scores), ""]
    else:
        lines += ["눈으로 평가 점수가 들어오면 후보 "
                  + ", ".join(f"{a}/{b}" for a, b in GRADE_CANDIDATES) + "마다 사람 점수와 맞는 정도를 계산한다.", ""]

    # 7. 계산 시간 (Python 참고값. 앱의 TypeScript 엔진은 Vitest 엔진 테스트에서 따로 잰다)
    t = time.perf_counter()
    for _, spec in BLENDS:
        eng.recommend(blend(spec), k=10)
    ms = (time.perf_counter() - t) * 1000 / len(BLENDS)
    lines += ["## 7. 계산 시간", "", f"- Python 참조 엔진 1회 평균 {ms:.0f}ms (참고값. 기준 300ms는 앱의 TypeScript 엔진으로 잰다)", ""]

    private_doc("engine_report.md").write_text("\n".join(lines), encoding="utf-8")  # 향수 이름이 들어가 비공개. 공개 docs/는 요약본
    old_key = DOCS / "engine_blind_key.md"
    if old_key.exists():
        old_key.unlink()  # 예전 방식의 정답 파일 (이제 남기지 않음)
    summary = (f"재현 {results['reproduce']}/20 (2개 {results['reproduce_hard'][(20, 'two_per_layer')]} · 하나 뺌 {results['reproduce_hard'][(20, 'drop_one')]}) · 맹점 {results['blindspot']}/5 (시트러스 1위 {citrus_first}) · "
               f"브랜드 {results['brands']}개 · Python {ms:.0f}ms/회")
    if answers and "blind" in results:
        summary += f" · 블라인드 {results['blind']:g} ({answers['source']})"
        if "eye" in results:
            summary += f" · 눈으로 {results['eye']:.1f}점"
    print(summary)


if __name__ == "__main__":
    main()
