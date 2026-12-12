/**
 * 보관함 "조합"의 기기 저장 형식과 규칙 (5-6b, 2026-11-19 담당자 OK, docs/plan_5_6_draft.md).
 * - 키 perfumer-lab.v1.blends(+ .backup 한 개). GitHub Pages 같은 출처의 다른 페이지와 안 겹치게 앱 이름·형식 버전을 붙임.
 * - 100개까지(서버 BlendsController.LIMIT과 같게 — 나중 동기화 때 안 넘침). 넘으면 저장하지 않고 안내만, 아무것도 지우지 않음.
 * - 이름 1~40자. 글자 수는 유니코드 코드 포인트(서버 Library.length와 같음 — 이모지 하나 = 1). 앞뒤 공백·보이지 않는 글자를 잘라
 *   비면 "조합 N". 줄바꿈 같은 제어 글자는 띄어쓰기로.
 * - 같은 조합 = 탑·미들·베이스 층마다 노트 집합이 같음(순서·강도·계열 무시, 빈 층끼리 같음, 2026-11-19 담당자 기준).
 * - 노트·향수 key만 저장(점수·이름 없음). 지금 카탈로그에 없는 노트는 파일에 그대로 두고 목록에서 흐리게.
 */
import type { IntensityLevel, Layer } from '../ui/testIds';
import type { Draft, DraftNote } from '../blend/blendDraft';

export const BLENDS_KEY = 'perfumer-lab.v1.blends';
export const BLENDS_BACKUP_KEY = `${BLENDS_KEY}.backup`;
export const BLEND_LIMIT = 100;
export const BLEND_NAME_MAX = 40;

export type SavedBlend = { id: string; name: string; families: string[]; notes: DraftNote[]; createdAt: string; updatedAt: string };
export type ParseResult = { status: 'empty' | 'ok' | 'corrupt' | 'unknownVersion'; items: SavedBlend[] };

const LAYERS: readonly Layer[] = ['top', 'middle', 'base'];
const LEVELS: readonly IntensityLevel[] = ['weak', 'medium', 'strong'];
const MAX_KEY = 200;

// 서버 Library.blank과 같은 "보이지 않는 글자"(공백·폭 없는 글자 등). 글자 그대로 쓰면 줄 구분 글자가 소스를 끊어 숫자로 판단
const BLANK_RANGES: readonly [number, number][] = [
  [0x09, 0x0d], [0x20, 0x20], [0x85, 0x85], [0xa0, 0xa0], [0x1680, 0x1680], [0x180e, 0x180e], [0x2000, 0x200f],
  [0x2028, 0x202f], [0x205f, 0x2064], [0x3000, 0x3000], [0xfeff, 0xfeff],
];
const isBlank = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0;
  return BLANK_RANGES.some(([a, b]) => c >= a && c <= b);
};
const isControl = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0;
  return c <= 0x1f || (c >= 0x7f && c <= 0x9f);
};

export function nameLength(s: string): number {
  return Array.from(s).length;
}

/** 제어 글자 → 띄어쓰기, 앞뒤 보이지 않는 글자 자름. 보이는 글자가 없으면 '' */
export function cleanName(raw: string): string {
  // 짝 없는 서로게이트는 빼고(서버 Library.length가 거부), 제어 글자는 띄어쓰기로
  const chars = Array.from(raw)
    .filter((ch) => !(ch.length === 1 && ch.charCodeAt(0) >= 0xd800 && ch.charCodeAt(0) <= 0xdfff))
    .map((ch) => (isControl(ch) ? ' ' : ch));
  let a = 0;
  let b = chars.length;
  while (a < b && isBlank(chars[a])) a += 1;
  while (b > a && isBlank(chars[b - 1])) b -= 1;
  return chars.slice(a, b).join('');
}

export function nameProblem(raw: string): 'tooLong' | null {
  return nameLength(cleanName(raw)) > BLEND_NAME_MAX ? 'tooLong' : null;
}

/** 비어 있는 가장 작은 번호로 "조합 N"(지운 뒤 이름이 겹치지 않게) */
export function autoName(names: readonly string[]): string {
  const used = new Set(names);
  let n = 1;
  while (used.has(`조합 ${n}`)) n += 1;
  return `조합 ${n}`;
}

const isKey = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= MAX_KEY;

