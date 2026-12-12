#!/usr/bin/env bash
# 테스트 실행: 앱 폴더에서  bash tests/run.sh
# 커밋 전에 돌린다. 5분 안에 끝나야 한다.
# 폰 앱 확인(EAS 설치 파일)은 느려서 여기 넣지 않는다 (6단계에 따로).
# 화면 테스트(Playwright, 웹 빌드 한 번): 승인 목록(app/tests/acceptance) + 회귀(app/tests/regression).
#   승인 목록은 아직 화면이 없는 것만 app/tests/acceptance/pending.txt에 적어 실패를 허용한다(2026-11-12 담당자 지시).
#   목록 밖 승인 테스트 실패, 회귀 테스트 실패, 목록에 있는데 통과 → 모두 run.sh 실패.
cd "$(dirname "$0")/.." || exit 1
# 끝에 여섯 줄(파이프라인·Vitest·화면 승인·화면 회귀·개발 서버 웹 첫 진입·서버)과 시간 한 줄로 요약한다. 단계마다 실패하면 그 출력을 보이고 바로 실패로 끝난다.
# 같은 컴퓨터에서 run.sh가 겹치지 않게(2026-11-15 리뷰: 두 개가 겹쳐 서버 테스트가 가짜 실패) — 먼저 돈 쪽을 기다린다
source tests/run-lock.sh
source tests/run-results.sh # 단계마다 "1개 이상 통과" 숫자 확인(2026-12-12: 종료 코드 0인데 node가 안 뜬 경우)
run_lock_acquire || exit 1
LOG="$(mktemp)"
trap 'rm -f "$LOG"; run_lock_release' EXIT
fail() { cat "$LOG" >&2; echo "실패: $1" >&2; exit 1; }

# 1. 파이프라인 (Python 3.12 이상, f-string 문법 때문). 컴퓨터마다 명령이 달라서(Windows: py, Mac: python3.12) pytest가 있는 것을 찾는다
#    Mac 기본 python3(3.9)는 버전 검사에서 걸러진다. -I로 돌리므로 pip --user 설치는 보이지 않는다
PY=""
for cmd in py python3 python3.13 python3.12 python; do
  if command -v "$cmd" >/dev/null 2>&1 && "$cmd" -I -c "import sys, pytest; sys.exit(sys.version_info < (3, 12))" >/dev/null 2>&1; then PY="$cmd"; break; fi
done
if [ -z "$PY" ]; then
  echo "pytest가 설치된 Python 3.12 이상을 찾지 못했습니다: Windows py -m pip install -r pipeline/requirements.txt / Mac brew install python@3.12 → python3.12 -m pip install --break-system-packages -r pipeline/requirements.txt" >&2
  exit 1
fi
T0=$SECONDS # 단계마다 걸린 초를 요약 줄 끝에 적는다(2026-11-13 담당자: 어느 단계가 오래 걸리는지)
# 공개 사본 내보내기 도구 테스트(scripts/export/tests)는 비공개 저장소에만 있다 — 있으면 같이 돈다
PYTESTS="pipeline/tests"; [ -d scripts/export/tests ] && PYTESTS="$PYTESTS scripts/export/tests"
"$PY" -I -m pytest -q $PYTESTS >"$LOG" 2>&1 || fail "파이프라인"
LINE="$(grep -E '[0-9]+ (passed|failed)' "$LOG" | tail -1)"
need_result pytest "$LINE" 2>>"$LOG" || fail "파이프라인(결과 숫자)"
SUM_PIPE="파이프라인: $LINE [$((SECONDS - T0))초]"
export SCENT_PY="$PY" # Vitest의 카탈로그 준비 테스트(prepare-catalog.mjs)가 같은 Python으로 샘플을 만든다

# 2. 앱: 추천 엔진(골든·성질) 등 부품 단위 테스트 (Vitest)
cd app || exit 1
if [ ! -d node_modules ]; then
  echo "app/node_modules가 없습니다: cd app && npm install" >&2
  exit 1
