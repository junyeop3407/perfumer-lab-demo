import { describe, expect, it, vi } from 'vitest';

import type { DraftStorage } from '../../src/blend/draftStore';
import { BlendsKeeper } from '../../src/library/blendsKeeper';
import { BLEND_LIMIT, BLENDS_KEY, findSame, parseBlends, serializeBlends, type SavedBlend } from '../../src/library/blendsStore';
import { DEMO_NAME_PREFIX, makeDemoBlends } from '../../src/library/devSeed';

/**
 * 보관함 100개 성능 확인용 "가짜 조합 채우기·전부 지우기"(개발 모드 전용, 2026-11-20 담당자 OK).
 * 공개·데모 빌드에 없는 것은 화면 테스트(regression/library-100-dev.spec.ts)가 내보낸 빌드로 확인한다.
 */
const NOTES = ['lemon', 'bergamot', 'grapefruit', 'rose', 'jasmine', 'iris', 'sandalwood', 'cedar', 'musk', 'vanilla', 'amber', 'vetiver'];
const NOW = new Date('2026-11-20T00:00:00.000Z');
const own = (name: string, keys: [string, string, string]): SavedBlend => ({
  id: `own-${name}`,
  name,
  families: [],
  notes: [
    { noteKey: keys[0], layer: 'top', level: 'medium' },
    { noteKey: keys[1], layer: 'middle', level: 'medium' },
    { noteKey: keys[2], layer: 'base', level: 'medium' },
  ],
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
});

function mem(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  const storage: DraftStorage = {
    getItem: async (k) => data.get(k) ?? null,
    setItem: vi.fn(async (k: string, v: string) => void data.set(k, v)),
    removeItem: vi.fn(async (k: string) => void data.delete(k)),
  };
  return { storage, data };
}
const saved = (data: Map<string, string>) => parseBlends(data.get(BLENDS_KEY) ?? null).items;

describe('makeDemoBlends', () => {
  it('빈 보관함 → 100개, 이름 "Demo 조합 001"~"Demo 조합 100", 서로 같은 조합 없음, 저장 형식 그대로 읽힘', () => {
    const list = makeDemoBlends([], NOTES, NOW);
    expect(list).toHaveLength(BLEND_LIMIT);
    expect(list[0].name).toBe('Demo 조합 001');
    expect(list[99].name).toBe('Demo 조합 100');
    expect(list.every((b) => b.name.startsWith(DEMO_NAME_PREFIX))).toBe(true);
    list.forEach((b, i) => expect(findSame(list.slice(0, i), b.notes)).toBeNull());
    expect(new Set(list.map((b) => b.id)).size).toBe(100);
    for (const b of list) {
      expect(b.notes.map((n) => n.layer)).toEqual(['top', 'middle', 'base']);
      expect(new Set(b.notes.map((n) => n.noteKey)).size).toBe(3); // 같은 노트 두 층 = 엔진이 거부
      expect(b.notes.every((n) => NOTES.includes(n.noteKey))).toBe(true); // 지금 카탈로그 노트만(흐린 항목 없음)
    }
    const back = parseBlends(serializeBlends(list));
    expect(back.status).toBe('ok');
    expect(back.items).toHaveLength(100);
  });

  it('이미 있는 조합은 지우지 않고 100개까지만 채움, 같은 조합·같은 이름은 피함', () => {
    const mine = [own('봄', ['lemon', 'bergamot', 'grapefruit']), own('Demo 조합 001', ['rose', 'jasmine', 'iris'])];
    const add = makeDemoBlends(mine, NOTES, NOW);
    expect(add).toHaveLength(98);
    const all = [...mine, ...add];
    add.forEach((b) => expect(findSame(all.filter((x) => x !== b), b.notes)).toBeNull());
    expect(new Set(all.map((b) => b.name)).size).toBe(100);
    expect(add[0].name).toBe('Demo 조합 002');
  });

  it('99개면 1개, 100개면 0개', () => {
    const ninetyNine = makeDemoBlends([], NOTES, NOW).slice(0, 99);
    expect(makeDemoBlends(ninetyNine, NOTES, NOW)).toHaveLength(1);
    expect(makeDemoBlends(makeDemoBlends([], NOTES, NOW), NOTES, NOW)).toHaveLength(0);
  });

  it('고를 수 있는 노트가 모자라면 만들 수 있는 만큼만(노트 3개 미만이면 0개)', () => {
    expect(makeDemoBlends([], ['lemon', 'rose'], NOW)).toHaveLength(0);
    expect(makeDemoBlends([], ['lemon', 'rose', 'musk', 'iris'], NOW)).toHaveLength(24); // 4×3×2
  });
});

describe('BlendsKeeper addMany·clear', () => {
  it('addMany: 100개를 넘기지 않고 저장, 넣은 개수를 돌려줌', async () => {
    const { storage, data } = mem();
    const k = new BlendsKeeper(storage);
    k.start();
    await k.whenSettled();
    const list = makeDemoBlends([], NOTES, NOW);
    expect(k.addMany([...list, own('넘침', ['musk', 'vanilla', 'amber'])])).toBe(100);
    await k.flush();
    expect(saved(data)).toHaveLength(100);
    expect(k.addMany([own('하나 더', ['musk', 'amber', 'vetiver'])])).toBe(0);
  });

  it('clear: 목록과 기기 저장을 비움', async () => {
    const { storage, data } = mem({ [BLENDS_KEY]: serializeBlends(makeDemoBlends([], NOTES, NOW)) });
    const k = new BlendsKeeper(storage);
    k.start();
    await k.whenSettled();
    k.clear();
    await k.flush();
    expect(k.items).toEqual([]);
    expect(saved(data)).toEqual([]);
  });

  it('읽기가 끝나기 전에는 둘 다 아무것도 안 함', async () => {
    const { storage } = mem();
    const k = new BlendsKeeper(storage);
    expect(k.addMany(makeDemoBlends([], NOTES, NOW))).toBe(0);
    k.clear();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});
