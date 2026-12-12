# run.sh 결과 확인 (2026-12-12 담당자 지시): 단계마다 결과 줄에 "1개 이상 통과" 숫자가 있어야 통과.
# Windows B Git Bash에서 node가 "Bad address"로 뜨지 못했는데 종료 코드가 0이라 run.sh가 통과로 끝났다 →
# 종료 코드만 믿지 않고 숫자를 읽는다. 못 읽거나 0개면 stderr에 "실패: …"를 쓰고 1을 돌려준다.
# 사용: source tests/run-results.sh; need_result <pytest|vitest|screen|devweb|server> "<결과 줄>"
need_result() {
  local kind="$1" text="$2" re
  case "$kind" in
    pytest) re='(^|[^0-9])[1-9][0-9]* passed' ;;
    vitest) re='Tests +[1-9][0-9]* passed' ;;
    screen) re='승인 [1-9][0-9]*/[1-9][0-9]* 통과.*회귀 [1-9][0-9]*/[1-9][0-9]* 통과' ;;
    devweb) re='(^|[^0-9])[1-9][0-9]* passed' ;;
    server) re='^서버: [1-9][0-9]*/[1-9][0-9]* 통과' ;;
    *) echo "실패: 모르는 결과 종류 $kind" >&2; return 1 ;;
  esac
  if printf '%s\n' "$text" | LC_ALL=C grep -Eq -- "$re"; then return 0; fi # 바이트 단위(한글 로캘 차이 없음)
  echo "실패: $kind 결과 숫자를 못 읽었거나 0개가 돌았습니다(node·npx·java를 못 띄웠을 수 있음). 받은 줄: ${text:-(비어 있음)}" >&2
  return 1
}
