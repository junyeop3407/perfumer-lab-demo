/**
 * 만드는 중인 조합(초안)의 순수 로직. 화면(5-2)은 이 함수들만 부른다.
 * - 층마다 3개까지, 같은 노트는 조합 전체에서 한 번만 (엔진 validate와 같은 규칙, design.md 8절)
 * - 노트 목록은 많이 쓰는 노트(tier browse)만, 고른 계열 먼저. 검색은 검색 전용(search)까지
 * - 균형 안내 코드(엔진) → 화면 문구 (design.md 8-7)
 */
import { NOTE_SEARCH_ALIASES } from '../catalog/noteNames';
import { EngineParams } from '../engine/params';
import type { RecommendationEngine } from '../engine/RecommendationEngine';
import type { BlendNote, Catalog, Family, Layer, Note } from '../engine/types';
import type { IntensityLevel } from '../ui/testIds';

export type DraftNote = { noteKey: string; layer: Layer; level: IntensityLevel };
export type Draft = { families: string[]; notes: DraftNote[] };

export type AddResult =
  | { ok: true; draft: Draft }
  | { ok: false; error: 'LAYER_LIMIT' | 'NOT_FOUND' }
  | { ok: false; error: 'IN_OTHER_LAYER'; layer: Layer };

export const LAYER_LABEL: Record<Layer, string> = { top: 'TOP', middle: 'MIDDLE', base: 'BASE' };
export const LAYER_KO: Record<Layer, string> = { top: '탑', middle: '미들', base: '베이스' };
export const LEVEL_KO: Record<IntensityLevel, string> = { weak: '약', medium: '중', strong: '강' };
export const LEVELS: readonly IntensityLevel[] = ['weak', 'medium', 'strong'];

export function emptyDraft(families: string[]): Draft {
  return { families: [...families], notes: [] };
}

/**
 * 계열 화면에서 "다음": 새 조합이면 이때 노트를 비운다(그 전에 뒤로 가면 만들던 조합이 남는다).
 * 이어 하기에서 계열만 바꾼 거면 노트는 그대로.
 */
export function applyFamilies(draft: Draft, families: string[], fresh: boolean): Draft {
  return fresh ? emptyDraft(families) : { ...draft, families: [...families] };
}

/**
 * 계열 화면 [다음]. 새 조합으로 들어왔으면 첫 [다음]에서만 비우고(freshPending → false),
 * 노트를 고른 뒤 뒤로 와서 다시 [다음]을 눌러도 노트는 남는다 (Gemini 5-2).
 */
export function familiesNext(draft: Draft, families: string[], freshPending: boolean): { draft: Draft; freshPending: false } {
  return { draft: applyFamilies(draft, families, freshPending), freshPending: false };
}

const usable = (n: Note | undefined): n is Note => !!n && n.tier !== 'hidden';

/** level: 새 노트의 강도. 화면은 마지막에 고른 강도를 넘긴다(2026-11-13 담당자: 다른 강도를 누르기 전까지 유지) */
export function addNote(draft: Draft, layer: Layer, noteKey: string, catalog?: Catalog, level: IntensityLevel = 'medium'): AddResult {
  if (catalog && !usable(catalog.notes.find((n) => n.key === noteKey))) return { ok: false, error: 'NOT_FOUND' };
  const existing = draft.notes.find((n) => n.noteKey === noteKey);
  if (existing) {
    if (existing.layer === layer) return { ok: true, draft };
    return { ok: false, error: 'IN_OTHER_LAYER', layer: existing.layer };
  }
  if (draft.notes.filter((n) => n.layer === layer).length >= EngineParams.MAX_PER_LAYER) {
    return { ok: false, error: 'LAYER_LIMIT' };
  }
  return { ok: true, draft: { ...draft, notes: [...draft.notes, { noteKey, layer, level }] } };
}

export function removeNote(draft: Draft, noteKey: string): Draft {
  return { ...draft, notes: draft.notes.filter((n) => n.noteKey !== noteKey) };
}

export function setLevel(draft: Draft, noteKey: string, level: IntensityLevel): Draft {
  return { ...draft, notes: draft.notes.map((n) => (n.noteKey === noteKey ? { ...n, level } : n)) };
}

export function toEngineBlend(draft: Draft): BlendNote[] {
  return draft.notes.map((n) => ({ noteKey: n.noteKey, layer: n.layer, intensity: EngineParams.INTENSITIES[n.level] }));
}

// ---------- 노트 목록 · 검색 ----------

export type NoteSection = { family: Family; notes: Note[]; rare?: boolean };

const byUse = (a: Note, b: Note) => b.df - a.df || (a.nameKo < b.nameKo ? -1 : a.nameKo > b.nameKo ? 1 : 0);

