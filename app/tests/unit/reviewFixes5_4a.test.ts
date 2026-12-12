import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PREFS_BACKUP_KEY, PREFS_READ_TIMEOUT_MS, PrefsKeeper } from '../../src/prefs/prefsKeeper';
import { RecommendationEngine } from '../../src/engine/RecommendationEngine';
import type { BlendNote, Catalog } from '../../src/engine/types';
import { addDisliked, EMPTY_PREFS, PREFS_STORAGE_KEY, togglePreferred, type PrefsStorage } from '../../src/prefs/prefsStore';
import { recsState } from '../../src/recs/perfumeView';
import { S } from '../../src/strings.ko';

/**
 * 5-4a QA 리뷰 중간 1~3 (2026-11-17 담당자 지시). 회귀 테스트 — 승인 목록 아님.
 * 1. 카탈로그에 없는 노트·계열은 파일에서 지우지 않는다(화면·추천 계산에서만 무시). 샘플↔실제를 오가도 취향 유지.
 * 2. 모르는 버전 파일을 덮어쓰기 전에 원본을 scent.prefs.backup에 한 번 복사.
 * 3. 읽기가 끝나지 않으면 시간 제한 뒤 빈 취향으로 보이되, 읽기에 성공하기 전까지 저장하지 않는다.
 */

/** 메모리 저장소. getItem을 끝나지 않게·실패하게 할 수 있다 */
function memStorage(init: Record<string, string> = {}, opts: { read?: 'hang' | 'fail' | 'manual'; failBackup?: boolean } = {}) {
  const data = new Map(Object.entries(init));
  let release: (() => void) | null = null;
  const setItem = vi.fn(async (k: string, v: string) => {
    if (opts.failBackup && k === PREFS_BACKUP_KEY) throw new Error('백업 실패');
    data.set(k, v);
  });
  const storage: PrefsStorage = {
    getItem: (k) => {
      if (opts.read === 'hang') return new Promise(() => undefined);
      if (opts.read === 'fail') return Promise.reject(new Error('읽기 실패'));
      if (opts.read === 'manual') return new Promise((res) => (release = () => res(data.get(k) ?? null)));
      return Promise.resolve(data.get(k) ?? null);
    },
    setItem,
  };
  return { storage, data, setItem, release: () => release?.() };
}

const file = (o: object) => JSON.stringify({ v: 1, ...o });
const saved = (data: Map<string, string>) => JSON.parse(data.get(PREFS_STORAGE_KEY) ?? 'null');

/** 샘플 카탈로그(oud 없음) · 실제 카탈로그(oud 있음, 계열 같음) */
const SAMPLE = { notes: new Set(['rose', 'lemon', 'patchouli']), families: new Set(['floral', 'woody', 'citrus']) };
const REAL = { notes: new Set(['rose', 'lemon', 'patchouli', 'oud']), families: new Set(['floral', 'woody', 'citrus']) };

async function started(storage: PrefsStorage) {
  const k = new PrefsKeeper(storage);
  k.start();
  await k.whenSettled();
  return k;
}

