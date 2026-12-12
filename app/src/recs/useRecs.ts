/**
 * 지금 만드는 조합(초안)의 추천 10개. 요약 미리보기·추천 목록·향수 상세가 같은 결과를 본다.
 * 추천은 기기 안에서 계산한다(서버 없이 바로, spec D1). 불호 노트·선호 계열은 마이의 취향(5-4a).
 * 저장된 취향을 아직 읽는 중이면 추천만 기다린다(prefsLoading, 계산은 perfumeView.recsState).
 */
import { useMemo } from 'react';

import { toEngineBlend } from '../blend/blendDraft';
import { useDraft } from '../blend/DraftContext';
import { useCatalog } from '../catalog/CatalogContext';
import type { BlendNote, Recommendation } from '../engine/types';
import { usePrefs } from '../prefs/PrefsContext';
import { recsState } from './perfumeView';

export type RecsState = {
  blend: BlendNote[];
  recs: Recommendation[];
  /** 선호 계열을 골라 순위에 쓰는 중 */
  preferredOn: boolean;
  /** 0개인 이유가 불호 노트(불호를 빼면 추천이 있음) */
  emptyBecauseDisliked: boolean;
  /** 저장된 취향을 아직 읽는 중(추천만 기다림, 5-4a 리뷰 중간 3) */
  prefsLoading: boolean;
};

export function useRecs(): RecsState {
  const catalog = useCatalog();
  const { draft } = useDraft();
  const { prefs, ready } = usePrefs();
  const engine = catalog.status === 'ready' ? catalog.engine : null;
  return useMemo(() => recsState(engine, toEngineBlend(draft), prefs, ready), [engine, draft, prefs, ready]);
}
