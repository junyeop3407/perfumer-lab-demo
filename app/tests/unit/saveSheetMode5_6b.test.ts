import { describe, expect, it } from 'vitest';

import type { SavedBlend } from '../../src/library/blendsStore';
import { saveSheetMode, shouldOpenSaveSheet } from '../../src/ui/saveSheetMode';

/**
 * 5-6b QA 재리뷰 낮음(2026-11-19): 보관함을 읽는 중({reason:'loading'})에 저장 창이 열리면 이름 칸만 있고 [저장] 버튼이 없는 창이 됐다.
 * → 읽는 중에는 창을 열지 않고, 열리더라도 "불러오는 중" 안내만(저장 버튼 없는 이름 칸을 그리지 않음). 회귀 테스트 — 승인 목록 아님.
 */
const item: SavedBlend = { id: 'x', name: '봄', families: [], notes: [], createdAt: 't', updatedAt: 't' };

describe('저장 창 모양', () => {
  it('검사 결과마다 창 모양이 하나로 정해진다', () => {
    expect(saveSheetMode(null)).toBe('name');
    expect(saveSheetMode({ reason: 'limit' })).toBe('limit');
    expect(saveSheetMode({ reason: 'duplicate', item, levelsDiffer: false })).toBe('duplicate');
    expect(saveSheetMode({ reason: 'loading' })).toBe('loading');
  });

  it('읽는 중이면 창을 열지 않는다', () => {
    expect(shouldOpenSaveSheet({ reason: 'loading' })).toBe(false);
    expect(shouldOpenSaveSheet(null)).toBe(true);
    expect(shouldOpenSaveSheet({ reason: 'limit' })).toBe(true);
    expect(shouldOpenSaveSheet({ reason: 'duplicate', item, levelsDiffer: true })).toBe(true);
  });
});
