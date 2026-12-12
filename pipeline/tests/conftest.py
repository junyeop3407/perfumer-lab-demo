"""파이프라인 테스트 준비 코드(검사 내용 아님, docs/NOTES.md 2026-11-20).

Windows: subprocess로 "bash"를 부르면 Windows가 PATH보다 System32를 먼저 찾아, WSL 실행기(C:\\Windows\\System32\\bash.exe)가
잡히는 컴퓨터가 있다(WSL이 없으면 안내 글만 찍고 실패 — 2026-11-20 C:\\perfumer-lab 컴퓨터). run.sh(Git Bash)의 PATH 순서대로
찾은 bash로 바꿔 준다. 맨 앞 글자가 정확히 "bash"인 목록 호출만 바꾸고, 다른 것은 건드리지 않는다.
"""
import shutil
import subprocess
import sys

if sys.platform == "win32":
    _bash = shutil.which("bash")
    if _bash and "system32" not in _bash.lower():
        _orig_init = subprocess.Popen.__init__

        def _init(self, args, *a, **kw):
            if isinstance(args, (list, tuple)) and args and args[0] == "bash":
                args = [_bash, *args[1:]]
            _orig_init(self, args, *a, **kw)

        subprocess.Popen.__init__ = _init
