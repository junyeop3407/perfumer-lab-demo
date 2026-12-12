/**
 * 보관함 "찜"의 기기 저장 형식과 규칙 (5-6c, 2026-11-20 담당자 OK, docs/plan_5_6_draft.md).
 * - 키 perfumer-lab.v1.favorites(+ .backup 한 개). `{"v":1,"items":[{"perfumeKey","addedAt"}]}`.
 * - 300개까지(서버 FavoritesController 찜 300과 같게). 넘으면 저장하지 않고 안내만, 아무것도 지우지 않음.
 * - 향수 key만 저장(이름 없음). 지금 카탈로그에 없는 향수는 파일에 그대로 두고 목록에서 흐리게 + [찜 풀기], 개수에는 셈.
 *   샘플 카탈로그 key는 "sample-"로 시작해 실제 카탈로그 key와 겹치지 않는다 → 카탈로그를 바꿔도 서로 섞이지 않고, 돌아오면 다시 보임.
 */
export const FAVORITES_KEY = 'perfumer-lab.v1.favorites';
export const FAVORITES_BACKUP_KEY = `${FAVORITES_KEY}.backup`;
export const FAVORITE_LIMIT = 300;
const MAX_KEY = 200;

export type Favorite = { perfumeKey: string; addedAt: string };
export type FavoritesParse = { status: 'empty' | 'ok' | 'corrupt' | 'unknownVersion'; items: Favorite[] };

const isKey = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= MAX_KEY;

export function parseFavorites(raw: string | null): FavoritesParse {
  if (raw === null || raw.trim() === '') return { status: 'empty', items: [] };
  const corrupt: FavoritesParse = { status: 'corrupt', items: [] };
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return corrupt;
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return corrupt;
  const f = o as Record<string, unknown>;
  if (f.v !== 1) return typeof f.v === 'number' ? { status: 'unknownVersion', items: [] } : corrupt;
  if (!Array.isArray(f.items)) return corrupt;
  const items: Favorite[] = [];
  const seen = new Set<string>();
  for (const x of f.items) {
    if (typeof x !== 'object' || x === null) return corrupt;
    const it = x as Record<string, unknown>;
    if (!isKey(it.perfumeKey) || typeof it.addedAt !== 'string') return corrupt;
    if (seen.has(it.perfumeKey)) continue; // 같은 향수는 한 번만(처음 것)
    seen.add(it.perfumeKey);
    items.push({ perfumeKey: it.perfumeKey, addedAt: it.addedAt });
  }
  return { status: 'ok', items };
}

export function serializeFavorites(items: Favorite[]): string {
  return JSON.stringify({ v: 1, items });
}

/** 보관함 [찜] 순서: 최근 찜한 것이 위. 같은 시각이면 목록 뒤쪽이 위, 시각을 못 읽으면 맨 아래. 파일 순서는 그대로 */
export function favoritesByRecent(items: readonly Favorite[]): Favorite[] {
  const t = (s: string) => {
    const v = Date.parse(s);
    return Number.isNaN(v) ? -Infinity : v;
  };
  return items
    .map((f, i) => ({ f, i, t: t(f.addedAt) }))
    .sort((x, y) => (x.t === y.t ? y.i - x.i : y.t > x.t ? 1 : -1))
    .map((x) => x.f);
}

/** 지금 카탈로그에 없는 향수인지(카탈로그를 아직 모르면 false — 흐리게 하지 않음) */
export function missingFavorite(f: Favorite, perfumeKeys: ReadonlySet<string> | undefined): boolean {
  return perfumeKeys ? !perfumeKeys.has(f.perfumeKey) : false;
}

/**
 * 다른 카탈로그(샘플 ↔ 실제)에서 찜한 향수인지(qa 중간, 2026-11-20). 샘플 key는 "sample-"로 시작.
 * 이런 찜은 흐리게 보이되 [찜 풀기]를 두지 않는다 — 샘플로 잠깐 연 사람이 실제 찜을 지우지 않게(되돌아가면 다시 보임).
 */
export function fromOtherCatalog(f: Favorite, isSample: boolean): boolean {
  return f.perfumeKey.startsWith('sample-') !== isSample;
}
