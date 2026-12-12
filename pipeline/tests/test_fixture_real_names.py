"""테스트 기준 데이터에 실제 향수·브랜드 이름이 0건 (2026-11-19 담당자 OK, Plan B 공개 전).

tests/fixtures(가짜 원본·가짜 카탈로그)와 golden을 실제 이름 검사(pipeline/real_names.py, 해시 대조)로 본다.
- JSON(.json·.json.gz)은 검사 도구가 모든 글자 값을 칸별로 본다(이름·그룹 칸 포함).
- CSV는 모든 칸을 하나씩 본다(칸 경계를 넘어 이어 읽지 않음 — 11-19의 T006·T022 걸림은 칸 경계 걸침이라 원래 안 걸림).
  허용은 synthetic_parfumo.csv 행 T018 칸 Base_Notes 하나(노트 낱말이 우연히 이어진 꼴), 내용 해시까지 고정(2026-11-20 담당자 OK).
  내용이 바뀌면 허용이 풀리고 테스트가 실패한다. 새 우연 일치가 생겨도 실패.
- 그 밖의 파일은 통째로 본다.
이름은 출력하지 않는다(위치만). 키(SCENT_KEY_SECRET)나 해시 목록이 없는 컴퓨터에서는 건너뛴다.
"""
import csv
import hashlib
import json
import sys
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(APP / "pipeline"))
import real_names as R  # noqa: E402

DATA = sorted(p for p in (APP / "tests" / "fixtures").iterdir() if p.is_file()) + [APP / "tests" / "golden" / "recommend_cases.json"]
NAME_COLUMNS = {"Name": "name", "Brand": "brand"}  # 검사 도구의 이름 칸(글자 값 전체가 향수 이름인 경우까지 봄)
# 우연 일치로 허용하는 칸은 이것 하나뿐(2026-11-20 담당자 OK). (파일, 행 Number, 칸) → 내용 sha256. 내용이 바뀌면 허용이 풀린다.
ALLOWED = {("synthetic_parfumo.csv", "T018", "Base_Notes"): "4496daa3b7c6167f9d9ad7158b01f3aeca16574517b4210f536f5cbbcc636861"}


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _rows(path: Path) -> list[dict]:
    return list(csv.DictReader(path.open(encoding="utf-8")))


def allowed_cell_changed(path: Path) -> list[str]:
    """허용 칸이 없어졌거나 내용이 고정값과 다르면 그 칸 이름(내용은 담지 않는다)"""
    out = []
    for (fname, row, col), pin in ALLOWED.items():
        if path.name != fname:
            continue
        hit = [r for r in _rows(path) if r.get("Number") == row]
        if len(hit) != 1 or _sha(hit[0].get(col) or "") != pin:
            out.append(f"{row} {col}")
    return out


def target(path: Path, tmp_path: Path) -> Path:
    """CSV는 모든 칸을 하나씩 검사 도구에 넘긴다(칸 경계를 넘어 이어 읽지 않음). 허용 칸은 내용이 고정값과 같을 때만 뺀다."""
    if path.suffix != ".csv":
        return path
    cells = []
    for i, r in enumerate(_rows(path)):
        row_id = r.get("Number") or str(i)
        cell = {}
        for col, value in r.items():
            if col is None or value is None:  # 머리줄보다 칸이 많거나 적은 줄
                value = json.dumps(value, ensure_ascii=False) if col is None else ""
                col = col or "<넘친 칸>"
            pin = ALLOWED.get((path.name, row_id, col))
            if pin is not None and _sha(value) == pin:
                continue
            cell[NAME_COLUMNS.get(col, col)] = value
        cells.append(cell)
    out = tmp_path / (path.stem + ".cells.json")
    out.write_text(json.dumps(cells, ensure_ascii=False), encoding="utf-8")
    return out


@pytest.mark.parametrize("path", DATA, ids=[p.name for p in DATA])
def test_no_real_names_in_test_data(path, tmp_path):
    assert allowed_cell_changed(path) == [], "허용 칸 내용이 바뀜"
    res = R.check(target(path, tmp_path))
    if res.status == "skipped":
        pytest.skip(f"실제 이름 검사를 못 함: {res.reason}")
    assert res.status != "fail", f"{path.name}: 실제 이름으로 보이는 글자 {res.hits}곳(브랜드 {res.brand_hits}, 향수 이름 {res.name_hits}), 위치 {res.places}"


