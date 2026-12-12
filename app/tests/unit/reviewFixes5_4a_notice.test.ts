import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PREFS_READ_TIMEOUT_MS, PrefsKeeper } from '../../src/prefs/prefsKeeper';
import { addDisliked, PREFS_STORAGE_KEY, type PrefsStorage } from '../../src/prefs/prefsStore';
import { S } from '../../src/strings.ko';

/**
 * 5-4a 리뷰 뒤 담당자 결정(2026-11-17, 보기 다): 늦게 읽히면 저장된 취향으로 바꾸고, 그사이 바꾼 게 있으면 안내.
 * 읽기가 끝내 실패하면 취향을 바꿀 때 "지금은 취향을 저장할 수 없어요"를 한 번. 회귀 테스트 — 승인 목록 아님.
 */
function storage(read: 'manual' | 'fail-manual', raw: string | null) {
  let settle: ((ok: boolean) => void) | null = null;
  const setItem = vi.fn(async () => undefined);
  const s: PrefsStorage = {
    getItem: (k) =>
      new Promise((res, rej) => {
        settle = (ok) => (ok ? res(k === PREFS_STORAGE_KEY ? raw : null) : rej(new Error('읽기 실패')));
      }),
    setItem,
  };
  void read;
  return { s, setItem, finish: (ok: boolean) => settle?.(ok) };
}
const FILE = JSON.stringify({ v: 1, disliked: ['patchouli'], preferred: [] });

describe('늦은 읽기 안내', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('문구는 담당자가 정한 그대로', () => {
    expect(S.prefsLateLoaded).toBe('저장된 취향을 불러왔어요. 방금 바꾼 내용은 반영되지 않았어요. 다시 설정해 주세요.');
    expect(S.prefsCannotSave).toBe('지금은 취향을 저장할 수 없어요');
  });

  it('기다리는 동안 바꿨으면: 늦게 읽힌 저장된 취향으로 바꾸고 안내', async () => {
    const m = storage('manual', FILE);
    const k = new PrefsKeeper(m.s);
    k.start();
    await vi.advanceTimersByTimeAsync(PREFS_READ_TIMEOUT_MS);
    k.update((p) => addDisliked(p, 'rose'));
    expect(k.notice).toBeNull();
    m.finish(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(k.stored.disliked).toEqual(['patchouli']);
    expect(k.notice).toBe('lateLoaded');
    k.dismissNotice();
    expect(k.notice).toBeNull();
  });

  it('시간 제한 전(읽는 중)에 바꿨어도 같다', async () => {
    const m = storage('manual', FILE);
    const k = new PrefsKeeper(m.s);
    k.start();
    k.update((p) => addDisliked(p, 'rose'));
    m.finish(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(k.stored.disliked).toEqual(['patchouli']);
    expect(k.notice).toBe('lateLoaded');
  });

  it('기다리는 동안 바꾼 게 없으면 문구 없이 조용히', async () => {
    const m = storage('manual', FILE);
    const k = new PrefsKeeper(m.s);
    k.start();
    await vi.advanceTimersByTimeAsync(PREFS_READ_TIMEOUT_MS);
    m.finish(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(k.stored.disliked).toEqual(['patchouli']);
    expect(k.notice).toBeNull();
  });

  it('바꿨다가 원래대로 되돌려도(바꾼 적 있음) 안내한다', async () => {
    const m = storage('manual', null);
    const k = new PrefsKeeper(m.s);
    k.start();
    await vi.advanceTimersByTimeAsync(PREFS_READ_TIMEOUT_MS);
    k.update((p) => addDisliked(p, 'rose'));
    k.update(() => ({ disliked: [], preferred: [] }));
    m.finish(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(k.notice).toBe('lateLoaded');
  });
});

describe('읽기가 끝내 실패하면 저장할 수 없다는 안내를 한 번', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('실패 뒤 첫 변경에 안내, 닫은 뒤 또 바꿔도 다시 띄우지 않음', async () => {
    const m = storage('fail-manual', null);
    const k = new PrefsKeeper(m.s);
    k.start();
    m.finish(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(k.notice).toBeNull(); // 바꾸기 전에는 조용히
    k.update((p) => addDisliked(p, 'rose'));
    expect(k.notice).toBe('cannotSave');
    k.dismissNotice();
    k.update((p) => addDisliked(p, 'lemon'));
    expect(k.notice).toBeNull();
    await k.flush();
    expect(m.setItem).not.toHaveBeenCalled();
  });

  it('시간 초과 중에 바꿨는데 그 뒤 읽기가 실패하면 실패한 그때 안내', async () => {
    const m = storage('fail-manual', null);
    const k = new PrefsKeeper(m.s);
    k.start();
    await vi.advanceTimersByTimeAsync(PREFS_READ_TIMEOUT_MS);
    k.update((p) => addDisliked(p, 'rose'));
    expect(k.notice).toBeNull(); // 아직 읽는 중 — 실패인지 모름
    m.finish(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(k.notice).toBe('cannotSave');
    expect(k.stored.disliked).toEqual(['rose']); // 이번 실행에는 남음
  });

  it('안내가 바뀌면 구독자에게 알린다', async () => {
    const m = storage('fail-manual', null);
    const k = new PrefsKeeper(m.s);
    const fn = vi.fn();
    k.start();
    m.finish(false);
    await vi.advanceTimersByTimeAsync(0);
    k.subscribe(fn);
    k.update((p) => addDisliked(p, 'rose'));
    fn.mockClear();
    k.dismissNotice();
    expect(fn).toHaveBeenCalled();
  });
});
