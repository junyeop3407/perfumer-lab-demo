"""2026-11-15 QA·Gemini 리뷰(c790cff..HEAD) 회귀: tests/run.sh 잠금.

같은 컴퓨터에서 run.sh 두 개가 겹치면(커밋 전 훅 + 응답 끝 훅 등) 서버 테스트가
build/test-results를 두고 부딪쳐 가짜 실패가 났다(2026-11-15 실제로 NoSuchFileException).
→ tests/run-lock.sh: 먼저 돈 쪽이 끝날 때까지 기다리고, 주인이 없는 잠금(죽은 PID)은 넘겨받는다.
"""
import os
import subprocess
import time
from pathlib import Path

APP = Path(__file__).resolve().parents[2]
LOCK_SH = APP / "tests" / "run-lock.sh"


def bash(script: str, lock_dir: Path, wait: int = 2, **kw) -> subprocess.Popen:
    env = {**os.environ, "RUN_LOCK_DIR": str(lock_dir), "RUN_LOCK_WAIT": str(wait)}
    return subprocess.Popen(["bash", "-c", f'source "{LOCK_SH}"; {script}'], env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", **kw)


def _live_bash_pid() -> tuple[subprocess.Popen, str]:
    """살아 있는 다른 프로세스의 PID — bash가 보는 PID로(Windows Git Bash의 kill -0은 os.getpid() 같은 Windows PID를 못 봄)."""
    p = subprocess.Popen(["bash", "-c", "echo $$; sleep 60"], stdout=subprocess.PIPE, text=True, encoding="utf-8")
    return p, p.stdout.readline().strip()


def test_잠금_파일이_있다():
    assert LOCK_SH.is_file()


def test_다른_run_sh가_잡고_있으면_기다리다가_시간이_넘으면_실패(tmp_path):
    lock = tmp_path / "run.lock"
    holder = bash("run_lock_acquire && echo got && sleep 5", lock)
    assert holder.stdout.readline().strip() == "got"
    t0 = time.time()
    second = bash("run_lock_acquire && echo got2", lock, wait=1)
    out, err = second.communicate(timeout=10)
    holder.kill()
    assert second.returncode != 0
    assert "got2" not in out
    assert "run.sh" in err and "돌고" in err
    assert time.time() - t0 >= 1


def test_먼저_돈_쪽이_끝나면_이어서_돈다(tmp_path):
    lock = tmp_path / "run.lock"
    holder = bash("run_lock_acquire && echo got && sleep 1", lock)
    assert holder.stdout.readline().strip() == "got"
    second = bash("run_lock_acquire && echo got2", lock, wait=10)
    out, _ = second.communicate(timeout=15)
    holder.wait(timeout=5)
    assert second.returncode == 0 and "got2" in out
    assert not lock.exists(), "끝나면 잠금을 지운다"


def test_주인이_죽은_잠금은_넘겨받는다(tmp_path):
    lock = tmp_path / "run.lock"
    lock.mkdir()
    (lock / "pid").write_text("999999\n")  # 없는 PID
    p = bash("run_lock_acquire && echo got", lock, wait=1)
    out, _ = p.communicate(timeout=10)
    assert p.returncode == 0 and "got" in out


# 2026-11-15 담당자 Q4: 남은 잠금 넘겨받기 — PID가 비었거나(적기 전에 죽음), 10분 넘게 오래됐으면(PID를 다른 프로세스가 다시 씀)
def _age(path: Path, seconds: int) -> None:
    t = time.time() - seconds
    os.utime(path, (t, t))


def test_PID가_빈_잠금은_넘겨받는다(tmp_path):
    lock = tmp_path / "run.lock"
    lock.mkdir()  # pid 파일 없음
    _age(lock, 10)  # 막 만든 잠금(주인이 아직 PID를 적는 중)은 아니게
    p = bash("run_lock_acquire && echo got", lock, wait=3)
    out, _ = p.communicate(timeout=10)
    assert p.returncode == 0 and "got" in out


def test_막_만든_PID_빈_잠금은_바로_뺏지_않는다(tmp_path):
    lock = tmp_path / "run.lock"
    lock.mkdir()  # 방금 만듦: 주인이 곧 PID를 적는다
    p = bash("run_lock_acquire && echo got", lock, wait=1)
    out, err = p.communicate(timeout=10)
    assert p.returncode != 0 and "got" not in out


def test_10분_넘은_잠금은_PID가_살아_있어도_넘겨받는다(tmp_path):
    lock = tmp_path / "run.lock"
    lock.mkdir()
    owner, pid = _live_bash_pid()
    (lock / "pid").write_text(f"{pid}\n")  # 살아 있는 다른 프로세스(PID 재사용 흉내)
    _age(lock, 11 * 60)
    p = bash("run_lock_acquire && echo got", lock, wait=3)
    out, _ = p.communicate(timeout=10)
    owner.kill()
    assert p.returncode == 0 and "got" in out


def test_10분_안_된_살아_있는_잠금은_기다린다(tmp_path):
    lock = tmp_path / "run.lock"
    lock.mkdir()
    owner, pid = _live_bash_pid()
    (lock / "pid").write_text(f"{pid}\n")
    _age(lock, 9 * 60)
    p = bash("run_lock_acquire && echo got", lock, wait=1)
    out, _ = p.communicate(timeout=10)
    owner.kill()
    assert p.returncode != 0 and "got" not in out