fi
T0=$SECONDS
# 새로 받은 저장소(공개 사본 등)에는 샘플 카탈로그가 아직 없다 — 샘플을 읽는 테스트를 위해 만들어 둔다(같은 seed라 매번 같은 바이트, 커밋 안 함)
if [ ! -f assets/catalog/catalog.sample.json.gz ]; then
  mkdir -p assets/catalog
  "$PY" -I -X utf8 ../pipeline/sample_catalog.py --out assets/catalog/catalog.sample.json.gz >/dev/null || fail "샘플 카탈로그 만들기"
fi
# verbose: 건너뛴 테스트를 이름·이유(↓ … [이유])와 함께 로그에 남겨 아래에서 따로 찍는다(2026-11-20)
npx vitest run --reporter=verbose "$@" >"$LOG" 2>&1 || fail "Vitest"
SKIP_VITEST="$(grep -E '^\s+↓ ' "$LOG" | sed -E 's/^\s+↓ /Vitest 건너뜀: /; s/ [0-9]+ms / /' || true)"
LINE="$(grep -E '^\s+Tests ' "$LOG" | tail -1)"
need_result vitest "$LINE" 2>>"$LOG" || fail "Vitest(결과 숫자)"
SUM_VITEST="Vitest: $(printf '%s' "$LINE" | sed -E 's/^\s+Tests\s+//') [$((SECONDS - T0))초]"

# 2-2·3. 화면(Playwright)과 서버(JUnit)는 서로 상관없어 기본은 동시에 돌린다(2026-11-15 담당자: 전체 ≈ 둘 중 긴 쪽).
#   순서대로 돌리려면: RUN_SERIAL=1 bash tests/run.sh   (느린 컴퓨터, 하나가 실패할 때 원인을 따로 볼 때)
#   둘은 로그·결과 파일을 따로 쓰고, 실패하면 실패한 쪽 로그만 보인다. 테스트는 하나도 건너뛰지 않는다.
if ! command -v java >/dev/null 2>&1 || ! java -version 2>&1 | grep -qE 'version "(2[1-9]|[3-9][0-9])'; then
  echo "Java 21 이상이 필요합니다: winget install --id EclipseAdoptium.Temurin.21.JDK -e (Mac: brew install --cask temurin@21)" >&2
  exit 1
fi
ROOT="$(cd .. && pwd)"
LOG_SCREEN="$(mktemp)"; LOG_PW="$(mktemp)"; LOG_SERVER="$(mktemp)"; OUT_SCREEN="$(mktemp)"; OUT_SERVER="$(mktemp)"
trap 'rm -f "$LOG" "$LOG_SCREEN" "$LOG_PW" "$LOG_SERVER" "$OUT_SCREEN" "$OUT_SERVER"; run_lock_release' EXIT
# 중간에 끊으면(Ctrl-C·훅 시간 초과) 뒤에서 돌던 서버 테스트(Gradle)까지 멈춘다(2026-11-15 리뷰: 남아서 다음 실행과 부딪침)
kill_tree() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$c"; done; kill "$1" 2>/dev/null; }
trap '[ -n "$PID_SERVER" ] && kill_tree "$PID_SERVER"; echo "중간에 멈춤" >&2; exit 130' INT TERM

# 화면: 승인 + 회귀 (크롬). CI=1: 남아 있는 옛 웹 서버를 다시 쓰지 않고 새로 빌드한다
run_screen() (
  cd "$ROOT/app" || exit 1
  rm -f test-results/check.json # 빌드가 깨져 결과를 못 쓰면 옛 결과로 통과하지 않게
  local t0=$SECONDS
  CI=1 npx playwright test -c playwright.check.config.ts >"$LOG_PW" 2>&1 # 실패하면 끝 40줄을 보인다(웹 빌드 오류 등)
  node tests/check-playwright.mjs test-results/check.json >"$LOG_SCREEN" 2>&1 || exit 1
  need_result screen "$(tail -1 "$LOG_SCREEN")" 2>>"$LOG_SCREEN" || exit 1
  # 개발 서버(npx expo start) 웹 첫 진입: 내보낸 빌드와 CSS 넣는 순서가 달라 따로 본다(2026-11-17 담당자 웹 PC 확인에서 발견한 오류)
  local log_dev; log_dev="$(mktemp)"
  if ! CI=1 npx playwright test -c playwright.devweb.config.ts >"$log_dev" 2>&1; then cat "$log_dev" >>"$LOG_PW"; rm -f "$log_dev"; echo "실패: 개발 서버 웹 첫 진입(tests/devweb)" >>"$LOG_SCREEN"; exit 1; fi
  cat "$log_dev" >>"$LOG_PW"
  if ! need_result devweb "$(grep -E '[0-9]+ passed' "$log_dev" | tail -1)" 2>>"$LOG_SCREEN"; then rm -f "$log_dev"; exit 1; fi
  rm -f "$log_dev"
  # 1줄: "승인 n/m 통과(…) · 회귀 n/n 통과", 2줄: 걸린 초(웹 빌드 + 승인 + 회귀 + 개발 서버), 3줄: 개발 서버 결과
  { tail -1 "$LOG_SCREEN"; echo $((SECONDS - t0)); echo "개발 서버 웹 통과(tests/devweb: 첫 진입·개발용 보관함 도구)"; } >"$OUT_SCREEN"
)

