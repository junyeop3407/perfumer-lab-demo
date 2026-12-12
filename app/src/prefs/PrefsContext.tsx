/**
 * 앱 전체의 취향(불호 노트·선호 계열, 로그인 없이 기기 저장 — 승인 C1~C3). 형식은 prefsStore.ts, 읽기·저장 규칙은 prefsKeeper.ts.
 * 앱은 취향을 읽는 동안에도 그린다. 기다리는 것은 추천뿐이다(ready, 5-4a 리뷰 중간 3).
 * prefs는 지금 카탈로그에 있는 것만(화면·추천 계산용), stored는 파일 그대로(개수 제한 확인용).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useCatalog } from '../catalog/CatalogContext';
import { PrefsKeeper, type PrefsNotice } from './prefsKeeper';
import { EMPTY_PREFS, type Prefs, type PrefsStorage } from './prefsStore';

type PrefsCtx = {
  prefs: Prefs;
  stored: Prefs;
  ready: boolean;
  update: (f: (p: Prefs) => Prefs) => void;
  /** 늦게 읽혀 바꾼 것을 버림 / 저장할 수 없음 안내 (PrefsNoticeBanner가 띄움) */
  notice: PrefsNotice | null;
  dismissNotice: () => void;
};
const Ctx = createContext<PrefsCtx>({
  prefs: EMPTY_PREFS,
  stored: EMPTY_PREFS,
  ready: false,
  update: () => undefined,
  notice: null,
  dismissNotice: () => undefined,
});

export function PrefsProvider({ children, storage = AsyncStorage }: { children: ReactNode; storage?: PrefsStorage }) {
  const catalog = useCatalog();
  const [keeper] = useState(() => new PrefsKeeper(storage));
  const [, setTick] = useState(0);

  useEffect(() => {
    const off = keeper.subscribe(() => setTick((t) => t + 1));
    keeper.start();
    return () => {
      off();
    };
  }, [keeper]);

  const cat = catalog.status === 'ready' ? catalog.catalog : null;
  const noteKeys = useMemo(() => (cat ? new Set(cat.notes.map((n) => n.key)) : undefined), [cat]);
  const familyCodes = useMemo(() => (cat ? new Set(cat.families.map((f) => f.code)) : undefined), [cat]);

  const stored = keeper.stored;
  const ready = keeper.ready;
  // stored가 바뀔 때만 새 값(추천 다시 계산을 줄임)
  const prefs = useMemo(() => keeper.view(noteKeys, familyCodes), [keeper, stored, noteKeys, familyCodes]);
  const update = useCallback((f: (p: Prefs) => Prefs) => keeper.update(f), [keeper]);
  const notice = keeper.notice;
  const dismissNotice = useCallback(() => keeper.dismissNotice(), [keeper]);

  const value = useMemo(() => ({ prefs, stored, ready, update, notice, dismissNotice }), [prefs, stored, ready, update, notice, dismissNotice]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs(): PrefsCtx {
  return useContext(Ctx);
}
