import { describe, expect, it } from 'vitest';

import { byRecent, type SavedBlend } from '../../src/library/blendsStore';

/** 보관함 목록 순서(담당자 결정 2026-11-20): 최근 수정(updatedAt)이 위. 같은 시각이면 나중에 저장된(목록 뒤쪽) 것이 위 */
const b = (id: string, updatedAt: string): SavedBlend => ({ id, name: id, families: [], notes: [], createdAt: updatedAt, updatedAt });

describe('byRecent', () => {
  it('updatedAt이 늦은 것부터', () => {
    const list = [b('a', '2026-11-02T00:00:00.000Z'), b('b', '2026-11-05T00:00:00.000Z'), b('c', '2026-11-03T00:00:00.000Z')];
    expect(byRecent(list).map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('같은 시각이면 목록 뒤쪽(나중에 넣은 것)이 위 — 개발용 100개처럼 한 번에 넣은 경우', () => {
    const t = '2026-11-20T00:00:00.000Z';
    expect(byRecent([b('1', t), b('2', t), b('3', t)]).map((x) => x.id)).toEqual(['3', '2', '1']);
  });
  it('시각을 못 읽으면 맨 아래(순서는 목록 뒤쪽이 위)', () => {
    expect(byRecent([b('x', '??'), b('a', '2026-11-02T00:00:00.000Z'), b('y', '')]).map((x) => x.id)).toEqual(['a', 'y', 'x']);
  });
  it('원래 목록은 바꾸지 않는다', () => {
    const list = [b('a', '2026-11-02T00:00:00.000Z'), b('b', '2026-11-05T00:00:00.000Z')];
    byRecent(list);
    expect(list.map((x) => x.id)).toEqual(['a', 'b']);
  });
});