/** 층마다 노트가 향수에 쓰인 횟수 (카탈로그마다 한 번만 센다) */
const layerUseCache = new WeakMap<Catalog, Record<Layer, Map<string, number>>>();
export function layerUse(catalog: Catalog): Record<Layer, Map<string, number>> {
  let u = layerUseCache.get(catalog);
  if (!u) {
    u = { top: new Map(), middle: new Map(), base: new Map() };
    for (const p of catalog.perfumes) {
      for (const l of ['top', 'middle', 'base'] as const) for (const k of p[l]) u[l].set(k, (u[l].get(k) ?? 0) + 1);
    }
    layerUseCache.set(catalog, u);
  }
  return u;
}

/** 노트가 쓰인 횟수 중 이 층 비율이 이보다 낮으면 "이 층에 드물게 쓰는 노트" (5-2 폰 확인 B) */
export const RARE_LAYER_SHARE = 0.25;

/**
 * 많이 쓰는 노트(browse)를 계열별로. 고른 계열(고른 순서) 먼저.
 * layer를 주면(노트 고르기 화면) 나머지 계열은 그 층에서 많이 쓰는 계열 순, 묶음 안도 그 층에서 많이 쓰는 노트 순
 * (5-2 기기 확인 버그 3). 그 층에 드물게 쓰는 노트(RARE_LAYER_SHARE 미만)는 고른 계열이라도 맨 뒤 rare 묶음으로 보낸다
 * (5-2 폰 확인 B: BASE인데 시트러스부터 나와 베이스에 과일을 고르게 됨). 목록에 나오는 노트는 층마다 같다.
 * layer가 없으면 휠 순서·전체 사용 순.
 */
export function noteSections(catalog: Catalog, chosen: readonly string[], layer?: Layer): NoteSection[] {
  const byFamily = new Map<string, Note[]>();
  for (const n of catalog.notes) {
    if (n.tier !== 'browse') continue;
    const list = byFamily.get(n.family) ?? [];
    list.push(n);
    byFamily.set(n.family, list);
  }
  const all = layerUse(catalog);
  const use = layer ? all[layer] : null;
  const noteUse = (n: Note) => use?.get(n.key) ?? 0;
  const rare = (n: Note) => {
    if (!layer) return false;
    const sum = (all.top.get(n.key) ?? 0) + (all.middle.get(n.key) ?? 0) + (all.base.get(n.key) ?? 0);
    return sum > 0 && noteUse(n) / sum < RARE_LAYER_SHARE;
  };
  const famUse = (code: string) => (byFamily.get(code) ?? []).reduce((a, n) => a + noteUse(n), 0);
  const rest = [...catalog.families]
    .filter((f) => !chosen.includes(f.code))
    .sort((a, b) => famUse(b.code) - famUse(a.code) || a.wheelOrder - b.wheelOrder);
  const first = chosen.map((c) => catalog.families.find((f) => f.code === c)).filter((f): f is Family => !!f);
  const sorted = [...first, ...rest].map((family) => ({
    family,
    notes: [...(byFamily.get(family.code) ?? [])].sort((a, b) => noteUse(b) - noteUse(a) || byUse(a, b)),
  }));
  const main = sorted.map((s) => ({ family: s.family, notes: s.notes.filter((n) => !rare(n)) }));
  const tail = sorted.map((s) => ({ family: s.family, notes: s.notes.filter(rare), rare: true }));
  return [...main, ...tail].filter((s) => s.notes.length > 0);
}

/** 검색용 정리: 한글 조합형(NFC)으로 맞추고, 소문자, 띄어쓰기 없앰 */
export function normalizeQuery(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/\s+/g, '');
}

const SEARCH_LIMIT = 40;

/** 한글 이름·영문 이름의 일부로 찾는다(검색 전용 노트 포함, 숨김 제외). 앞부분이 맞는 것 먼저, 그다음 많이 쓰는 순 */
export function searchNotes(catalog: Catalog, query: string): Note[] {
  const q = normalizeQuery(query);
  if (q === '') return [];
  const hits: { note: Note; prefix: boolean }[] = [];
  for (const n of catalog.notes) {
    if (!usable(n)) continue;
    const names = [n.nameKo, n.nameEn, n.key, ...(NOTE_SEARCH_ALIASES[n.key] ?? [])].map(normalizeQuery);
    if (!names.some((x) => x.includes(q))) continue;
    hits.push({ note: n, prefix: names.some((x) => x.startsWith(q)) });
  }
  hits.sort((a, b) => Number(b.prefix) - Number(a.prefix) || byUse(a.note, b.note));
  return hits.slice(0, SEARCH_LIMIT).map((h) => h.note);
}

// ---------- 잘 어울리는 노트 ----------

export type Pairing = { note: Note; filled: boolean };

/**
 * 잘 어울리는 노트 3개 (담당자 결정 2026-11-12): 실제로 함께 쓰인 노트(카탈로그 pairings) 먼저,
 * 모자라면 같은 계열에서 많이 쓰는 노트로 채운다(filled = "같은 계열 추천" 표시). 그래도 모자라면 많이 쓰는 노트 전체에서.
 */
