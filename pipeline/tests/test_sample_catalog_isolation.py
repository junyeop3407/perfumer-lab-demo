"""샘플 생성기가 실제 데이터를 쓰지 않는지 더 엄격하게 확인 (QA팀 추가 테스트, 승인 대상 아님 — 2026-11-18 담당자 OK).

test_sample_catalog.py의 test_reads_no_real_data는 builtins.open·Path.open만 가로챈다.
여기서는 생성기를 저장소 밖 임시 폴더에 복사해(필요한 파일 3개만) 다른 파이썬 프로세스로 돌리고,
파이썬의 감사 훅(sys.addaudithook, 'open' 이벤트)으로 io.open·os.open·gzip 등 모든 파일 열기를 기록한다.
- 실제 카탈로그 파일이 없는 환경(Mac처럼)에서도 만들어지는지
- 실제 데이터 모양의 미끼 파일을 놓아도 열지 않는지 (+ 감사 훅이 실제로 잡는지 망가뜨려 확인)
- 같은 seed면 어느 환경에서 만들어도 바이트까지 같은지
- 결과에 실제 브랜드·향수 이름이 없는지 (export:web:public과 같은 실제 이름 검사·목록. 키나 목록이 없으면 건너뜀)
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

PIPELINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PIPELINE))

import real_names as N  # noqa: E402
import sample_catalog as S  # noqa: E402

NEEDED = ("sample_catalog.py", "catalog_rules.py", "manual/notes_ko.csv")
# 실제 데이터가 있는 자리(파이프라인 기준). 내용은 가짜 글자지만 열리면 걸린다
DECOYS = (
    "data/out/catalog.json.gz",
    "data/out/catalog_v7_compare.json.gz",
    "data/out/real_name_hashes.txt",
    "data/out/private_docs/copy_suspects.csv",
    "data/raw/parfumo_data_clean.csv",
    "data/raw/decant/perfumes.db.gz",
    "../app/assets/catalog/catalog.real.json.gz",
)

# 다른 프로세스에서 돈다: 감사 훅을 걸고 생성기를 실행한 뒤, 연 파일 목록을 JSON 한 줄로 낸다
DRIVER = r"""
import json, os, sys
root = os.path.realpath(sys.argv[1]); out = sys.argv[2]
opened = []; banned = []
def hook(event, args):
    if event == "open" and isinstance(args[0], (str, bytes, os.PathLike)):
        p = os.fsdecode(args[0])
        opened.append(os.path.realpath(p if os.path.isabs(p) else os.path.join(os.getcwd(), p)))
    elif event in ("subprocess.Popen", "os.system", "os.exec", "os.spawn", "os.posix_spawn", "socket.connect", "urllib.Request"):
        banned.append(event)
sys.addaudithook(hook)
sys.path.insert(0, os.path.join(root, "pipeline"))
import sample_catalog
if len(sys.argv) > 3:  # 망가뜨려 보기: 생성 중에 미끼 파일 하나를 읽는다
    _build = sample_catalog.build
    def build(*a, **k):
        target = sys.argv[3]  # 상대 경로면 임시 폴더 안 미끼, 절대 경로면 임시 폴더 밖 파일
        open(target if os.path.isabs(target) else os.path.join(root, "pipeline", target), "rb").read()
        return _build(*a, **k)
    sample_catalog.build = build