describe('중간 1: 카탈로그에 없는 노트는 파일에 남긴다', () => {
  it('지금 카탈로그에 없는 불호는 화면·계산에서만 빠지고, 다른 것을 바꿔 저장해도 파일에 남는다', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: file({ disliked: ['rose', 'oud'], preferred: ['floral'] }) });
    const k = await started(m.storage);
    expect(k.view(SAMPLE.notes, SAMPLE.families)).toEqual({ disliked: ['rose'], preferred: ['floral'] });

    k.update((p) => togglePreferred(p, 'woody'));
    await k.flush();
    expect(saved(m.data)).toEqual({ v: 1, disliked: ['rose', 'oud'], preferred: ['floral', 'woody'] });
  });

  it('샘플 → 실제 → 샘플로 오가며 바꿔도 취향이 모두 유지된다', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: file({ disliked: ['oud'], preferred: [] }) });
    // 샘플 카탈로그로 켜서 lemon을 불호로
    let k = await started(m.storage);
    expect(k.view(SAMPLE.notes, SAMPLE.families).disliked).toEqual([]);
    k.update((p) => addDisliked(p, 'lemon'));
    await k.flush();
    // 앱을 다시 켜서 실제 카탈로그로: oud·lemon 둘 다 보인다
    k = await started(m.storage);
    expect(k.view(REAL.notes, REAL.families).disliked).toEqual(['oud', 'lemon']);
    k.update((p) => addDisliked(p, 'patchouli'));
    await k.flush();
    // 다시 샘플로: oud는 숨지만 파일에는 그대로
    k = await started(m.storage);
    expect(k.view(SAMPLE.notes, SAMPLE.families).disliked).toEqual(['lemon', 'patchouli']);
    expect(saved(m.data).disliked).toEqual(['oud', 'lemon', 'patchouli']);
  });

  it('개수 제한은 파일 기준 그대로: 숨은 계열까지 3개면 4번째는 켜지지 않는다', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: file({ disliked: [], preferred: ['floral', 'woody', 'gone'] }) });
    const k = await started(m.storage);
    expect(k.view(SAMPLE.notes, SAMPLE.families).preferred).toEqual(['floral', 'woody']);
    expect(k.stored.preferred).toHaveLength(3);
    k.update((p) => togglePreferred(p, 'citrus'));
    await k.flush();
    expect(m.setItem).not.toHaveBeenCalled();
  });
});

describe('중간 2: 모르는 버전 파일은 덮어쓰기 전에 백업', () => {
  const V2 = '{"v":2,"disliked":["a"],"extra":{"x":1}}';

  it('읽기만 하면 아무것도 쓰지 않는다(백업도 안 함)', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: V2 });
    const k = await started(m.storage);
    expect(k.stored).toEqual(EMPTY_PREFS);
    await k.flush();
    expect(m.setItem).not.toHaveBeenCalled();
  });

  it('바꾸면 원본을 scent.prefs.backup에 먼저 복사하고, 그다음 새 형식으로 쓴다 — 백업은 한 번만', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: V2 });
    const k = await started(m.storage);
    k.update((p) => addDisliked(p, 'rose'));
    k.update((p) => addDisliked(p, 'lemon'));
    await k.flush();
    expect(m.data.get(PREFS_BACKUP_KEY)).toBe(V2);
    expect(saved(m.data)).toEqual({ v: 1, disliked: ['rose', 'lemon'], preferred: [] });
    const keys = m.setItem.mock.calls.map(([key]) => key);
    expect(keys[0]).toBe(PREFS_BACKUP_KEY);
    expect(keys.filter((key) => key === PREFS_BACKUP_KEY)).toHaveLength(1);
  });

  it('백업에 실패하면 원본을 덮어쓰지 않는다', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: V2 }, { failBackup: true });
    const k = await started(m.storage);
    k.update((p) => addDisliked(p, 'rose'));
    await k.flush();
    expect(m.data.get(PREFS_STORAGE_KEY)).toBe(V2);
  });

  it('맞는 버전(v1) 파일은 백업하지 않는다', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: file({ disliked: ['rose'], preferred: [] }) });
    const k = await started(m.storage);
    k.update((p) => addDisliked(p, 'lemon'));
    await k.flush();
    expect(m.data.has(PREFS_BACKUP_KEY)).toBe(false);
  });
});