# 서버: DB 마이그레이션·검사·권한 (JUnit + 내장 Postgres, Docker 필요 없음, Java 21)
# --rerun: 서버 코드가 안 바뀌어도 Gradle이 "UP-TO-DATE"로 건너뛰지 않고 매번 돈다(2026-11-12: -q라 건너뛴 게 안 보였음)
run_server() (
  cd "$ROOT/backend" || exit 1
  rm -rf build/test-results/test # 옛 결과로 세지 않게
  local t0=$SECONDS
  ./gradlew test --rerun --console=plain -q >"$LOG_SERVER" 2>&1 || exit 1
  node ../tests/junit-summary.mjs build/test-results/test >"$OUT_SERVER" 2>>"$LOG_SERVER" || exit 1
  need_result server "$(sed -n 1p "$OUT_SERVER")" 2>>"$LOG_SERVER" || exit 1
  echo $((SECONDS - t0)) >>"$OUT_SERVER"
)

T0=$SECONDS
if [ -n "$RUN_SERIAL" ]; then
  MODE="순서대로"
  run_screen; RC_SCREEN=$?
  run_server; RC_SERVER=$?
else
  MODE="동시에"
  run_server & PID_SERVER=$!
  run_screen; RC_SCREEN=$?
  wait "$PID_SERVER"; RC_SERVER=$?
fi
T_BOTH=$((SECONDS - T0))
cd "$ROOT" || exit 1
if [ "$RC_SCREEN" -ne 0 ]; then echo "--- Playwright 출력 끝 40줄" >&2; tail -40 "$LOG_PW" >&2; echo "---" >&2; cat "$LOG_SCREEN" >&2; echo "실패: 화면 테스트" >&2; fi
if [ "$RC_SERVER" -ne 0 ]; then cat "$LOG_SERVER" >&2; echo "실패: 서버(JUnit)" >&2; fi
[ "$RC_SCREEN" -eq 0 ] && [ "$RC_SERVER" -eq 0 ] || exit 1

SUM_SCREEN="$(sed -n 1p "$OUT_SCREEN")"
echo "$SUM_PIPE"
echo "$SUM_VITEST"
echo "화면 ${SUM_SCREEN%% · *}"
echo "화면 ${SUM_SCREEN##* · } [화면 전체 $(sed -n 2p "$OUT_SCREEN")초]"
echo "화면 $(sed -n 3p "$OUT_SCREEN")"
echo "$(sed -n 1p "$OUT_SERVER") [$(sed -n 2p "$OUT_SERVER")초]"
echo "(화면·서버 ${MODE} ${T_BOTH}초, 전체 ${SECONDS}초)"
# 건너뛴 화면 테스트는 이름과 이유를 따로(2026-11-19: 데모 모드의 로그인판 D1·D2). 없으면 아무것도 찍지 않음
grep '^  건너뜀: ' "$LOG_SCREEN" | sed 's/^  /화면 /' || true
# 건너뛴 Vitest(실제 카탈로그 파일이 없는 컴퓨터의 3개 등)도 이름·이유를 따로. 없으면 아무것도 찍지 않음
[ -n "$SKIP_VITEST" ] && printf '%s\n' "$SKIP_VITEST" || true
