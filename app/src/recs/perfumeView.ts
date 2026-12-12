/**
 * 추천 목록 · 향수 상세 · 향수 찾기 화면이 쓰는 계산 (5-3). 화면을 모른다.
 * - 화면 점수는 선호를 뺀 유사도(similarity)를 반올림한 %다(2026-11-02 담당자 결정).
 * - "겹친 노트"는 실제 같은 노트만, 같은 층 / 다른 층으로 나눈다(2026-11-12 담당자 결정). 같은 계열 일치는 보여 주지 않는다.
 */
import { LAYER_KO, normalizeQuery } from '../blend/blendDraft';
import { brandSearchNames } from '../catalog/brandNames';
import type { RecommendationEngine } from '../engine/RecommendationEngine';
import { LAYERS, type AccordRatio, type BlendNote, type Catalog, type Grade, type Layer, type Perfume, type Recommendation } from '../engine/types';
import { S } from '../strings.ko';

export const REC_COUNT = 10;

/** 상세의 어코드 막대는 상위 6개 + [어코드 모두 보기] (요약과 같은 개수, 2026-11-12 담당자 결정) */
export const ACCORDS_SHOWN_DETAIL = 6;

const EMPTY: ReadonlySet<string> = new Set();

/** 추천 10개 + 화면이 쓰는 표시 (5-4a): 선호를 쓰는 중인지, 0개인 이유가 불호 노트인지 */
export function recsWithPrefs(
  engine: RecommendationEngine,
  blend: readonly BlendNote[],
  prefs: { disliked: readonly string[]; preferred: readonly string[] },
): { recs: Recommendation[]; preferredOn: boolean; emptyBecauseDisliked: boolean } {
  const disliked = new Set(prefs.disliked);
  const preferred = new Set(prefs.preferred);
  const recs = recommendFor(engine, blend, disliked, preferred);
  // 불호를 빼면 추천이 있을 때만 "불호 노트 때문에" 문구 (노트 자체로 0개인 경우와 구분)
  const emptyBecauseDisliked = recs.length === 0 && blend.length > 0 && disliked.size > 0 && recommendFor(engine, blend, EMPTY, preferred).length > 0;
  return { recs, preferredOn: preferred.size > 0, emptyBecauseDisliked };
}

/**
 * 추천 화면 상태(useRecs가 씀). ready가 아니면(저장된 취향을 아직 읽는 중) 추천을 계산하지 않고 기다린다
 * — 취향 없이 추천이 잠깐 나오지 않게, 앱의 다른 화면은 그대로(5-4a 리뷰 중간 3).
 */
export function recsState(
  engine: RecommendationEngine | null,
  blend: BlendNote[],
  prefs: { disliked: readonly string[]; preferred: readonly string[] },
  ready: boolean,
): { blend: BlendNote[]; recs: Recommendation[]; preferredOn: boolean; emptyBecauseDisliked: boolean; prefsLoading: boolean } {
  const preferredOn = prefs.preferred.length > 0;
  const none = { blend, recs: [], preferredOn, emptyBecauseDisliked: false, prefsLoading: !ready };
  if (!engine || blend.length === 0 || !ready) return none;
  try {
    return { blend, ...recsWithPrefs(engine, blend, prefs), prefsLoading: false };
  } catch (e) {
    console.warn(`[recs] 추천을 계산하지 못함: ${(e as Error).message}`);
    return none;
  }
}

/** 추천 10개 */
export function recommendFor(
  engine: RecommendationEngine,
  blend: readonly BlendNote[],
  disliked: ReadonlySet<string> = EMPTY,
  preferred: ReadonlySet<string> = EMPTY,
): Recommendation[] {
  if (blend.length === 0) return [];
  return engine.recommend(blend, disliked, preferred, REC_COUNT);
}

/**
 * 화면 점수(정수 %): 내림한 뒤 등급 범위 안으로 맞춘다(2026-11-15 담당자 폰 확인).
 * 참고 64% 이하 · 비슷 65~75% · 매우 비슷 76% 이상 — ⓘ "비슷 약 65% 이상 / 매우 비슷 약 76% 이상"과 어긋나지 않게.
 * 등급 기준값(76.3% / 64.7%)은 그대로. 맞추는 경우는 경계 바로 위·아래(64.7~64.99 → 65, 76.0~76.29의 비슷 → 75)뿐.
 * 내림 전에 1e-9를 더한다: 0.29 * 100 = 28.999…처럼 부동소수 오차로 1이 깎이지 않게.
 */
