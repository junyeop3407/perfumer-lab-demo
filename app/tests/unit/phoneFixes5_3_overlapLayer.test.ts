import { describe, expect, it } from 'vitest';

import type { BlendNote, Perfume } from '../../src/engine/types';
import { overlapLayerText, overlaps } from '../../src/recs/perfumeView';
import { fixtureCatalog } from './testCatalogs';

/**
 * 2026-11-15 담당자 폰 확인(5-3) 고칠 것 2: 상세 "겹친 노트"의 "다른 층 · 미들"이 어느 쪽 층인지 헷갈림
 * (Venezia Uomo의 시더우드: 내 조합 미들, 이 향수 베이스) → "다른 층 · 내 조합 미들 → 이 향수 베이스".
 * 같은 층은 그대로 "같은 층 · 미들". 노트 칩의 "내 조합 · 다른 층"은 그대로(이 함수와 상관없음).
 */
function perfume(top: string[], middle: string[], base: string[]): Perfume {
  return { ...fixtureCatalog().perfumes[0], key: 'P', top, middle, base };
}
const b = (noteKey: string, layer: BlendNote['layer']): BlendNote => ({ noteKey, layer, intensity: 1 });

// Venezia Uomo(실제 카탈로그 2026.11.05): 탑 tarragon·bergamot·lavender·lemon / 미들 carnation·geranium·jasmine·rose / 베이스 tonka bean·cedarwood·patchouli·oakmoss
const VENEZIA_UOMO = perfume(
  ['tarragon', 'bergamot', 'lavender', 'lemon'],
  ['carnation', 'geranium', 'jasmine', 'rose'],
  ['tonka bean', 'cedarwood', 'patchouli', 'oakmoss'],
);

describe('겹친 노트 층 표시', () => {
  it('Venezia Uomo 시더우드: 내 조합 미들 → 이 향수 베이스', () => {
    const [o] = overlaps(VENEZIA_UOMO, [b('cedarwood', 'middle')]);
    expect(overlapLayerText(VENEZIA_UOMO, o)).toBe('다른 층 · 내 조합 미들 → 이 향수 베이스');
  });

  it('같은 층은 그대로 "같은 층 · 층"', () => {
    const [o] = overlaps(VENEZIA_UOMO, [b('lemon', 'top')]);
    expect(overlapLayerText(VENEZIA_UOMO, o)).toBe('같은 층 · 탑');
  });

  it('이 향수의 여러 층에 있으면 층 순서대로 모두', () => {
    const p = perfume(['musk'], ['rose'], ['musk']);
    const [o] = overlaps(p, [b('musk', 'middle')]);
    expect(overlapLayerText(p, o)).toBe('다른 층 · 내 조합 미들 → 이 향수 탑·베이스');
  });
});