describe('중간 3: 읽기가 끝나지 않을 때', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('읽는 중에는 준비 안 됨(추천만 기다림), 시간 제한 뒤 빈 취향으로 준비됨', async () => {
    const m = memStorage({}, { read: 'hang' });
    const k = new PrefsKeeper(m.storage);
    k.start();
    expect(k.ready).toBe(false);
    await vi.advanceTimersByTimeAsync(PREFS_READ_TIMEOUT_MS - 1);
    expect(k.ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(k.ready).toBe(true);
    expect(k.stored).toEqual(EMPTY_PREFS);
  });

  it('시간 초과 → 바꾸기 → 저장 안 됨(진짜 취향을 덮어쓰지 않음)', async () => {
    const m = memStorage({ [PREFS_STORAGE_KEY]: file({ disliked: ['patchouli'], preferred: [] }) }, { read: 'manual' });
    const k = new PrefsKeeper(m.storage);
    k.start();
    await vi.advanceTimersByTimeAsync(PREFS_READ_TIMEOUT_MS);
    k.update((p) => addDisliked(p, 'rose'));
    expect(k.stored.disliked).toEqual(['rose']); // 이번 실행 화면에는 보임
    await k.flush();
    expect(m.setItem).not.toHaveBeenCalled();
    expect(saved(m.data).disliked).toEqual(['patchouli']);

    // 늦게라도 읽기에 성공하면 진짜 취향을 보이고, 그 뒤 바꾸면 저장된다
    m.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(k.stored.disliked).toEqual(['patchouli']);
    k.update((p) => addDisliked(p, 'lemon'));
    await k.flush();
    expect(saved(m.data).disliked).toEqual(['patchouli', 'lemon']);
  });

  it('읽기가 실패하면 빈 취향으로 준비되지만 저장은 하지 않는다', async () => {
    const m = memStorage({}, { read: 'fail' });
    const k = new PrefsKeeper(m.storage);
    k.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(k.ready).toBe(true);
    k.update((p) => addDisliked(p, 'rose'));
    await k.flush();
    expect(m.setItem).not.toHaveBeenCalled();
  });

  it('바뀔 때마다 구독자에게 알린다', async () => {
    const m = memStorage({}, { read: 'hang' });
    const k = new PrefsKeeper(m.storage);
    const fn = vi.fn();
    k.subscribe(fn);
    k.start();
    await vi.advanceTimersByTimeAsync(PREFS_READ_TIMEOUT_MS);
    expect(fn).toHaveBeenCalled();
  });
});

describe('중간 3: 취향을 읽는 중에는 추천만 기다린다', () => {
  const cat = {
    version: 'test', engineVersion: 8, source: { name: 'test', note: '' },
    families: [{ code: 'f1', nameKo: 'f1', wheelOrder: 1 }],
    accords: [{ key: 'a', nameKo: 'a', family: 'f1' }],
    notes: ['x', 'y'].map((key) => ({ key, nameEn: key, nameKo: key, family: 'f1', df: 1, tier: 'browse', profile: [1], pairings: [], description: '' })),
    perfumes: [{ key: 'p', brand: 'p', name: 'p', year: null, concentration: null, rating: null, ratingCount: 1, accords: ['a'], top: ['x', 'y'], middle: [], base: [], group: 'p' }],
  } as unknown as Catalog;
  const engine = new RecommendationEngine(cat);
  const blend: BlendNote[] = [{ noteKey: 'x', layer: 'top', intensity: 1 }];

  it('읽는 중이면 추천 0개 + 읽는 중 표시(불호 때문이라고 하지 않음)', () => {
    const r = recsState(engine, blend, { disliked: ['y'], preferred: [] }, false);
    expect(r).toMatchObject({ recs: [], prefsLoading: true, emptyBecauseDisliked: false });
  });

  it('준비되면(읽기 끝·시간 초과·읽기 실패) 추천을 계산한다', () => {
    const r = recsState(engine, blend, EMPTY_PREFS, true);
    expect(r.prefsLoading).toBe(false);
    expect(r.recs.map((x) => x.perfumeKey)).toEqual(['p']);
  });

  it('추천 화면에 읽는 중 문구가 있다', () => {
    expect(S.recsPrefsLoading).toBe('내 취향을 불러오는 중이에요');
  });
});