code = sample_catalog.main(["--out", out])
print("OPENED=" + json.dumps(sorted(set(opened))))
print("PYTHON=" + json.dumps(sorted({os.path.realpath(x) for x in (sys.prefix, sys.base_prefix, sys.exec_prefix)})))
print("BANNED=" + json.dumps(banned))
sys.exit(code or 0)
"""


def _copy_generator(root: Path, decoys: bool) -> Path:
    pipe = root / "pipeline"
    for rel in NEEDED:
        (pipe / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(PIPELINE / rel, pipe / rel)
    if decoys:
        for rel in DECOYS:
            f = (pipe / rel).resolve()
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text("DECOY real data — must never be opened\n", encoding="utf-8")
    return pipe


def _run(root: Path, read_decoy: str | None = None) -> tuple[bytes, set[Path]]:
    out = root / "out" / "sample.json.gz"
    out.parent.mkdir(parents=True, exist_ok=True)
    # -X utf8: Windows에서 자식 프로세스 출력이 cp949로 나와 읽지 못하는 것을 막는다(-I는 PYTHONIOENCODING을 무시함)
    args = [sys.executable, "-I", "-X", "utf8", "-c", DRIVER, str(root), str(out)] + ([read_decoy] if read_decoy else [])
    r = subprocess.run(args, cwd=root, capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert r.returncode == 0, r.stderr[-2000:]
    got = {l.split("=", 1)[0]: json.loads(l.split("=", 1)[1]) for l in r.stdout.splitlines() if l.split("=", 1)[0] in ("OPENED", "PYTHON", "BANNED")}
    assert got["BANNED"] == [], f"다른 프로그램 실행·네트워크 연결: {got['BANNED']}"
    python = [Path(p) for p in got["PYTHON"]]
    # 파이썬 설치 폴더(표준 라이브러리) 안 파일만 빼고 전부 남긴다 — 임시 폴더 밖 어디를 읽어도(절대 경로·홈·저장소) 여기 남는다
    opened = {Path(p) for p in got["OPENED"] if not any(py in Path(p).parents for py in python)}
    return out.read_bytes(), opened


def _data_files_opened(root: Path, opened: set[Path]) -> set[Path]:
    """연 파일 중 임시 폴더 안의 파이썬 코드(.py·__pycache__)와 결과를 쓰는 out/ 폴더를 뺀 것 = 생성기가 읽은 데이터 파일.
    임시 폴더 밖 파일(파이썬 설치 폴더 제외)은 모두 그대로 남는다"""
    base = root.resolve()
    out = (root / "out").resolve()
    return {p for p in opened
            if not (base in p.parents and (out in p.parents or p.suffix == ".py" or "__pycache__" in p.parts))}


def test_builds_where_no_real_files_exist(tmp_path):
    """Mac처럼 실제 카탈로그·원본이 하나도 없는 곳: 파일 3개만 있어도 만들어지고, 저장소에서 만든 것과 바이트까지 같다"""
    pipe = _copy_generator(tmp_path, decoys=False)
    assert not (pipe / "data").exists()
    body, opened = _run(tmp_path)
    assert _data_files_opened(tmp_path, opened) == {(pipe / "manual" / "notes_ko.csv").resolve()}
    assert body == S.to_bytes(S.build()), "같은 seed면 어느 환경에서 만들어도 같은 바이트"
    assert json.loads(__import__("gzip").decompress(body))["source"]["name"] == "sample"


def test_does_not_open_real_files_even_if_present(tmp_path):
    """실제 데이터 자리에 미끼 파일을 놓아도 노트 한글명 표 말고는 아무 파일도 열지 않는다(io.open·os.open·gzip 포함)"""
    pipe = _copy_generator(tmp_path, decoys=True)
    body, opened = _run(tmp_path)
    assert _data_files_opened(tmp_path, opened) == {(pipe / "manual" / "notes_ko.csv").resolve()}
    for rel in DECOYS:
        assert (pipe / rel).resolve() not in opened, rel
    assert body == S.to_bytes(S.build()), "미끼 파일이 있어도 결과는 같다"


@pytest.mark.parametrize("decoy", ["data/out/catalog.json.gz", "data/raw/decant/perfumes.db.gz"])
def test_spy_catches_a_real_file_read(tmp_path, decoy):
    """망가뜨려 보기: 생성기가 실제 데이터 자리의 파일을 읽으면 위 검사가 잡는다(감사 훅이 꺼져 있지 않은지)"""
    pipe = _copy_generator(tmp_path, decoys=True)
    _, opened = _run(tmp_path, read_decoy=decoy)
    assert (pipe / decoy).resolve() in _data_files_opened(tmp_path, opened)


def test_spy_catches_a_read_outside_the_copy(tmp_path):
    """망가뜨려 보기: 임시 폴더 밖 파일을 절대 경로로 읽어도(저장소의 실제 카탈로그를 직접 여는 경우) 잡는다(리뷰 11-18 중간)"""
    outside = tmp_path / "elsewhere" / "catalog.json.gz"
    outside.parent.mkdir()
    outside.write_text("DECOY", encoding="utf-8")
    root = tmp_path / "copy"
    _copy_generator(root, decoys=False)
    _, opened = _run(root, read_decoy=str(outside))
    assert outside.resolve() in _data_files_opened(root, opened)


def test_same_seed_same_bytes_across_processes(tmp_path):
    """프로세스마다 해시 시드(PYTHONHASHSEED)가 무작위라 set·dict 순서에 기대는 비결정이 있으면 3번 중에 드러난다"""
    runs = []
    for i in range(3):
        root = tmp_path / f"r{i}"
        _copy_generator(root, decoys=(i % 2 == 1))
        runs.append(_run(root)[0])
    assert runs[0] == runs[1] == runs[2]
    assert S.to_bytes(S.build(seed=1)) != S.to_bytes(S.build(seed=2)), "seed가 다르면 결과도 달라야 한다"


def test_no_real_brand_or_perfume_names(tmp_path):
    """키 있는 컴퓨터에서만 실제 검사. 공개 빌드(npm run export:web:public)와 같은 실제 이름 검사·같은 목록(pipeline/data/out/real_name_hashes.txt, SCENT_KEY_SECRET).
    키나 목록(또는 비공개 카탈로그)이 없는 컴퓨터에서는 건너뛴다 — 지어낸 목록으로 하는 검사는 test_real_names.py"""
    out = tmp_path / "sample.json.gz"
    S.main(["--out", str(out)])
    res = N.check(out, N.DEFAULT_HASHES)
    if res.status == "skipped":
        pytest.skip(f"실제 이름 목록으로 검사 못 함: {res.reason}")
    assert res.status == "pass", f"실제 이름 {len(res.hits)}곳(이름은 출력하지 않음)"
