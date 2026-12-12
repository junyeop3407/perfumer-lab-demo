/**
 * 만들던 조합(초안)의 기기 저장 형식 (5-6a, 2026-11-19 담당자 OK, docs/plan_5_6_draft.md).
 * - 키 perfumer-lab.v1.draft: GitHub Pages(junyeop3407.github.io)는 다른 저장소 페이지와 localStorage를 함께 쓰므로
 *   앱 이름과 형식 버전을 붙인다. 값 안에도 "v":1. 옛 scent.* 키나 다른 프로젝트 키는 읽지도 쓰지도 않는다.
 * - 깨진 값·모르는 버전은 빈 상태로 시작하고, 처음 덮어쓰기 전에 원본을 .backup 한 개에 복사(draftKeeper).
 * - 같은 노트가 여러 층에 있으면 처음 것만(엔진 DUPLICATE_NOTE와 같은 규칙).
 * - 지금 카탈로그에 없거나 숨김인 노트는 화면·계산에서만 뺀다(visibleDraft). 파일에는 남긴다(withHidden) — 샘플↔실제 전환에도 유지.
 */
import { EngineParams } from '../engine/params';
import type { IntensityLevel, Layer } from '../ui/testIds';
import type { Draft, DraftNote } from './blendDraft';

export const DRAFT_KEY = 'perfumer-lab.v1.draft';
export const DRAFT_BACKUP_KEY = `${DRAFT_KEY}.backup`;
/** 연달아 바꾸면 이만큼 모아 마지막 값만 쓴다(앱이 뒤로 가면 기다리지 않고 바로) */
export const DRAFT_SAVE_DELAY_MS = 300;

export type StoredDraft = { draft: Draft; nextLevel: IntensityLevel };
export type DraftStorage = {
  getItem(k: string): Promise<string | null>;
  setItem(k: string, v: string): Promise<void>;
  removeItem(k: string): Promise<void>;
};
export type ParseResult = { status: 'empty' | 'ok' | 'corrupt' | 'unknownVersion'; stored: StoredDraft };

const LAYERS: readonly Layer[] = ['top', 'middle', 'base'];
const LEVELS: readonly IntensityLevel[] = ['weak', 'medium', 'strong'];
const MAX_KEY_LENGTH = 200;

export const EMPTY_STORED: StoredDraft = { draft: { families: [], notes: [] }, nextLevel: 'medium' };

const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= MAX_KEY_LENGTH;

function readNote(x: unknown): DraftNote | null {
  if (typeof x !== 'object' || x === null) return null;
  const o = x as Record<string, unknown>;
  if (!isStr(o.noteKey) || !LAYERS.includes(o.layer as Layer) || !LEVELS.includes(o.level as IntensityLevel)) return null;
  return { noteKey: o.noteKey, layer: o.layer as Layer, level: o.level as IntensityLevel };
}

export function parseDraft(raw: string | null): ParseResult {
  if (raw === null || raw.trim() === '') return { status: 'empty', stored: EMPTY_STORED };
  const corrupt: ParseResult = { status: 'corrupt', stored: EMPTY_STORED };
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return corrupt;
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return corrupt;
  const f = o as Record<string, unknown>;
  if (f.v !== 1) return typeof f.v === 'number' ? { status: 'unknownVersion', stored: EMPTY_STORED } : corrupt;
  const d = f.draft as Record<string, unknown> | undefined;
  if (typeof d !== 'object' || d === null || !Array.isArray(d.families) || !Array.isArray(d.notes)) return corrupt;
  if (!d.families.every(isStr)) return corrupt;
  const nextLevel = f.nextLevel === undefined ? 'medium' : f.nextLevel;
  if (!LEVELS.includes(nextLevel as IntensityLevel)) return corrupt;
  const notes: DraftNote[] = [];
  const seen = new Set<string>();
  for (const x of d.notes) {
    const n = readNote(x);
    if (!n) return corrupt;
    if (seen.has(n.noteKey)) continue; // 같은 노트는 조합 전체에서 한 번만
    seen.add(n.noteKey);
    notes.push(n);
  }
  return { status: 'ok', stored: { draft: { families: [...(d.families as string[])], notes }, nextLevel: nextLevel as IntensityLevel } };
}

export function serializeDraft(s: StoredDraft, now: Date = new Date()): string {
  return JSON.stringify({ v: 1, draft: { families: s.draft.families, notes: s.draft.notes }, nextLevel: s.nextLevel, savedAt: now.toISOString() });
}

/** 화면·추천 계산용: 지금 카탈로그에서 고를 수 있는 노트만, 층마다 3개까지 */
export function visibleDraft(draft: Draft, selectable: ReadonlySet<string> | undefined): Draft {
  if (!selectable) return draft;
  const perLayer: Record<Layer, number> = { top: 0, middle: 0, base: 0 };
  const notes = draft.notes.filter((n) => {
    if (!selectable.has(n.noteKey) || perLayer[n.layer] >= EngineParams.MAX_PER_LAYER) return false;
    perLayer[n.layer] += 1;
    return true;
  });
  return notes.length === draft.notes.length ? draft : { ...draft, notes };
}

/**
 * 화면에서 바꾼 조합(보이는 것만)에 파일에만 있던 노트(지금 카탈로그에 없는 것)를 다시 붙여 저장할 값을 만든다.
 * 보이는 노트가 0개면(새 조합·마지막 노트 빼기) 숨은 노트도 함께 버린다 → 키 삭제.
 */
export function withHidden(edited: Draft, previous: Draft, selectable: ReadonlySet<string> | undefined): Draft {
  if (!selectable || edited.notes.length === 0) return edited;
  const inEdited = new Set(edited.notes.map((n) => n.noteKey));
  const hidden = previous.notes.filter((n) => !selectable.has(n.noteKey) && !inEdited.has(n.noteKey));
  return hidden.length ? { ...edited, notes: [...edited.notes, ...hidden] } : edited;
}
