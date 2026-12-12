import { describe, expect, it } from 'vitest';

import { EngineParams as P } from '../../src/engine/params';
import { RecommendationEngine } from '../../src/engine/RecommendationEngine';
import type { BlendNote, Catalog } from '../../src/engine/types';
import { searchPerfumes } from '../../src/recs/perfumeView';
import { fixtureCatalog } from './testCatalogs';

/** 5-3 담당자 지시 반영분 QA 리뷰(2026-11-15) 회귀 테스트 */

describe('QA 낮음-2: 한글 브랜드 + 영어 이름, 정리 전 이름으로도 찾기', () => {
  const base = fixtureCatalog();
  const cat = {
    ...base,
    perfumes: base.perfumes.map((p) =>
      p.key === 'T001'
        ? { ...p, brand: 'Marvelle', name: 'Bleu de Marvelle', nameRaw: 'Bleu de Marvelle Marvelle 2010' }
        : p.key === 'T002'
          ? { ...p, brand: 'Acqua di Lorenta', name: 'Colonia' }
          : p,
    ),
  } as Catalog;
  const keys = (q: string) => searchPerfumes(cat, q).map((p) => p.key);

  it('"마르벨 블루"가 아니라 "마르벨 bleu"처럼 한글 브랜드 뒤에 영어 이름', () => {
    expect(keys('마르벨 bleu')).toContain('T001');
    expect(keys('마르벨bleu')).toContain('T001');
    expect(keys('아쿠아디로렌타 colonia')).toContain('T002');
  });

  it('별칭 + 영어 이름', () => {
    expect(keys('로렌타 colonia')).toContain('T002');
  });

  it('정리 전 이름(nameRaw)으로도', () => {
    expect(keys('Bleu de Marvelle Marvelle 2010')).toContain('T001');
  });
});

/** 손으로 셀 수 있는 작은 카탈로그(engineCalcV9.test.ts와 같은 모양): a~d 무거움(df 1), e·f 가벼움(df 4) */
function mini(): Catalog {
  const note = (key: string, df: number) => ({
    key, nameEn: key, nameKo: key, family: key, df, tier: 'browse' as const, profile: [1, 0], pairings: [], description: '',
  });
  const perfume = (key: string, top: string[], middle: string[], base: string[]) => ({
    key, brand: `B${key}`, name: key, year: null, concentration: null, rating: null, ratingCount: 1,
    accords: ['citrus'], top, middle, base, group: key,
  });
  const fams = ['a', 'b', 'c', 'd', 'e', 'f'];
  return {
    version: 'test', engineVersion: 8, source: { name: 'test', note: '' },
    families: fams.map((f, i) => ({ code: f, nameKo: f, wheelOrder: i + 1 })),
    accords: [{ key: 'citrus', nameKo: '시트러스', family: 'a' }],
    notes: [note('a', 1), note('b', 1), note('c', 1), note('d', 1), note('e', 4), note('f', 4)],
    perfumes: [
      perfume('ALL', ['a', 'b', 'c'], ['d', 'e'], ['f']), // 고른 6개를 같은 층에 모두 가짐
      perfume('LIGHT', [], [], ['e', 'f']), // 가벼운 2개만(다른 층)
      perfume('FOUR', ['a', 'b', 'c'], ['d'], []),
    ],
  } as unknown as Catalog;
}
const n = (noteKey: string, layer: BlendNote['layer']): BlendNote => ({ noteKey, layer, intensity: 1 });
const SIX: BlendNote[] = [n('a', 'top'), n('b', 'top'), n('c', 'top'), n('d', 'middle'), n('e', 'middle'), n('f', 'base')];
const match = (blend: BlendNote[], key: string) =>
  new RecommendationEngine(mini()).recommend(blend, new Set(), new Set(), 10).find((r) => r.perfumeKey === key)!.noteMatch;

describe('QA 낮음-4: 계산 버전 9 경계', () => {
  it('일치 무게 합이 만점 기준(무거운 4개 몫)을 넘어도 노트 일치는 1을 넘지 않는다', () => {
    // 6개 모두 같은 층 일치 → 합 = 6개 몫 > 4개 몫. min(1, …)이 없으면 1보다 커진다
    expect(match(SIX, 'ALL')).toBeCloseTo(1, 12);
  });

  it('노트 5개(4개 초과)면 무거운 4개 몫이 만점 기준', () => {
    const five = SIX.slice(0, 5); // a b c d e
    expect(match(five, 'FOUR')).toBeCloseTo(1, 12); // 예전 계산이면 e 몫만큼 1보다 작다
  });

  it('가벼운 노트만 맞으면 만점 기준(무거운 4개)으로 나눈 값', () => {
    const m = mini();
    const N = m.perfumes.length;
    const w = (df: number) => Math.log(1 + N / df);
    const full = 4 * w(1);
    const nm = 0.5 * w(4) + 1 * w(4); // e는 다른 층(0.5), f는 같은 층(1)
    const held = 1; // e·f 둘 다 가짐 → 이 향수 노트 몫 전부
    const want = (nm / full) * (P.STRENGTH_BASE + (1 - P.STRENGTH_BASE) * Math.sqrt(held));
    expect(match(SIX, 'LIGHT')).toBeCloseTo(want, 12);
  });
});