function readNotes(x: unknown): DraftNote[] | null {
  if (!Array.isArray(x)) return null;
  const out: DraftNote[] = [];
  const seen = new Set<string>();
  for (const n of x) {
    if (typeof n !== 'object' || n === null) return null;
    const o = n as Record<string, unknown>;
    if (!isKey(o.noteKey) || !LAYERS.includes(o.layer as Layer) || !LEVELS.includes(o.level as IntensityLevel)) return null;
    if (seen.has(o.noteKey)) continue; // 같은 노트는 조합에서 한 번만(엔진 규칙)
    seen.add(o.noteKey);
    out.push({ noteKey: o.noteKey, layer: o.layer as Layer, level: o.level as IntensityLevel });
  }
  return out;
}

function readItem(x: unknown): SavedBlend | null {
  if (typeof x !== 'object' || x === null) return null;
  const o = x as Record<string, unknown>;
  if (!isKey(o.id) || typeof o.name !== 'string' || typeof o.createdAt !== 'string' || typeof o.updatedAt !== 'string') return null;
  const name = cleanName(o.name);
  if (name === '' || nameLength(name) > BLEND_NAME_MAX) return null;
  if (!Array.isArray(o.families) || !o.families.every(isKey)) return null;
  const notes = readNotes(o.notes);
  if (!notes) return null;
  return { id: o.id, name, families: [...(o.families as string[])], notes, createdAt: o.createdAt, updatedAt: o.updatedAt };
}

export function parseBlends(raw: string | null): ParseResult {
  if (raw === null || raw.trim() === '') return { status: 'empty', items: [] };
  const corrupt: ParseResult = { status: 'corrupt', items: [] };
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
  const items: SavedBlend[] = [];
  const ids = new Set<string>();
  for (const x of f.items) {
    const b = readItem(x);
    if (!b || ids.has(b.id)) return corrupt; // id가 겹치면 이름 바꾸기·지우기가 두 항목에 같이 걸림
    ids.add(b.id);
    items.push(b);
  }
  return { status: 'ok', items };
}

export function serializeBlends(items: SavedBlend[]): string {
  return JSON.stringify({ v: 1, items });
}

const layerSets = (notes: readonly DraftNote[]) => LAYERS.map((l) => new Set(notes.filter((n) => n.layer === l).map((n) => n.noteKey)));
const eqSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/** 같은 조합: 층마다 노트 집합이 같음(순서·강도 무시, 빈 층끼리 같음) */
export function sameNotes(a: readonly DraftNote[], b: readonly DraftNote[]): boolean {
  const x = layerSets(a);
  const y = layerSets(b);
  return x.every((s, i) => eqSet(s, y[i]));
}

export function findSame(items: readonly SavedBlend[], notes: readonly DraftNote[]): { item: SavedBlend; levelsDiffer: boolean } | null {
  const item = items.find((b) => sameNotes(b.notes, notes));
  if (!item) return null;
  const level = new Map(item.notes.map((n) => [n.noteKey, n.level]));
  return { item, levelsDiffer: notes.some((n) => level.get(n.noteKey) !== n.level) };
}

/**
 * 보관함 목록 순서(담당자 결정 2026-11-20): 최근 수정(updatedAt)이 위 — 저장·이름 바꾸기·[이 강도로 바꾸기]가 수정.
 * 같은 시각이면 목록 뒤쪽(나중에 넣은 것)이 위, 시각을 못 읽으면 맨 아래. 파일 순서는 그대로 두고 보여 줄 때만 정렬.
 */
export function byRecent(items: readonly SavedBlend[]): SavedBlend[] {
  const t = (s: string) => {
    const v = Date.parse(s);
    return Number.isNaN(v) ? -Infinity : v;
  };
  return items
    .map((b, i) => ({ b, i, t: t(b.updatedAt) }))
    .sort((x, y) => (x.t === y.t ? y.i - x.i : y.t > x.t ? 1 : -1))
    .map((x) => x.b);
}

/** 지금 카탈로그에서 고를 수 없는 노트 수(카탈로그를 아직 모르면 0) */
export function missingCount(b: SavedBlend, selectable: ReadonlySet<string> | undefined): number {
  return selectable ? b.notes.filter((n) => !selectable.has(n.noteKey)).length : 0;
}

export function newBlendId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function blendFromDraft(name: string, draft: Draft, now: Date): SavedBlend {
  const t = now.toISOString();
  return { id: newBlendId(), name, families: [...draft.families], notes: draft.notes.map((n) => ({ ...n })), createdAt: t, updatedAt: t };
}