/** 카탈로그마다 한 번만: key 찾기 표와 많이 쓰는 순 정렬 (노트 카드를 열 때마다 3,000개를 정렬하지 않게, Gemini 5-2) */
const pairingIndex = new WeakMap<Catalog, { byKey: Map<string, Note>; byUse: Note[] }>();
function indexOf(catalog: Catalog) {
  let ix = pairingIndex.get(catalog);
  if (!ix) {
    ix = { byKey: new Map(catalog.notes.map((n) => [n.key, n])), byUse: [...catalog.notes].sort(byUse) };
    pairingIndex.set(catalog, ix);
  }
  return ix;
}

export function pairingsFor(catalog: Catalog, note: Note, count = 3): Pairing[] {
  const { byKey, byUse: pool } = indexOf(catalog);
  const out: Pairing[] = [];
  const used = new Set([note.key]);
  const push = (n: Note | undefined, filled: boolean) => {
    if (out.length >= count || !n || n.tier === 'hidden' || used.has(n.key)) return;
    used.add(n.key);
    out.push({ note: n, filled });
  };
  for (const k of note.pairings) push(byKey.get(k), false);
  const tiers: ((n: Note) => boolean)[] = [
    (n) => n.family === note.family && n.tier === 'browse',
    (n) => n.family === note.family && n.tier === 'search',
    (n) => n.tier === 'browse',
  ];
  for (const ok of tiers) for (const n of pool) if (ok(n)) push(n, true);
  return out;
}

// ---------- 균형 안내 ----------

const EMPTY_LAYER_TEXT: Record<Layer, string> = {
  top: '탑이 비어 있어 첫인상이 조용하게 느껴질 수 있어요',
  middle: '미들이 비어 있어 향의 중심이 옅게 느껴질 수 있어요',
  base: '베이스가 비어 있어 잔향이 가볍게 느껴질 수 있어요',
};

/** 엔진의 균형 안내 코드를 화면 문구로 (design.md 8-7). 코드 순서 그대로 */
export function hintTexts(engine: RecommendationEngine, blend: BlendNote[]): string[] {
  if (blend.length === 0) return [];
  const cat = engine.catalog;
  const famName = (code: string) => cat.families.find((f) => f.code === code)?.nameKo ?? code;
  const byWheel = [...cat.families].sort((a, b) => a.wheelOrder - b.wheelOrder);
  const at = (i: number) => byWheel[((i % byWheel.length) + byWheel.length) % byWheel.length];
  const wheelIndex = (code: string) => byWheel.findIndex((f) => f.code === code);
  const families = [...new Set(blend.map((b) => engine.note(b.noteKey)!.family))];

  const out: string[] = [];
  for (const code of engine.balanceHints(blend)) {
    if (code.startsWith('EMPTY_LAYER:')) {
      out.push(EMPTY_LAYER_TEXT[code.slice('EMPTY_LAYER:'.length) as Layer]);
    } else if (code === 'ONE_FAMILY') {
      const i = wheelIndex(families[0]);
      out.push(`한 계열로만 이루어져 단조로울 수 있어요. 이웃 계열(${at(i - 1).nameKo} · ${at(i + 1).nameKo})을 더해 보세요`);
    } else if (code === 'DOMINANT') {
      const top = engine.displayRatios(blend)[0];
      const name = cat.accords.find((a) => a.key === top?.accord)?.nameKo ?? '한 어코드';
      out.push(`${name} 느낌이 아주 강한 조합이에요`);
    } else if (code === 'FAR_FAMILIES') {
      const [x, y] = families.map(wheelIndex).sort((a, b) => a - b);
      const n = byWheel.length;
      // 휠에서 짧은 쪽 길의 가운데 계열
      const mid = y - x <= n - (y - x) ? Math.floor((x + y) / 2) : Math.floor((y + x + n) / 2);
      out.push(`대비가 큰 조합이에요. 사이를 잇는 ${famName(at(mid).code)} 계열을 더하면 부드러워져요`);
    }
  }
  return out;
}

// ---------- 요약 어코드 접기 (5-2 폰 확인 C) ----------

/** 보여 줄 어코드 수. 이보다 하나만 많을 때는 접지 않는다(한 개를 접으려고 "그 외" 한 줄을 쓰지 않음) */
export const ACCORDS_SHOWN = 6;

/** 상위 ACCORDS_SHOWN개 + 나머지를 합친 "그 외" 한 줄. 보이는 %의 합은 그대로 100 */
export function foldAccords<T extends { percent: number }>(ratios: readonly T[]): { shown: T[]; rest: { count: number; percent: number } | null } {
  if (ratios.length <= ACCORDS_SHOWN + 1) return { shown: [...ratios], rest: null };
  const rest = ratios.slice(ACCORDS_SHOWN);
  return { shown: ratios.slice(0, ACCORDS_SHOWN), rest: { count: rest.length, percent: rest.reduce((a, r) => a + r.percent, 0) } };
}
