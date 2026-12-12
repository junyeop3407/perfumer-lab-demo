import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { brandKo, brandLabel } from '../../src/catalog/brandNames';
import type { Catalog } from '../../src/engine/types';
import { searchPerfumes } from '../../src/recs/perfumeView';
import { fixtureCatalog } from './testCatalogs';

/** 한글 브랜드 표(2026-11-13 담당자: 공개 사본은 가상 브랜드 8개, pipeline/manual/brands_ko.csv) */
const CSV = path.resolve(__dirname, '../../../pipeline/manual/brands_ko.csv');
const rows = readFileSync(CSV, 'utf-8').trim().split(/\r?\n/).slice(1).map((l) => l.split(','));

describe('브랜드 한글 표', () => {
  it('앱 표(src/catalog/brandsKo.json)가 CSV와 같다 — CSV를 고치면 node scripts/build-brands-ko.mjs로 다시 만든다', () => {
    const json = JSON.parse(readFileSync(path.resolve(__dirname, '../../src/catalog/brandsKo.json'), 'utf-8')) as Record<string, { ko: string; aliases: string[] }>;
    expect(Object.keys(json).length).toBe(rows.length);
    for (const [brand, ko, aliases] of rows) {
      expect(json[brand], brand).toEqual({ ko, aliases: aliases ? aliases.split(';') : [] });
    }
  });

  it('CSV는 200줄, 칸 5개, 확신도는 높음/낮음, 한글 이름은 앱 글꼴(2,350자) 안', () => {
    expect(rows).toHaveLength(8);
    const charset = new Set([...readFileSync(path.resolve(__dirname, '../../assets/fonts/charset.txt'), 'utf-8')]);
    for (const r of rows) {
      expect(r, r[0]).toHaveLength(5);
      expect(['높음', '낮음'], r[0]).toContain(r[3]);
      for (const ch of r[1] + r[2]) if (!/\s/.test(ch)) expect(charset.has(ch), `${r[0]}의 "${ch}"`).toBe(true);
    }
  });

  it('표에 있으면 "영어 (한글)", 없으면 영어만', () => {
    expect(brandLabel('Acqua di Lorenta')).toBe('Acqua di Lorenta (아쿠아 디 로렌타)');
    expect(brandKo('Marvelle')).toBe('마르벨');
    expect(brandLabel('Aurelle')).toBe('Aurelle');
    expect(brandKo('Aurelle')).toBeNull();
  });
});

describe('한글로 향수 찾기', () => {
  const base = fixtureCatalog();
  const cat = {
    ...base,
    perfumes: base.perfumes.map((p) => (p.key === 'T001' ? { ...p, brand: 'Acqua di Lorenta' } : p.key === 'T002' ? { ...p, brand: 'Marvelle' } : p)),
  } as Catalog;

  it('한글 브랜드 이름, 띄어쓰기 없이도, 다른 이름(별칭)으로도', () => {
    expect(searchPerfumes(cat, '아쿠아 디 로렌타').map((p) => p.key)).toContain('T001');
    expect(searchPerfumes(cat, '아쿠아디로렌타').map((p) => p.key)).toContain('T001');
    expect(searchPerfumes(cat, '로렌타').map((p) => p.key)).toContain('T001');
    expect(searchPerfumes(cat, '마르벨').map((p) => p.key)).toEqual(['T002']);
    expect(searchPerfumes(fixtureCatalog(), '마르벨')).toEqual([]); // 표에 없는 브랜드는 한글로 안 찾아진다
  });
});

describe('담당자 검수(2026-11-13): 표기 6개 고침, 원래 표기는 검색어로 남김', () => {
  const FIXED: [string, string, string[]][] = [
    ['Dalvera', '달베라', ['댈베라']],
    ['Fiorenza Tallis', '피오렌자 탈리스', ['피오렌자 탈리즈']],
    ["L'Atelier Brumeux", '라틀리에 브루머', ['라틀리에 브루마', '아틀리에']],
    ['Contes de Brume', '콩뜨 드 브룸', ['콘테 드 브룸']],
    ['Brax!', '브락스', ['락', '브랙스']],
    ['Séverine Holt Marlow', '세브린 홀트 말로', ['세브린 홀트 마를로']],
  ];
  it.each(FIXED)('%s → %s, 옛 표기로도 찾아진다', (brand, ko, olds) => {
    expect(brandKo(brand)).toBe(ko);
    const base = fixtureCatalog();
    const cat = { ...base, perfumes: base.perfumes.map((p) => (p.key === 'T001' ? { ...p, brand } : p)) } as Catalog;
    for (const q of [ko, ...olds]) {
      expect(searchPerfumes(cat, q).map((p) => p.key), q).toContain('T001');
      expect(searchPerfumes(cat, q.replace(/\s+/g, '')).map((p) => p.key), `${q} 띄어쓰기 없이`).toContain('T001');
    }
  });
});
