import { describe, expect, it } from 'vitest';

import type { Catalog, Perfume } from '../../src/engine/types';
import { fixPerfumeNames, restoreBrandInName } from '../../src/catalog/perfumeNames';
import { fixtureCatalog } from './testCatalogs';

/** 2026-11-15 QA 리뷰(c790cff..HEAD) 회귀: Q2 브랜드 되살리기 */
function perfume(key: string, name: string, brand: string): Perfume {
  return { ...fixtureCatalog().perfumes[0], key, name, brand, year: null, concentration: null, nameRaw: undefined };
}

describe('Q2 리뷰 회귀', () => {
  it('브랜드가 비었거나 공백뿐이면 이름을 바꾸지 않는다("Eau de " 방지)', () => {
    expect(restoreBrandInName('Eau de', '')).toBe('Eau de');
    expect(restoreBrandInName('Eau de', '   ')).toBe('Eau de');
  });

  it('두 번 돌려도 같다(멱등): 이미 브랜드를 붙인 이름은 다시 붙이지 않는다', () => {
    const cat = { ...fixtureCatalog(), perfumes: [perfume('Q1', 'Perles de', 'Velasque'), perfume('Q2', "Eau d'", 'Isvey')] } as Catalog;
    const once = fixPerfumeNames(cat);
    const twice = fixPerfumeNames(once);
    expect(twice.perfumes.map((p) => [p.name, p.nameRaw])).toEqual([
      ['Perles de Velasque', 'Perles de'],
      ["Eau d'Isvey", "Eau d'"],
    ]);
  });

  it('대문자 연결어도 같게(EAU DE)', () => {
    expect(restoreBrandInName('EAU DE', 'Brand')).toBe('EAU DE Brand');
  });
});
