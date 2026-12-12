import { describe, expect, it } from 'vitest';

import { EngineParams as P } from '../../src/engine/params';
import { RecommendationEngine } from '../../src/engine/RecommendationEngine';
import type { BlendNote, Catalog } from '../../src/engine/types';

/**
 * 계산 버전 10 (5-4a, 2026-11-16 담당자 결정). Python pipeline/tests/test_engine_prefs_5_4a.py와 같은 경우·같은 답.
 * - 선호 계열은 같은 등급 안에서만 순위를 올린다. - 내 조합에 넣은 불호 노트는 향수 빼기에 쓰지 않는다. - 둘 다 없으면 9와 같다.
 */
type P = { key: string; top: string[]; ratingCount?: number; noteWeights?: Record<string, number>; accordShares?: Record<string, number> };

function cat(...ps: P[]): Catalog {
  // 어코드 a = 계열 f1, b = 계열 f2
  const note = (key: string) => ({ key, nameEn: key, nameKo: key, family: 'f1', df: 2, tier: 'browse' as const, profile: [0.5, 0.5], pairings: [], description: '' });
  return {
    version: 'test', engineVersion: 8, source: { name: 'test', note: '' },
    families: [{ code: 'f1', nameKo: 'f1', wheelOrder: 1 }, { code: 'f2', nameKo: 'f2', wheelOrder: 2 }],
    accords: [{ key: 'a', nameKo: 'a', family: 'f1' }, { key: 'b', nameKo: 'b', family: 'f2' }],
    notes: ['x', 'y', 'z'].map(note),
    perfumes: ps.map((p) => ({
      key: p.key, brand: p.key, name: p.key, year: null, concentration: null, rating: null, ratingCount: p.ratingCount ?? 100,
      accords: ['a', 'b'], top: p.top, middle: [], base: [], group: p.key,
      ...(p.noteWeights ? { noteWeights: p.noteWeights } : {}), ...(p.accordShares ? { accordShares: p.accordShares } : {}),
    })),
  } as unknown as Catalog;
}

const X: BlendNote[] = [{ noteKey: 'x', layer: 'top', intensity: 1 }];
const NONE = new Set<string>();
const F1 = new Set(['f1']);
const keys = (rs: { perfumeKey: string }[]) => rs.map((r) => r.perfumeKey);

describe('계산 버전 10: 선호 계열은 같은 등급 안에서만', () => {
  it('계산 버전 10, 카탈로그 버전 8 그대로', () => {
    expect(P.CALC_VERSION).toBe(10);
    expect(P.ENGINE_VERSION).toBe(8);
  });

  it('참고(선호 100%)가 비슷(선호 0%)보다 위로 오지 않는다', () => {
    const e = new RecommendationEngine(cat(
      { key: 'sim', top: ['x', 'y'], noteWeights: { x: 0.3, y: 0.7 }, accordShares: { a: 0, b: 100 } },
      { key: 'ref', top: ['x', 'y'], noteWeights: { x: 0.1, y: 0.9 }, accordShares: { a: 100, b: 0 } },
    ));
    const rs = e.recommend(X, NONE, F1, 10);
    expect(rs.map((r) => r.grade)).toEqual(['SIMILAR', 'REFERENCE']);
    expect(keys(rs)).toEqual(['sim', 'ref']);
    expect(rs[1].score).toBeGreaterThan(rs[0].score); // 순위 점수는 ref가 높지만 등급이 먼저
  });

  it('같은 등급 안에서는 선호가 순위를 올린다', () => {
    const e = new RecommendationEngine(cat(
      { key: 'sim', top: ['x', 'y'], noteWeights: { x: 0.5, y: 0.5 }, accordShares: { a: 0, b: 100 } },
      { key: 'ref', top: ['x', 'y'], noteWeights: { x: 0.4, y: 0.6 }, accordShares: { a: 100, b: 0 } },
    ));
    expect(keys(e.recommend(X, NONE, NONE, 10))).toEqual(['sim', 'ref']);
    const on = e.recommend(X, NONE, F1, 10);
    expect(on.map((r) => r.grade)).toEqual(['SIMILAR', 'SIMILAR']);
    expect(keys(on)).toEqual(['ref', 'sim']);
  });

  it('같은 등급·같은 점수면 평가 수 많은 순, 그다음 key 순', () => {
    const same = { top: ['x'], noteWeights: { x: 1 }, accordShares: { a: 50, b: 50 } };
    const e = new RecommendationEngine(cat({ key: 'c', ...same }, { key: 'b', ratingCount: 500, ...same }, { key: 'a', ...same }));
    expect(keys(e.recommend(X, NONE, F1, 10))).toEqual(['b', 'a', 'c']);
  });

  it('선호·불호가 없으면 9와 같다(순위 점수 = 유사도)', () => {
    const e = new RecommendationEngine(cat(
      { key: 'sim', top: ['x', 'y'], noteWeights: { x: 0.3, y: 0.7 } },
      { key: 'ref', top: ['x', 'y'], noteWeights: { x: 0.1, y: 0.9 } },
    ));
    const rs = e.recommend(X, NONE, NONE, 10);
    expect(rs.every((r) => r.score === r.similarity)).toBe(true);
    expect(keys(rs)).toEqual(['sim', 'ref']);
  });
});

describe('계산 버전 10: 불호 노트', () => {
  it('불호로 빠진 만큼 다음 순위로 채운다', () => {
    const e = new RecommendationEngine(cat(...[0, 1, 2, 3, 4, 5].map((i) => ({ key: `p${i}`, top: i < 3 ? ['x', 'y'] : ['x'] }))));
    const rs = e.recommend(X, new Set(['y']), NONE, 3);
    expect(rs).toHaveLength(3);
    expect(new Set(keys(rs))).toEqual(new Set(['p3', 'p4', 'p5']));
  });

  it('전부 불호면 0개', () => {
    const e = new RecommendationEngine(cat({ key: 'p', top: ['x', 'y'] }, { key: 'q', top: ['y'] }));
    expect(e.recommend(X, new Set(['y']), NONE, 10)).toEqual([]);
  });

  it('내 조합에 넣은 불호 노트로는 향수를 빼지 않는다', () => {
    const e = new RecommendationEngine(cat({ key: 'p', top: ['x', 'y'] }, { key: 'q', top: ['x', 'z'] }));
    // x는 내 조합에도 불호에도 있음 → 빼기에 안 씀. z는 조합에 없는 불호 → q는 빠짐
    expect(keys(e.recommend(X, new Set(['x', 'z']), NONE, 10))).toEqual(['p']);
  });
});