FAKE_SECRET = "test-only-secret"  # 진짜 키가 아님. 가짜 이름 목록을 만들어 검사 방식만 확인한다(모든 컴퓨터에서 돎)
FAKE_NAME = "Zyqor Vantelle"  # 가상 이름(실제 향수 아님)


def fake_hashes(tmp_path: Path, monkeypatch) -> Path:
    """가짜 키로 FAKE_NAME 하나만 든 이름 목록을 만든다"""
    monkeypatch.setenv(R.SECRET_ENV, FAKE_SECRET)
    p = tmp_path / "fake_hashes.txt"
    p.write_text(f"# check {R._h(FAKE_SECRET, R.CHECK_TAG)}\n# source fake\nn {R._h(FAKE_SECRET, R.normalize(FAKE_NAME))}\n", encoding="utf-8")
    return p


def fixture_copy(tmp_path: Path, row: str, col: str, value: str) -> Path:
    """가짜 원본 CSV 사본에서 (행, 칸) 하나만 바꾼다"""
    src = APP / "tests" / "fixtures" / "synthetic_parfumo.csv"
    rows = list(csv.DictReader(src.open(encoding="utf-8")))
    hit = [r for r in rows if r["Number"] == row]
    assert len(hit) == 1
    hit[0][col] = value
    out = tmp_path / "copy" / src.name  # 파일 이름은 같게(허용 칸은 파일 이름으로 찾는다)
    out.parent.mkdir()
    with out.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return out


@pytest.mark.parametrize("row,col", [("T001", "Top_Notes"), ("T005", "Middle_Notes"), ("T018", "Top_Notes"),
                                     ("T030", "Perfumers"), ("T010", "URL"), ("T018", "Base_Notes")])
def test_csv_every_cell_is_checked(tmp_path, monkeypatch, row, col):
    """구멍 막기(2026-11-20 담당자 OK): 이름·브랜드가 아닌 칸(노트 등)에 실제 이름이 들어가도 실패해야 한다.
    T018 Base_Notes도 내용이 바뀌면 더는 허용되지 않고 검사된다."""
    hashes = fake_hashes(tmp_path, monkeypatch)
    path = fixture_copy(tmp_path, row, col, f"Rose, {FAKE_NAME}, Musk")
    res = R.check(target(path, tmp_path), hashes)
    assert res.status == "fail" and res.name_hits >= 1, f"{row} {col} 칸의 이름을 못 잡음"


def test_allowed_cell_is_pinned(tmp_path):
    """허용은 T018 Base_Notes 하나뿐이고 내용까지 고정: 지금 내용이면 문제 없음, 한 글자라도 바뀌면 걸림"""
    real = APP / "tests" / "fixtures" / "synthetic_parfumo.csv"
    assert len(ALLOWED) == 1
    assert allowed_cell_changed(real) == []
    cells = json.loads(target(real, tmp_path).read_text(encoding="utf-8"))
    missing = [(c.get("Number"), k) for c in cells for k in _rows(real)[0] if NAME_COLUMNS.get(k, k) not in c]
    assert missing == [("T018", "Base_Notes")]  # 빠지는 칸은 이 하나뿐
    changed = fixture_copy(tmp_path, "T018", "Base_Notes", "Musk")
    assert allowed_cell_changed(changed) == ["T018 Base_Notes"]


def test_csv_name_check_catches_a_real_name(tmp_path):
    """망가뜨려 보기: 이름 칸만 보는 방식도 실제 이름을 잡는지 — 고치기 전 가짜 원본(git의 a0aacae 판)으로 확인"""
    import subprocess
    try:
        old = subprocess.run(["git", "show", "a0aacae:apps/scent-studio/tests/fixtures/synthetic_parfumo.csv"], cwd=APP,
                             capture_output=True, check=True).stdout
    except (subprocess.CalledProcessError, FileNotFoundError):
        pytest.skip("git 기록을 읽지 못함")
    p = tmp_path / "old.csv"
    p.write_bytes(old)
    res = R.check(target(p, tmp_path))
    if res.status == "skipped":
        pytest.skip(f"실제 이름 검사를 못 함: {res.reason}")
    assert res.status == "fail" and res.name_hits >= 1