const SCORE_RANGE: Record<Grade, [number, number]> = { REFERENCE: [0, 64], SIMILAR: [65, 75], VERY_SIMILAR: [76, 100] };
export const scorePercent = (r: Recommendation) => {
  const [lo, hi] = SCORE_RANGE[r.grade];
  return Math.min(hi, Math.max(lo, Math.floor(r.similarity * 100 + 1e-9)));
};

/** 실제 같은 노트만: 같은 층 / 다른 층 */
export type Overlap = { noteKey: string; blendLayer: Layer; kind: 'same_layer' | 'other_layer' };

export function overlaps(perfume: Perfume, blend: readonly BlendNote[]): Overlap[] {
  const out: Overlap[] = [];
  for (const b of blend) {
    if (perfume[b.layer].includes(b.noteKey)) out.push({ noteKey: b.noteKey, blendLayer: b.layer, kind: 'same_layer' });
    else if (LAYERS.some((l) => perfume[l].includes(b.noteKey)))
      out.push({ noteKey: b.noteKey, blendLayer: b.layer, kind: 'other_layer' });
  }
  return out;
}

/**
 * 상세 "겹친 노트" 한 줄의 층 표시. 같은 층: "같은 층 · 미들".
 * 다른 층: "다른 층 · 내 조합 미들 → 이 향수 베이스"(양쪽 다, 이 향수의 여러 층이면 탑·베이스처럼) — 2026-11-15 담당자 폰 확인
 */
export function overlapLayerText(perfume: Perfume, o: Overlap): string {
  if (o.kind === 'same_layer') return `${S.sameLayer} · ${LAYER_KO[o.blendLayer]}`;
  const theirs = LAYERS.filter((l) => perfume[l].includes(o.noteKey)).map((l) => LAYER_KO[l]);
  return `${S.otherLayer} · ${S.myBlendLayer}${LAYER_KO[o.blendLayer]}${S.thisPerfumeLayer}${theirs.join('·')}`;
}

/**
 * 피라미드 칩(향수의 층 l)에 붙일 표시. "겹친 노트" 목록과 같은 말을 하게(5-3 QA):
 * 내 조합과 같은 층이면 "내 조합", 다른 층에만 겹치면 그 칩에 "다른 층", 같은 층에도 있으면 다른 층 칩에는 표시 없음
 */
/** 겹친 노트가 없는 상세의 문구(2026-11-15 담당자 Q1): "참고"면 일부 겹쳐요, 그 밖·추천 목록 밖(등급 없음)은 예전 문구 */
export function noOverlapText(grade: Grade | undefined): string {
  return grade === 'REFERENCE' ? S.matchedEmptyReference : S.matchedEmpty;
}

export function chipMark(o: Overlap | undefined, l: Layer): 'mine' | 'otherLayer' | null {
  if (!o) return null;
  if (o.blendLayer === l) return 'mine';
  return o.kind === 'other_layer' ? 'otherLayer' : null;
}

/** 이 향수에만 있는 노트 (층 순서대로, 겹치는 노트는 뺀다) */
export function onlyInPerfume(perfume: Perfume, blend: readonly BlendNote[]): { noteKey: string; layer: Layer }[] {
  const mine = new Set(blend.map((b) => b.noteKey));
  const seen = new Set<string>();
  const out: { noteKey: string; layer: Layer }[] = [];
  for (const l of LAYERS)
    for (const k of perfume[l]) {
      if (mine.has(k) || seen.has(k)) continue;
      seen.add(k);
      out.push({ noteKey: k, layer: l });
    }
  return out;
}

/** 향수 어코드 비중(%, 큰 순, 1% 이상). 엔진과 같은 값: accordShares, 없으면 순위 비중 */
export function perfumeAccords(engine: RecommendationEngine, catalog: Catalog, perfume: Perfume): AccordRatio[] {
  const keys = catalog.accords.map((a) => a.key);
  const v = perfume.accordShares ? keys.map((k) => perfume.accordShares![k] ?? 0) : engine.perfumeVector(perfume.accords);
  return keys
    .map((accord, i) => ({ accord, percent: Math.round(v[i]) }))
    .filter((r) => r.percent >= 1)
    .sort((a, b) => b.percent - a.percent || keys.indexOf(a.accord) - keys.indexOf(b.accord));
}

