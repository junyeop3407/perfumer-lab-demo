import type { SaveCheck } from '../library/blendsKeeper';

/** 저장 창 모양(5-6b): 이름 입력 / 같은 조합 안내 / 100개 안내 / 불러오는 중. 이름 칸은 [저장] 버튼과 늘 함께 나온다 */
export type SaveSheetMode = 'name' | 'duplicate' | 'limit' | 'loading';

export function saveSheetMode(check: SaveCheck): SaveSheetMode {
  if (check === null) return 'name';
  return check.reason;
}

/** 보관함을 읽는 중이면 창을 열지 않는다(QA 재리뷰 낮음, 2026-11-19). 화면의 [조합 저장]도 읽기 전에는 꺼져 있다 */
export function shouldOpenSaveSheet(check: SaveCheck): boolean {
  return saveSheetMode(check) !== 'loading';
}
