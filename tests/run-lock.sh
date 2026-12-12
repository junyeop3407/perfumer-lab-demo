# run.sh 잠금 (2026-11-15 QA·Gemini 리뷰): 같은 컴퓨터에서 run.sh가 겹치면 서버 테스트가 build/test-results를 두고
# 부딪쳐 가짜 실패가 난다. 먼저 돈 쪽이 끝날 때까지 기다린다. 주인(PID)이 죽은 잠금은 넘겨받는다.
#   RUN_LOCK_DIR  잠금 폴더 (기본: 앱 폴더/.run-lock, .gitignore)
#   RUN_LOCK_WAIT 기다리는 최대 초 (기본 240: 훅 한도 5분 안)
#   RUN_LOCK_STALE 이보다 오래된 잠금은 주인이 살아 있어도 넘겨받는 초 (기본 600 = 10분, run.sh는 2~4분. PID를 다른 프로세스가 다시 쓴 경우)
# PID가 빈 잠금(PID를 적기 전에 죽음)도 넘겨받는다. 단 만든 지 5초 안 된 것은 주인이 적는 중일 수 있어 기다린다. (2026-11-15 담당자 Q4)
# 사용: source tests/run-lock.sh; run_lock_acquire || exit 1   (끝날 때 run_lock_release, EXIT trap에 넣는다)

# 잠금 폴더가 만들어진(PID를 적은) 뒤 지난 초. Mac(stat -f) / Linux·Git Bash(stat -c)
run_lock_age() {
  local m
  m="$(stat -c %Y "$1" 2>/dev/null)" || m="$(stat -f %m "$1" 2>/dev/null)" || return 1 # GNU 먼저(GNU의 -f는 다른 뜻)
  case "$m" in ''|*[!0-9]*) return 1 ;; esac
  echo $(( $(date +%s) - m ))
}

run_lock_release() {
  [ -n "$RUN_LOCK_HELD" ] && rm -rf "$RUN_LOCK_DIR"
  RUN_LOCK_HELD=""
}

run_lock_acquire() {
  RUN_LOCK_DIR="${RUN_LOCK_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/.run-lock}"
  # 기다린 시간은 sleep 1 횟수로 센다($SECONDS는 초가 바뀌는 순간 바로 1이 돼 1초를 다 못 기다릴 수 있음, 2026-11-16 Windows에서 0.1초 만에 실패)
  local wait="${RUN_LOCK_WAIT:-240}" waited=0 said=""
  while ! mkdir "$RUN_LOCK_DIR" 2>/dev/null; do
    local owner
    owner="$(cat "$RUN_LOCK_DIR/pid" 2>/dev/null)"
    local age
    age="$(run_lock_age "$RUN_LOCK_DIR")" || age=0
    if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; then
      rm -rf "$RUN_LOCK_DIR" # 주인이 죽은 잠금
      continue
    fi
    if [ -z "$owner" ] && [ "${age:-0}" -ge 5 ]; then
      echo "PID가 빈 잠금을 넘겨받습니다(${age}초 전): $RUN_LOCK_DIR" >&2
      rm -rf "$RUN_LOCK_DIR"
      continue
    fi
    if [ "${age:-0}" -ge "${RUN_LOCK_STALE:-600}" ]; then
      echo "${age}초 넘게 오래된 잠금을 넘겨받습니다(PID ${owner:-?}): $RUN_LOCK_DIR" >&2
      rm -rf "$RUN_LOCK_DIR"
      continue
    fi
    if [ "$waited" -ge "$wait" ]; then
      echo "다른 run.sh가 ${wait}초 넘게 돌고 있습니다(PID ${owner:-?}). 끝난 뒤 다시 실행하세요. 잠금: $RUN_LOCK_DIR" >&2
      return 1
    fi
    [ -z "$said" ] && echo "다른 run.sh가 돌고 있어 끝나기를 기다립니다(PID ${owner:-?})..." >&2 && said=1
    sleep 1
    waited=$((waited + 1))
  done
  echo $$ >"$RUN_LOCK_DIR/pid"
  RUN_LOCK_HELD=1
  trap 'run_lock_release' EXIT
}
