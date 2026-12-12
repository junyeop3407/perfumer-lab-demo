/**
 * 보관함(5-6b 조합, 5-6c 찜)을 앱 전체에 준다. 읽기·저장 규칙은 listKeeper.ts(blendsKeeper·favoritesKeeper), 형식은 blendsStore·favoritesStore.
 * 로그인 없이 기기에만 저장(Plan B ④⑤). 서버 동기화는 공개 후.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { DraftStorage } from '../blend/draftStore';
import { useCatalog } from '../catalog/CatalogContext';
import { BlendsKeeper } from './blendsKeeper';
import type { SavedBlend } from './blendsStore';
import { FavoritesKeeper } from './favoritesKeeper';
import type { Favorite } from './favoritesStore';
import type { LibraryNotice } from './listKeeper';

type LibraryCtx = {
  keeper: BlendsKeeper | null;
  items: SavedBlend[];
  ready: boolean;
  notice: LibraryNotice | null;
  /** 지금 카탈로그에서 고를 수 있는 노트(흐린 항목 판단용, 카탈로그 준비 전이면 undefined) */
  selectable: ReadonlySet<string> | undefined;
  /** 찜(5-6c) */
  fav: FavoritesKeeper | null;
  favorites: Favorite[];
  favReady: boolean;
  favNotice: LibraryNotice | null;
  /** 지금 카탈로그의 향수 key(사라진 찜 판단용, 카탈로그 준비 전이면 undefined) */
  perfumeKeys: ReadonlySet<string> | undefined;
};

const Ctx = createContext<LibraryCtx>({
  keeper: null, items: [], ready: false, notice: null, selectable: undefined,
  fav: null, favorites: [], favReady: false, favNotice: null, perfumeKeys: undefined,
});

/** 두 keeper가 바뀔 때마다 다시 그린다 */
function useKeeper<K extends { subscribe: (fn: () => void) => () => void; start: () => void }>(make: () => K): K {
  const [keeper] = useState(make);
  const [, setTick] = useState(0);
  useEffect(() => {
    const off = keeper.subscribe(() => setTick((t) => t + 1));
    keeper.start();
    return () => {
      off();
    };
  }, [keeper]);
  return keeper;
}

export function LibraryProvider({ children, storage = AsyncStorage }: { children: ReactNode; storage?: DraftStorage }) {
  const catalog = useCatalog();
  const keeper = useKeeper(() => new BlendsKeeper(storage));
  const fav = useKeeper(() => new FavoritesKeeper(storage));
  const cat = catalog.status === 'ready' ? catalog.catalog : null;
  const selectable = useMemo(() => (cat ? new Set(cat.notes.filter((n) => n.tier !== 'hidden').map((n) => n.key)) : undefined), [cat]);
  const perfumeKeys = useMemo(() => (cat ? new Set(cat.perfumes.map((p) => p.key)) : undefined), [cat]);
  const items = keeper.items;
  const favorites = fav.items;
  const value = useMemo(
    () => ({
      keeper, items, ready: keeper.ready, notice: keeper.notice, selectable,
      fav, favorites, favReady: fav.ready, favNotice: fav.notice, perfumeKeys,
    }),
    [keeper, items, keeper.ready, keeper.notice, selectable, fav, favorites, fav.ready, fav.notice, perfumeKeys],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLibrary(): LibraryCtx & { keeper: BlendsKeeper; fav: FavoritesKeeper } {
  const v = useContext(Ctx);
  if (!v.keeper || !v.fav) throw new Error('LibraryProvider 밖에서 useLibrary를 불렀습니다');
  return v as LibraryCtx & { keeper: BlendsKeeper; fav: FavoritesKeeper };
}
