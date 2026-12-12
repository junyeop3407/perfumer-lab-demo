import { describe, expect, it } from 'vitest';

import type { Catalog, Perfume } from '../../src/engine/types';
import { cleanPerfumeName, fixPerfumeNames, restoreBrandInName } from '../../src/catalog/perfumeNames';
import { fixtureCatalog } from './testCatalogs';

/**
 * 2026-11-15 담당자 Q3: with/for/and/the 같은 연결어나 , - & 같은 문장부호로 끝나는 이름도 브랜드가 빠진 것 → 브랜드를 붙인다.
 * 실제 카탈로그 2026.11.05에서 5개 전부(평가 수 순). "-"로 끝나면 "-"를 지우고 붙인다("Book- Commodity" 대신 "Book Commodity").
 */
const BRAND_DROPPED_Q3: [string, string, string][] = [
  ['Love,', 'Clarée', 'Love, Clarée'],
  ['Parfum Couture - Denis Durand for', 'M. Mirandel', 'Parfum Couture - Denis Durand for M. Mirandel'],
  ['Gold-', 'Commodity', 'Gold Commodity'],
  ['Book-', 'Commodity', 'Book Commodity'],
  ['Dance with', 'Givrelle', 'Dance with Givrelle'],
];

function perfume(name: string, brand: string, year: number | null = null, concentration: string | null = null): Perfume {
  return { ...fixtureCatalog().perfumes[0], key: 'Q3', name, brand, year, concentration, nameRaw: undefined };
}

describe('담당자 Q3: 다르게 잘린 이름 되살리기', () => {
  it('5개 전부 들어 있다', () => {
    expect(BRAND_DROPPED_Q3).toHaveLength(5);
  });

  it.each(BRAND_DROPPED_Q3)('%s (%s)', (name, brand, want) => {
    expect(restoreBrandInName(name, brand)).toBe(want);
    const fixed = fixPerfumeNames({ ...fixtureCatalog(), perfumes: [perfume(name, brand)] } as Catalog);
    expect(fixed.perfumes[0]).toMatchObject({ name: want, nameRaw: name });
  });

  it('and·the·&로 끝나도 붙인다, 대소문자 무시', () => {
    expect(restoreBrandInName('Salt and', 'Brand')).toBe('Salt and Brand');
    expect(restoreBrandInName('Into THE', 'Brand')).toBe('Into THE Brand');
    expect(restoreBrandInName('Rose &', 'Brand')).toBe('Rose & Brand');
  });

  it('단어 안에 들어 있는 것은 아님(Forth, Within, Theory, Band)', () => {
    for (const n of ['Go Forth', 'Within', 'Theory', 'Band', 'Twenty-One', 'A-Men']) expect(restoreBrandInName(n, 'Brand')).toBe(n);
  });
});

describe('담당자 Q3: 이름 정리는 잘라 낸 뒤 이 연결어·문장부호로 끝나면 자르지 않는다', () => {
  it.each([
    ['Dance with Givrelle 2010 Eau de Toilette', 'Givrelle', 2010, 'Eau de Toilette'],
    ['Made for Dovel Eau de Parfum', 'Dovel', null, 'Eau de Parfum'],
    ['Love, Clarée 2010 Eau de Parfum', 'Clarée', 2010, 'Eau de Parfum'],
    ['Rock - Brand 2001', 'Brand', 2001, null],
    ['Salt and Brand 2001', 'Brand', 2001, null],
    ['Into the Brand 2001', 'Brand', 2001, null],
  ] as [string, string, number | null, string | null][])('%s → 그대로', (name, brand, year, conc) => {
    expect(cleanPerfumeName(name, brand, year, conc)).toBe(name);
  });
});
