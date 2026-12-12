/**
 * 만드는 중인 조합(초안)을 화면들이 함께 쓴다(계열 → 노트 → 요약 → 노트 수정으로 돌아와도 그대로, 승인 A10).
 * nextLevel: 다음에 고르는 노트가 시작할 강도 = 마지막에 누른 강도. 새 조합을 시작할 때만 중으로(2026-11-13 담당자).
 * 5-6a(2026-11-19): 기기에 자동 저장(perfumer-lab.v1.draft, 규칙은 draftKeeper.ts·draftStore.ts) → 앱을 다시 켜도 [이어 하기](승인 E1).
 * draft는 지금 카탈로그에서 고를 수 있는 노트만(화면·추천 계산용). 파일에만 있는 노트는 저장할 때 다시 붙인다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { useCatalog } from '../catalog/CatalogContext';
import type { IntensityLevel } from '../ui/testIds';
import { emptyDraft, type Draft } from './blendDraft';
import { DraftKeeper, type DraftNotice } from './draftKeeper';
import { visibleDraft, withHidden, type DraftStorage } from './draftStore';

type DraftCtx = {
  draft: Draft;
  setDraft: (d: Draft) => void;
  /** 저장한 조합 열기(5-6b): 지금 초안을 통째로 바꾼다(이전 초안의 숨은 노트를 붙이지 않음) */
  replaceDraft: (d: Draft) => void;
  nextLevel: IntensityLevel;
  setNextLevel: (l: IntensityLevel) => void;
  /** 저장된 초안을 읽음(성공·실패 모두) — 홈의 [이어 하기]는 이때부터 */
  ready: boolean;
  /** 불러오지 못함 / 저장할 수 없음 안내 (DraftNoticeBanner가 띄움) */
  notice: DraftNotice | null;
  dismissNotice: () => void;
};

const Ctx = createContext<DraftCtx>({
  draft: emptyDraft([]),
  setDraft: () => undefined,
  replaceDraft: () => undefined,
  nextLevel: 'medium',
  setNextLevel: () => undefined,
  ready: false,
  notice: null,
  dismissNotice: () => undefined,
});

export function DraftProvider({ children, storage = AsyncStorage }: { children: ReactNode; storage?: DraftStorage }) {
  const catalog = useCatalog();
  const [keeper] = useState(() => new DraftKeeper(storage));
  const [, setTick] = useState(0);

  useEffect(() => {
    const off = keeper.subscribe(() => setTick((t) => t + 1));
    keeper.start();
    // 앱이 뒤로 가거나(폰) 페이지를 떠날 때(웹) 모으던 저장을 바로 한다
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') void keeper.flushNow();
    });
    const onHide = () => void keeper.flushNow();
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') void keeper.flushNow();
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('pagehide', onHide);
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      off();
      sub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onHide);
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [keeper]);

  const cat = catalog.status === 'ready' ? catalog.catalog : null;
  const selectable = useMemo(() => (cat ? new Set(cat.notes.filter((n) => n.tier !== 'hidden').map((n) => n.key)) : undefined), [cat]);

  const stored = keeper.stored;
  const draft = useMemo(() => visibleDraft(stored.draft, selectable), [stored, selectable]);
  const setDraft = useCallback(
    (d: Draft) => keeper.set({ ...keeper.stored, draft: withHidden(d, keeper.stored.draft, selectable) }),
    [keeper, selectable],
  );
  const replaceDraft = useCallback((d: Draft) => keeper.set({ ...keeper.stored, draft: d }), [keeper]);
  const setNextLevel = useCallback((l: IntensityLevel) => {
    if (keeper.stored.nextLevel !== l) keeper.set({ ...keeper.stored, nextLevel: l });
  }, [keeper]);
  const dismissNotice = useCallback(() => keeper.dismissNotice(), [keeper]);

  const value = useMemo(
    () => ({ draft, setDraft, replaceDraft, nextLevel: stored.nextLevel, setNextLevel, ready: keeper.ready, notice: keeper.notice, dismissNotice }),
    [draft, setDraft, replaceDraft, stored.nextLevel, setNextLevel, keeper.ready, keeper.notice, dismissNotice],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDraft(): DraftCtx {
  return useContext(Ctx);
}
