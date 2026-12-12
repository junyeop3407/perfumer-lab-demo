"""2026-12-12 담당자 지시: run.sh가 헛돌지 않게 — node·npx를 못 띄우거나, 결과 숫자를 못 읽거나, 0개가 돌면 실패.

Windows B(Git Bash UCRT64)에서 node가 "Bad address"로 뜨지 못했는데 종료 코드가 0이라 run.sh가 통과로 끝났다
(Vitest 줄 숫자 없음, 화면 줄에 오류 글자). 단계마다 결과 줄을 tests/run-results.sh의 need_result로 확인한다.
run.sh 전체를 여기서 돌리면 run.sh → pytest → run.sh로 되돌아오므로, 확인 함수만 시험하고
run.sh가 단계마다 그 함수를 쓰는지는 글자로 본다(끝까지 돌린 확인은 docs/NOTES.md 2026-12-12).
"""
import subprocess
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parents[2]
HELPER = APP / "tests" / "run-results.sh"
RUN_SH = APP / "tests" / "run.sh"
BAD = "tests/run.sh: line 64: /c/Program Files/nodejs/node: Bad address"


def need(kind: str, text: str) -> subprocess.CompletedProcess:
    return subprocess.run(["bash", "-c", f'source "{HELPER.as_posix()}"; need_result "$1" "$2"', "_", kind, text],
                          capture_output=True, text=True, encoding="utf-8")


GOOD = {
    "pytest": "258 passed, 10 skipped in 12.10s",
    "vitest": "      Tests  529 passed | 8 skipped (537)",
    "screen": "승인 32/48 통과(아직 화면 없음 13, 건너뜀 3) · 회귀 135/135 통과",
    "devweb": "  3 passed (40.1s)",
    "server": "서버: 656/656 통과 (건너뜀 1)",
}


@pytest.mark.parametrize("kind", list(GOOD))
def test_정상_결과는_통과(kind):
    r = need(kind, GOOD[kind])
    assert r.returncode == 0, r.stderr


@pytest.mark.parametrize("kind", list(GOOD))
@pytest.mark.parametrize("text", ["", BAD, "Tests  0 passed (0)", "0 passed in 0.1s", "승인 0/48 통과 · 회귀 5/5 통과", "서버: 0/0 통과", "  0 passed (1s)"])
def test_숫자가_없거나_0개면_실패(kind, text):
    r = need(kind, text)
    assert r.returncode != 0
    assert "실패" in r.stderr


def test_모르는_종류는_실패():
    assert need("whatever", "10 passed").returncode != 0


def test_run_sh가_여섯_단계_모두_결과를_확인한다():
    src = RUN_SH.read_text(encoding="utf-8")
    assert 'source tests/run-results.sh' in src
    for kind in GOOD:
        assert f"need_result {kind} " in src, kind