/** 카드 구분 ①: "+ 우디"로 보일 기준 — 이 향수 %가 내 조합보다 이만큼(%p) 이상 많을 때만 (2026-11-13 담당자 4번) */
export const EXTRA_ACCORD_MIN = 10;

/**
 * 이 향수에 내 조합보다 가장 많이 더 있는 어코드(향수 % − 내 조합 %가 가장 큰 것). EXTRA_ACCORD_MIN 미만이면 null.
 * exclude: 카드에 이미 보이는 공통 어코드 — 그 중에서는 고르지 않는다(2026-11-15 담당자 폰 확인: "… 파우더리 + 파우더리")
 */
export function extraAccord(mine: readonly AccordRatio[], theirs: readonly AccordRatio[], exclude: readonly string[] = []): string | null {
  const m = new Map(mine.map((r) => [r.accord, r.percent]));
  let best: string | null = null;
  let gap = EXTRA_ACCORD_MIN - 1e-9;
  for (const r of theirs) {
    if (exclude.includes(r.accord)) continue;
    const d = r.percent - (m.get(r.accord) ?? 0);
    if (d > gap) {
      gap = d;
      best = r.accord;
    }
  }
  return best;
}

/** 비교 막대 한 줄: 내 조합 % / 이 향수 % */
export type CompareRow = { accord: string; mine: number; theirs: number };

/** 둘 중 하나라도 1% 이상인 어코드. 둘 중 큰 값 순 → 합 순 */
export function compareRows(mine: readonly AccordRatio[], theirs: readonly AccordRatio[]): CompareRow[] {
  const m = new Map(mine.map((r) => [r.accord, r.percent]));
  const t = new Map(theirs.map((r) => [r.accord, r.percent]));
  const order = [...mine, ...theirs].map((r) => r.accord);
  const keys = [...new Set(order)];
  return keys
    .map((accord) => ({ accord, mine: m.get(accord) ?? 0, theirs: t.get(accord) ?? 0 }))
    .sort(
      (a, b) =>
        Math.max(b.mine, b.theirs) - Math.max(a.mine, a.theirs) ||
        b.mine + b.theirs - (a.mine + a.theirs) ||
        order.indexOf(a.accord) - order.indexOf(b.accord),
    );
}

const SEARCH_LIMIT = 50;

type Indexed = { p: Perfume; names: string[] };
const searchIndexCache = new WeakMap<Catalog, Indexed[]>();

/** 검색용으로 정리한 이름(이름·브랜드·브랜드+이름). 카탈로그마다 한 번만 만든다(5-3 Gemini 리뷰: 글자마다 다시 정리하면 느림) */
export function perfumeSearchIndex(catalog: Catalog): Indexed[] {
  let idx = searchIndexCache.get(catalog);
  if (!idx) {
    // 한글 브랜드 이름·별칭으로도 찾는다(2026-11-13 담당자, brandNames.ts). "마르벨 bleu"처럼 한글 브랜드 + 영어 이름,
    // 정리 전 이름(nameRaw)으로도(2026-11-15 QA 낮음-2)
    idx = catalog.perfumes.map((p) => {
      const brands = [p.brand, ...brandSearchNames(p.brand)];
      const names = [p.name, ...brands, ...brands.map((b) => `${b}${p.name}`), ...(p.nameRaw ? [p.nameRaw] : [])];
      return { p, names: names.map(fold) };
    });
    searchIndexCache.set(catalog, idx);
  }
  return idx;
}

/** 향수 이름·브랜드 일부로 찾는다. 앞부분이 맞는 것 먼저, 그다음 평가 수 많은 순 */
export function searchPerfumes(catalog: Catalog, query: string): Perfume[] {
  const q = fold(query);
  if (q === '') return [];
  const hits: { p: Perfume; prefix: boolean }[] = [];
  for (const { p, names } of perfumeSearchIndex(catalog)) {
    if (!names.some((x) => x.includes(q))) continue;
    hits.push({ p, prefix: names.some((x) => x.startsWith(q)) });
  }
  hits.sort((a, b) => Number(b.prefix) - Number(a.prefix) || b.p.ratingCount - a.p.ratingCount || (a.p.key < b.p.key ? -1 : 1));
  return hits.slice(0, SEARCH_LIMIT).map((h) => h.p);
}

/** 검색용: 띄어쓰기·대소문자 무시, 악센트 무시(Lumiere = Lumière) */
function fold(s: string): string {
  return normalizeQuery(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).normalize('NFC');
}
