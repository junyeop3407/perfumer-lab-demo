/**
 * 보관함 "찜"을 기기에서 읽고 저장한다(5-6c). 읽기·저장·백업·안내 규칙은 listKeeper.ts(조합과 같음), 형식은 favoritesStore.ts.
 * 누를 때마다 켜기/끄기. 300개가 차 있으면 켜지 않고 'limit'(아무것도 지우지 않음) — 끄기는 언제나 된다.
 */
import type { DraftStorage } from '../blend/draftStore';
import { FAVORITE_LIMIT, FAVORITES_BACKUP_KEY, FAVORITES_KEY, parseFavorites, serializeFavorites, type Favorite } from './favoritesStore';
import { ListKeeper } from './listKeeper';

export type ToggleResult = 'added' | 'removed' | 'limit' | 'loading';

export class FavoritesKeeper extends ListKeeper<Favorite> {
  constructor(storage: DraftStorage, now: () => Date = () => new Date()) {
    super(storage, now, { key: FAVORITES_KEY, backupKey: FAVORITES_BACKUP_KEY, label: '찜 목록', limit: FAVORITE_LIMIT, parse: parseFavorites, serialize: serializeFavorites });
  }

  has(perfumeKey: string): boolean {
    return this.items.some((f) => f.perfumeKey === perfumeKey);
  }

  toggle(perfumeKey: string): ToggleResult {
    if (this.loading) return 'loading';
    if (this.has(perfumeKey)) {
      this.change(this.items.filter((f) => f.perfumeKey !== perfumeKey));
      return 'removed';
    }
    if (this.items.length >= FAVORITE_LIMIT) return 'limit';
    this.change([...this.items, { perfumeKey, addedAt: this.now().toISOString() }]);
    return 'added';
  }

  remove(perfumeKey: string): void {
    if (this.loading || !this.has(perfumeKey)) return;
    this.change(this.items.filter((f) => f.perfumeKey !== perfumeKey));
  }
}
