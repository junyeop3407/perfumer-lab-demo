import { describe, expect, it } from 'vitest';

import type { Catalog, Perfume } from '../../src/engine/types';
import { cleanPerfumeName, fixPerfumeNames, restoreBrandInName } from '../../src/catalog/perfumeNames';
import { fixtureCatalog } from './testCatalogs';

/**
 * 2026-11-15 담당자 Q2: 원본 데이터에서 브랜드가 빠져 연결어로 끝나는 이름(실제 카탈로그 2026.11.05, 평가 수 순 37개 전부)
 * → 이름 뒤에 브랜드를 붙여 되살린다. 원래 이름은 nameRaw.
 * [원래 이름, 브랜드, 연도, 농도, 고친 이름]
 */
const BRAND_DROPPED: [string, string, number | null, string | null, string][] = [
  ['Perles de', 'Velasque', 2006, null, 'Perles de Velasque'],
  ['Le Lion de', 'Marvelle', 2020, null, 'Le Lion de Marvelle'],
  ['Carbone Carbone de', 'Bramont', 2010, null, 'Carbone Carbone de Bramont'],
  ["L'Eau de", 'Clarée', 2012, null, "L'Eau de Clarée"],
  ['Roses de', 'Clarée', 2013, null, 'Roses de Clarée'],
  ['Eau de', 'Gervalle', 1974, null, 'Eau de Gervalle'],
  ['Cuir de', 'Lavôme', 2007, null, 'Cuir de Lavôme'],
  ['Noir de', 'Résonelle', 2009, null, 'Noir de Résonelle'],
  ['Eau de', 'Lacrette', 2013, null, 'Eau de Lacrette'],
  ['Summer by', 'Kenvo', 2005, null, 'Summer by Kenvo'],
  ['Eau de', 'Lancaster', null, null, 'Eau de Lancaster'],
  ['Peace, Love &', 'Jolie Coutelle', 2010, null, 'Peace, Love & Jolie Coutelle'],
  ['Tokyo by', 'Kenvo', 2007, null, 'Tokyo by Kenvo'],
  ['Eau de', 'Gavvi', 1993, null, 'Eau de Gavvi'],
  ['Agua de', 'Lorve', 2000, null, 'Agua de Lorve'],
  ['Eau de', 'Courrèges', 2012, null, 'Eau de Courrèges'],
  ['Acqua della Regina Acqua di', 'Santa Lucia Vetrella', null, null, 'Acqua della Regina Acqua di Santa Lucia Vetrella'],
  ['Eau de', 'Givrelle', 2018, null, 'Eau de Givrelle'],
  ['Sol La', 'Résonelle', 2008, null, 'Sol La Résonelle'],
  ['Muse de', 'Rovas', 2011, null, 'Muse de Rovas'],
  ['Secret de', 'Rovas', 2014, null, 'Secret de Rovas'],
  ['Jacomo de', 'Jacomo', 2011, null, 'Jacomo de Jacomo'],
  ['Kashâya de', 'Kenvo', 1994, null, 'Kashâya de Kenvo'],
  ['☮ by', 'Kenvo', 2008, null, '☮ by Kenvo'],
  ['Blanc de', 'Courrèges', 2012, null, 'Blanc de Courrèges'],
  ['Eau de', 'Velasque', 2003, null, 'Eau de Velasque'],
  ['Eau de', 'Rovas', 2015, null, 'Eau de Rovas'],
  ['Soleil de', 'Rovas', 2008, null, 'Soleil de Rovas'],
  ['Le De', 'Givrelle', 2007, null, 'Le De Givrelle'],
  ['Eau de', 'Carrel', 1980, null, 'Eau de Carrel'],
  ['Oh! de', 'Morvino', 1996, null, 'Oh! de Morvino'],
  ['K de', 'Krizia', 2012, null, 'K de Krizia'],
  ['Rose de', 'Courrèges', 2012, null, 'Rose de Courrèges'],
  ['Scent of', 'Liu•Jo', 2015, null, 'Scent of Liu•Jo'],
  ['Eau de', 'Molvard', 2011, null, 'Eau de Molvard'],
  ['Gocce di', 'Napoleon', 1979, null, 'Gocce di Napoleon'],
  ['Cuir de', 'Orientica', null, null, 'Cuir de Orientica'],
];

function perfume(key: string, name: string, brand: string, year: number | null, concentration: string | null): Perfume {
  return { ...fixtureCatalog().perfumes[0], key, name, brand, year, concentration, nameRaw: undefined };
}

describe('담당자 Q2: 브랜드가 빠져 잘린 이름 되살리기', () => {
  it('37개 전부 들어 있다', () => {
    expect(BRAND_DROPPED).toHaveLength(37);
  });

  it.each(BRAND_DROPPED)('%s (%s)', (name, brand, year, conc, want) => {
    expect(restoreBrandInName(name, brand)).toBe(want);
    // 앱이 카탈로그를 열 때: 고친 이름 + nameRaw에 원래 이름
    const fixed = fixPerfumeNames({ ...fixtureCatalog(), perfumes: [perfume('Q2', name, brand, year, conc)] } as Catalog);
    expect(fixed.perfumes[0]).toMatchObject({ name: want, nameRaw: name });
  });

  it("l'·d'로 끝나면 띄어 쓰지 않고 붙인다", () => {
    expect(restoreBrandInName("Eau d'", 'Isvey')).toBe("Eau d'Isvey");
    expect(restoreBrandInName('Rose l’', 'Ambre')).toBe('Rose l’Ambre');
  });

  it('연결어로 끝나지 않는 이름은 그대로(Mode·Shelby처럼 단어 끝이 연결어 글자와 같아도)', () => {
    for (const n of ['Avelion', 'Santal 87', 'Eau de Toilette Fraîche', 'Bleu de Marvelle', 'Mode', 'Shelby']) {
      expect(restoreBrandInName(n, 'Brand')).toBe(n);
    }
  });

  it('37개 표 밖의 이름도 연결어로 끝나면 브랜드를 붙인다(Wood of → Wood of Brand)', () => {
    expect(restoreBrandInName('Wood of', 'Brand')).toBe('Wood of Brand');
  });
});

describe('담당자 Q2: 이름 정리(브랜드 연도 농도 잘라 내기)가 연결어로 끝나는 이름을 만들지 않는다', () => {
  // 실제 카탈로그 2,902개 중 이 규칙으로 바뀌는 것은 이 둘뿐(2026-11-15 확인)
  it.each([
    ['Le De Givrelle 1957 Eau de Toilette', 'Givrelle', 1957, 'Eau de Toilette'],
    ['Couture La La Jolie Coutelle 2012 Eau de Parfum', 'Jolie Coutelle', 2012, 'Eau de Parfum'],
  ] as [string, string, number, string][])('%s → 자르지 않음', (name, brand, year, conc) => {
    expect(cleanPerfumeName(name, brand, year, conc)).toBe(name);
  });

  it('잘라 낸 게 브랜드뿐이면 자르지 않는다(기존 규칙 유지)', () => {
    expect(cleanPerfumeName("Terre d'Hervès Hervès", 'Hervès', 2006, 'Eau de Toilette')).toBe("Terre d'Hervès Hervès");
  });

  it('보통 이름은 지금처럼 자른다', () => {
    expect(cleanPerfumeName('Dovel Homme Sport Dovel 2008 Eau de Toilette', 'Dovel', 2008, 'Eau de Toilette')).toBe('Dovel Homme Sport');
  });
});
