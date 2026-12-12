/**
 * 개발 모드 전용: 보관함 100개 성능 확인용 가짜 조합(2026-11-20 담당자 OK). 이름은 "Demo 조합 001"~ 가상 이름.
 * 화면(src/ui/DevLibraryTools.tsx)은 `__DEV__`일 때만 그려서 내보낸 빌드(데모·배포)에는 번들째 빠진다
 * (tests/regression/library-100-dev.spec.ts가 번들 글자까지 확인).
 * - 이미 있는 조합은 지우지 않고 100개(BLEND_LIMIT)까지만 채운다. 같은 조합·같은 이름은 피한다.
 * - 노트는 지금 카탈로그에서 고를 수 있는 것만(흐린 항목 없이 실제 목록처럼), 탑·미들·베이스 한 개씩 서로 다른 노트.
 */
import { BLEND_LIMIT, findSame, newBlendId, type SavedBlend } from './blendsStore';
import { FAVORITE_LIMIT, type Favorite } from './favoritesStore';

export const DEMO_NAME_PREFIX = 'Demo 조합 ';

export function makeDemoBlends(existing: readonly SavedBlend[], noteKeys: readonly string[], now: Date): SavedBlend[] {
  const keys = [...new Set(noteKeys)];
  const out: SavedBlend[] = [];
  const room = BLEND_LIMIT - existing.length;
  if (room <= 0 || keys.length < 3) return out;
  const names = new Set(existing.map((b) => b.name));
  const t = now.toISOString();
  let n = 1;
  const nextName = () => {
    let name: string;
    do {
      name = `${DEMO_NAME_PREFIX}${String(n).padStart(3, '0')}`;
      n += 1;
    } while (names.has(name));
    names.add(name);
    return name;
  };
  for (let a = 0; a < keys.length && out.length < room; a += 1) {
    for (let b = 0; b < keys.length && out.length < room; b += 1) {
      for (let c = 0; c < keys.length && out.length < room; c += 1) {
        if (a === b || b === c || a === c) continue;
        const notes = [
          { noteKey: keys[a], layer: 'top', level: 'medium' },
          { noteKey: keys[b], layer: 'middle', level: 'medium' },
          { noteKey: keys[c], layer: 'base', level: 'medium' },
        ] as SavedBlend['notes'];
        if (findSame(existing, notes) || findSame(out, notes)) continue;
        out.push({ id: newBlendId(), name: nextName(), families: [], notes, createdAt: t, updatedAt: t });
      }
    }
  }
  return out;
}

/**
 * 개발 모드 전용: 찜 300개 확인용(5-6c, 2026-11-20 담당자 OK). 지금 카탈로그 향수 key를 앞에서부터, 이미 찜한 것은 빼고
 * 300개(FAVORITE_LIMIT)까지만. 카탈로그 향수가 모자라면 있는 만큼만(가짜 데이터 38개 → 38개).
 */
export function makeDemoFavorites(existing: readonly Favorite[], perfumeKeys: readonly string[], now: Date): Favorite[] {
  const room = FAVORITE_LIMIT - existing.length;
  if (room <= 0) return [];
  const have = new Set(existing.map((f) => f.perfumeKey));
  const t = now.toISOString();
  return [...new Set(perfumeKeys)].filter((k) => !have.has(k)).slice(0, room).map((perfumeKey) => ({ perfumeKey, addedAt: t }));
}
