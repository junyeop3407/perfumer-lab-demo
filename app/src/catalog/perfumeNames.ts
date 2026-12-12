/**
 * 향수 이름 끝에 붙은 "자기 브랜드 [연도] [농도]" 잘라 내기 (2026-11-13 담당자 결정).
 * 예: "Dovel Homme Sport Dovel 2008 Eau de Toilette" → "Dovel Homme Sport" (원래 이름은 nameRaw).
 * 규칙: 이름 끝이 그 향수 자신의 " 브랜드 연도 농도" / " 브랜드 연도" / " 브랜드 농도"와 **정확히** 같을 때만. 자르면 빈 이름이 되면 그대로.
 * 브랜드만 붙은 끝은 자르지 않는다 — "212 Carolina Verrata"·"1270 Fravin"처럼 진짜 이름이다(실제 32개).
 * 자르고 남은 이름이 연결어(de·by·of·du·la·l'·d' 등)로 끝나면 자르지 않는다(2026-11-15 담당자 Q2: "Le De Givrelle …" → "Le De"가 되던 것).
 * 파이프라인(pipeline/build_catalog.py clean_perfume_name)도 같은 규칙으로 다음 카탈로그부터 정리해 둔다 → 그때는 고칠 것이 없어 그대로 돌려준다.
 * (연결어 규칙·브랜드 되살리기는 아직 파이프라인에 없다 — 다음 카탈로그를 만들 때 고친다)
 *
 * 브랜드 되살리기(2026-11-15 담당자 Q2): 원본 데이터에서 브랜드가 빠져 "Perles de"처럼 연결어로 끝나는 이름은
 * 뒤에 브랜드를 붙인다 → "Perles de Velasque"(l'·d'로 끝나면 띄어 쓰지 않음). 실제 카탈로그 2026.11.05에서 37개.
 */
import type { Catalog, Perfume } from '../engine/types';

/** 이름 끝의 연결어. 대소문자 무시, 앞은 띄어쓰기 */
// 2026-11-15 담당자 Q3: with·for·and·the, 문장부호 , - & 로 끝나는 것도
const TRAILING_CONNECTOR = /(?:\s(?:de|by|of|du|la|le|des|di|della|del|da|with|for|and|the)|\s(?:l|d)['’]|[,&\-–—])$/i;

export function endsWithConnector(name: string): boolean {
  return TRAILING_CONNECTOR.test(name);
}

/** 브랜드가 빠져 연결어로 끝나는 이름에 브랜드를 붙인다. 아니면 그대로 */
export function restoreBrandInName(name: string, brand: string): string {
  if (!endsWithConnector(name) || brand.trim() === '') return name; // 브랜드가 비면 그대로(리뷰: "Eau de " 방지)
  if (/['’]$/.test(name)) return `${name}${brand}`;
  if (/[-–—]$/.test(name)) return `${name.replace(/\s*[-–—]$/, '')} ${brand}`; // "Book-" → "Book Commodity"(Q3)
  return `${name} ${brand}`;
}

export function cleanPerfumeName(name: string, brand: string, year: number | null, concentration: string | null): string {
  const ends: string[] = [];
  if (year && concentration) ends.push(` ${brand} ${year} ${concentration}`);
  if (year) ends.push(` ${brand} ${year}`);
  if (concentration) ends.push(` ${brand} ${concentration}`);
  for (const end of ends) {
    if (!name.endsWith(end)) continue;
    const rest = name.slice(0, -end.length).trimEnd();
    if (rest.trim() === '' || endsWithConnector(rest)) return name;
    return rest;
  }
  return name;
}

export function fixPerfumeNames(catalog: Catalog): Catalog {
  let changed = false;
  const perfumes = catalog.perfumes.map((p): Perfume => {
    const name = restoreBrandInName(cleanPerfumeName(p.name, p.brand, p.year, p.concentration), p.brand);
    if (name === p.name) return p;
    changed = true;
    return { ...p, name, nameRaw: p.nameRaw ?? p.name };
  });
  return changed ? { ...catalog, perfumes } : catalog;
}
