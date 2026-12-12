import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Draft } from '../../src/blend/blendDraft';
import { DraftKeeper } from '../../src/blend/draftKeeper';
import {
  DRAFT_BACKUP_KEY,
  DRAFT_KEY,
  DRAFT_SAVE_DELAY_MS,
  parseDraft,
  serializeDraft,
  visibleDraft,
  withHidden,
  type DraftStorage,
  type StoredDraft,
} from '../../src/blend/draftStore';
import { S } from '../../src/strings.ko';
import { fixtureCatalog } from './testCatalogs';

/**
 * 5-6a 만들던 조합 자동 저장 (2026-11-19 담당자 OK, docs/plan_5_6_draft.md). 회귀 테스트 — 승인 목록 아님(승인은 E1).
 * 키 perfumer-lab.v1.draft(GitHub Pages 같은 출처의 다른 저장소와 안 겹치게), 노트 0개면 키 삭제, 0.3초 모아 쓰기 + 뒤로 갈 때 바로,
 * 깨짐·빈 값·모르는 버전 → 빈 상태 + 처음 덮어쓰기 전 .backup 한 개, 저장 실패 → 안내 한 번, 카탈로그에 없는 노트는 화면·계산에서만 뺌.
 */

const catalog = fixtureCatalog();
const visibleKeys = new Set(catalog.notes.filter((n) => n.tier !== 'hidden').map((n) => n.key));
const hiddenKey = catalog.notes.find((n) => n.tier === 'hidden')?.key;

function memStorage(init: Record<string, string> = {}, opts: { read?: 'fail'; failSet?: (k: string) => boolean; failRemove?: boolean } = {}) {
  const data = new Map(Object.entries(init));
  const log: string[] = [];
  const storage: DraftStorage = {
    getItem: async (k) => {
      log.push(`get ${k}`);
      if (opts.read === 'fail') throw new Error('읽기 실패');
      return data.get(k) ?? null;
    },
    setItem: vi.fn(async (k: string, v: string) => {
      log.push(`set ${k}`);
      if (opts.failSet?.(k)) throw new Error('QuotaExceededError');
      data.set(k, v);
    }),
    removeItem: vi.fn(async (k: string) => {
      log.push(`remove ${k}`);
      if (opts.failRemove) throw new Error('지우기 실패');
      data.delete(k);
    }),
  };
  return { storage, data, log };
}

const d = (...notes: [string, Draft['notes'][number]['layer'], Draft['notes'][number]['level']][]): Draft => ({
  families: ['citrus'],
  notes: notes.map(([noteKey, layer, level]) => ({ noteKey, layer, level })),
});
const st = (draft: Draft, nextLevel: StoredDraft['nextLevel'] = 'medium'): StoredDraft => ({ draft, nextLevel });
const fileOf = (o: object) => JSON.stringify({ v: 1, ...o });
const savedDraft = (data: Map<string, string>) => JSON.parse(data.get(DRAFT_KEY) ?? 'null');

async function started(storage: DraftStorage) {
  const k = new DraftKeeper(storage);
  k.start();
  await k.whenSettled();
  return k;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('키 이름', () => {
  it('앱 이름과 형식 버전이 붙은 키, 백업은 키 + .backup', () => {
    expect(DRAFT_KEY).toBe('perfumer-lab.v1.draft');
    expect(DRAFT_BACKUP_KEY).toBe('perfumer-lab.v1.draft.backup');
    expect(DRAFT_SAVE_DELAY_MS).toBe(300);
  });
});

describe('읽기(parseDraft)', () => {
  it('없음·빈 글자·공백 → 빈 상태(안내 없음)', () => {
    for (const raw of [null, '', '   ']) expect(parseDraft(raw).status).toBe('empty');
    expect(parseDraft(null).stored.draft.notes).toEqual([]);
  });

  it('깨진 JSON·모양이 틀림 → corrupt, 빈 상태', () => {
    const bad = [
      '{not json',
      'null',
      '[]',
      '"text"',
      fileOf({}),
      fileOf({ draft: { families: ['citrus'], notes: 'x' } }),
      fileOf({ draft: { families: ['citrus'], notes: [{ noteKey: 'lemon', layer: 'heart', level: 'medium' }] } }),
      fileOf({ draft: { families: ['citrus'], notes: [{ noteKey: 'lemon', layer: 'top', level: 'max' }] } }),
      fileOf({ draft: { families: ['citrus'], notes: [{ noteKey: 7, layer: 'top', level: 'medium' }] } }),
      fileOf({ draft: { families: 'citrus', notes: [] } }),
      fileOf({ draft: { families: ['citrus'], notes: [] }, nextLevel: 'loud' }),
    ];
    for (const raw of bad) {
      const r = parseDraft(raw);
      expect(r.status, raw).toBe('corrupt');
      expect(r.stored.draft.notes).toEqual([]);
    }
  });

  it('모르는 버전 → unknownVersion, 빈 상태', () => {
    const r = parseDraft(JSON.stringify({ v: 2, draft: { families: [], notes: [] } }));
    expect(r.status).toBe('unknownVersion');
    expect(r.stored.draft.notes).toEqual([]);
  });

  it('정상 파일은 그대로, 저장 형식과 왕복', () => {
    const s = st(d(['lemon', 'top', 'strong'], ['rose', 'middle', 'medium']), 'strong');
    const r = parseDraft(serializeDraft(s));
    expect(r.status).toBe('ok');
    expect(r.stored).toEqual(s);
    expect(JSON.parse(serializeDraft(s)).v).toBe(1);
  });

  it('같은 노트가 여러 층에 있으면(엔진이 거부하는 꼴) 처음 것만 남긴다', () => {
    const r = parseDraft(fileOf({ draft: d(['lemon', 'top', 'strong'], ['lemon', 'base', 'weak'], ['rose', 'middle', 'medium']), nextLevel: 'medium' }));
    expect(r.status).toBe('ok');
    expect(r.stored.draft.notes.map((n) => `${n.noteKey}/${n.layer}`)).toEqual(['lemon/top', 'rose/middle']);
  });
});

describe('카탈로그에 없는 노트·최대치(visibleDraft · withHidden)', () => {
  it('지금 카탈로그에 없거나 숨김 노트는 화면·계산에서만 뺀다', () => {
    const notes: [string, 'top' | 'middle' | 'base', 'medium'][] = [['lemon', 'top', 'medium'], ['no-such-note', 'top', 'medium']];
    if (hiddenKey) notes.push([hiddenKey, 'base', 'medium']);
    const v = visibleDraft(d(...notes), visibleKeys);
    expect(v.notes.map((n) => n.noteKey)).toEqual(['lemon']);
  });

  it('층마다 3개까지만 보인다(파일에 더 있어도)', () => {
    const top = [...visibleKeys].slice(0, 5).map((k) => [k, 'top', 'medium'] as [string, 'top', 'medium']);
    expect(visibleDraft(d(...top), visibleKeys).notes).toHaveLength(3);
  });

  it('보이는 조합을 바꿔 저장해도 카탈로그에 없던 노트는 파일에 그대로 남는다', () => {
    const before = d(['lemon', 'top', 'medium'], ['no-such-note', 'base', 'weak']);
    const edited = d(['lemon', 'top', 'strong'], ['rose', 'middle', 'medium']);
    const merged = withHidden(edited, before, visibleKeys);
    expect(merged.notes.map((n) => n.noteKey).sort()).toEqual(['lemon', 'no-such-note', 'rose']);
    expect(merged.notes.find((n) => n.noteKey === 'lemon')?.level).toBe('strong');
  });

  it('편집한 조합에 숨은 노트와 같은 key가 있으면 편집한 쪽 하나만', () => {
    const before = d(['no-such-note', 'base', 'weak'], ['lemon', 'top', 'medium']);
    const edited = d(['lemon', 'top', 'strong'], ['no-such-note', 'middle', 'strong']);
    const merged = withHidden(edited, before, visibleKeys);
    expect(merged.notes.filter((n) => n.noteKey === 'no-such-note')).toEqual([{ noteKey: 'no-such-note', layer: 'middle', level: 'strong' }]);
  });

  it('카탈로그를 아직 모르면(준비 전) 걸러 내지 않고 그대로', () => {
    const draft = d(['lemon', 'top', 'medium'], ['no-such-note', 'base', 'weak']);
    expect(visibleDraft(draft, undefined)).toBe(draft);
    expect(withHidden(draft, draft, undefined)).toBe(draft);
  });

  it('보이는 노트가 0개가 되면(새 조합 포함) 숨은 노트도 함께 버린다', () => {
    const before = d(['lemon', 'top', 'medium'], ['no-such-note', 'base', 'weak']);
    expect(withHidden(d(), before, visibleKeys).notes).toEqual([]);
  });
});

describe('저장(DraftKeeper)', () => {
  it('첫 실행(키 없음) → 준비됨, 노트 0개, 안내 없음, 아무것도 쓰지 않음', async () => {
    const m = memStorage();
    const k = await started(m.storage);
    expect(k.ready).toBe(true);
    expect(k.stored.draft.notes).toEqual([]);
    expect(k.notice).toBeNull();
    expect(m.storage.setItem).not.toHaveBeenCalled();
  });

  it('저장된 초안을 읽어 온다', async () => {
    const s = st(d(['lemon', 'top', 'strong']), 'strong');
    const m = memStorage({ [DRAFT_KEY]: serializeDraft(s) });
    const k = await started(m.storage);
    expect(k.stored).toEqual(s);
  });

  it('0.3초 안에 연달아 바꾸면 마지막 값만 한 번 저장', async () => {
    const m = memStorage();
    const k = await started(m.storage);
    k.set(st(d(['lemon', 'top', 'weak'])));
    k.set(st(d(['lemon', 'top', 'medium'])));
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS - 50);
    k.set(st(d(['lemon', 'top', 'strong'], ['rose', 'middle', 'medium'])));
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS - 1);
    expect(m.storage.setItem).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await k.flush();
    expect(m.storage.setItem).toHaveBeenCalledTimes(1);
    expect(savedDraft(m.data).draft.notes).toHaveLength(2);
    expect(savedDraft(m.data).draft.notes[0].level).toBe('strong');
  });

  it('앱이 뒤로 갈 때(flushNow) 기다리지 않고 바로 저장, 그 뒤 타이머로 또 쓰지 않음', async () => {
    const m = memStorage();
    const k = await started(m.storage);
    k.set(st(d(['lemon', 'top', 'strong'])));
    await k.flushNow();
    expect(m.storage.setItem).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS * 2);
    await k.flush();
    expect(m.storage.setItem).toHaveBeenCalledTimes(1);
  });

  it('노트 0개가 되면 저장하지 않고 키를 지운다(홈에 이어 하기 없음)', async () => {
    const m = memStorage({ [DRAFT_KEY]: serializeDraft(st(d(['lemon', 'top', 'strong']))) });
    const k = await started(m.storage);
    k.set(st({ families: ['citrus'], notes: [] }));
    await k.flushNow();
    expect(m.data.has(DRAFT_KEY)).toBe(false);
    expect(m.storage.setItem).not.toHaveBeenCalled();
  });

  it('깨진 파일 → 빈 상태 + 안내 한 번, 처음 덮어쓰기 전에 원본을 백업(1개)', async () => {
    const m = memStorage({ [DRAFT_KEY]: '{broken', [DRAFT_BACKUP_KEY]: '옛 백업' });
    const k = await started(m.storage);
    expect(k.stored.draft.notes).toEqual([]);
    expect(k.notice).toBe('restoreFailed');
    expect(m.storage.setItem).not.toHaveBeenCalled(); // 바꾸기 전에는 아무것도 안 씀
    k.set(st(d(['lemon', 'top', 'strong'])));
    await k.flushNow();
    expect(m.data.get(DRAFT_BACKUP_KEY)).toBe('{broken');
    expect(savedDraft(m.data).draft.notes).toHaveLength(1);
    k.dismissNotice();
    expect(k.notice).toBeNull();
  });

  it('모르는 버전 → 빈 상태 + 백업 뒤 덮어씀', async () => {
    const raw = JSON.stringify({ v: 9, future: true });
    const m = memStorage({ [DRAFT_KEY]: raw });
    const k = await started(m.storage);
    expect(k.notice).toBe('restoreFailed');
    k.set(st(d(['rose', 'middle', 'medium'])));
    await k.flushNow();
    expect(m.data.get(DRAFT_BACKUP_KEY)).toBe(raw);
  });

  it('백업이 실패하면 원래 키를 덮어쓰지 않는다', async () => {
    const m = memStorage({ [DRAFT_KEY]: '{broken' }, { failSet: (key) => key === DRAFT_BACKUP_KEY });
    const k = await started(m.storage);
    k.set(st(d(['lemon', 'top', 'strong'])));
    await k.flushNow();
    expect(m.data.get(DRAFT_KEY)).toBe('{broken');
  });

  it('깨진 파일인데 노트 0개로 바꾸면(새 조합) 백업한 뒤 지운다', async () => {
    const m = memStorage({ [DRAFT_KEY]: '{broken' });
    const k = await started(m.storage);
    k.set(st({ families: [], notes: [] }));
    await k.flushNow();
    expect(m.data.get(DRAFT_BACKUP_KEY)).toBe('{broken');
    expect(m.data.has(DRAFT_KEY)).toBe(false);
  });

  it('저장 실패(시크릿 창·저장공간 가득) → 안내 한 번, 계속 동작하고 다음 변경 때 다시 시도', async () => {
    let full = true;
    const m = memStorage({}, { failSet: () => full });
    const k = await started(m.storage);
    k.set(st(d(['lemon', 'top', 'strong'])));
    await k.flushNow();
    expect(k.notice).toBe('cannotSave');
    expect(k.stored.draft.notes).toHaveLength(1); // 메모리에는 남음
    k.dismissNotice();
    k.set(st(d(['lemon', 'top', 'weak'])));
    await k.flushNow();
    expect(k.notice).toBeNull(); // 한 번만
    full = false;
    k.set(st(d(['lemon', 'top', 'medium'])));
    await k.flushNow();
    expect(savedDraft(m.data).draft.notes[0].level).toBe('medium');
  });

  it('지우기 실패도 안내 한 번', async () => {
    const m = memStorage({ [DRAFT_KEY]: serializeDraft(st(d(['lemon', 'top', 'strong']))) }, { failRemove: true });
    const k = await started(m.storage);
    k.set(st({ families: [], notes: [] }));
    await k.flushNow();
    expect(k.notice).toBe('cannotSave');
  });

  it('읽기 자체가 실패하면 덮어쓰지 않는다(진짜 초안을 지키려고) — 바꿀 때 저장 불가 안내 한 번', async () => {
    const m = memStorage({ [DRAFT_KEY]: serializeDraft(st(d(['lemon', 'top', 'strong']))) }, { read: 'fail' });
    const k = await started(m.storage);
    expect(k.ready).toBe(true);
    expect(k.notice).toBeNull();
    k.set(st(d(['rose', 'middle', 'medium'])));
    await k.flushNow();
    expect(m.storage.setItem).not.toHaveBeenCalled();
    expect(m.storage.removeItem).not.toHaveBeenCalled();
    expect(k.notice).toBe('cannotSave');
  });

  it('다른 키(scent.* 옛 키, 다른 프로젝트 키)는 읽지도 쓰지도 않는다', async () => {
    const others = {
      'scent.prefs': '{"v":1}',
      'scent.onboarding': '{"v":1,"seen":true}',
      'scent.draft': 'old',
      draft: 'other project',
      'other-project.v1.draft': 'x',
    };
    const m = memStorage({ ...others, [DRAFT_KEY]: '{broken' });
    const k = await started(m.storage);
    k.set(st(d(['lemon', 'top', 'strong'])));
    await k.flushNow();
    k.set(st({ families: [], notes: [] }));
    await k.flushNow();
    for (const [key, v] of Object.entries(others)) expect(m.data.get(key)).toBe(v);
    const touched = new Set(m.log.map((l) => l.split(' ')[1]));
    expect([...touched].sort()).toEqual([DRAFT_BACKUP_KEY, DRAFT_KEY].sort());
  });

  it('읽기가 끝나기 전에 바꾸면(새 조합 등) 그 값을 지키되, 덮어쓰기 전에 파일 원본을 백업한다', async () => {
    const original = serializeDraft(st(d(['lemon', 'top', 'strong'], ['no-such-note', 'base', 'weak'])));
    let release: () => void = () => undefined;
    const m = memStorage({ [DRAFT_KEY]: original });
    const get = m.storage.getItem;
    m.storage.getItem = (k) => new Promise((res) => (release = () => void get(k).then(res)));
    const k = new DraftKeeper(m.storage);
    k.start();
    k.set(st(d(['rose', 'middle', 'medium'])));
    await k.flushNow(); // 읽기 전에는 쓰지 않는다(진짜 파일을 모르므로)
    expect(m.storage.setItem).not.toHaveBeenCalled();
    release();
    await k.whenSettled();
    expect(k.stored.draft.notes.map((n) => n.noteKey)).toEqual(['rose']);
    await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
    await k.flush();
    expect(m.data.get(DRAFT_BACKUP_KEY)).toBe(original);
    expect(savedDraft(m.data).draft.notes.map((n: { noteKey: string }) => n.noteKey)).toEqual(['rose']);
  });

  it('강도(nextLevel)만 바꿔도 저장된다', async () => {
    const m = memStorage({ [DRAFT_KEY]: serializeDraft(st(d(['lemon', 'top', 'strong']), 'medium')) });
    const k = await started(m.storage);
    k.set({ ...k.stored, nextLevel: 'weak' });
    await k.flushNow();
    expect(savedDraft(m.data).nextLevel).toBe('weak');
  });

  it('저장 중에 또 바꾸고 바로 flushNow → 마지막 값이 남는다', async () => {
    const m = memStorage();
    const set = m.storage.setItem as unknown as (k: string, v: string) => Promise<void>;
    // 저장 하나가 50ms 걸리는 저장소
    m.storage.setItem = vi.fn((key: string, v: string) => new Promise<void>((res) => setTimeout(() => void set(key, v).then(res), 50)));
    const k = await started(m.storage);
    k.set(st(d(['lemon', 'top', 'weak'])));
    void k.flushNow();
    await vi.advanceTimersByTimeAsync(10); // 첫 저장이 진행 중
    k.set(st(d(['lemon', 'top', 'strong'])));
    const second = k.flushNow();
    await vi.advanceTimersByTimeAsync(200);
    await second;
    expect(m.storage.setItem).toHaveBeenCalledTimes(2);
    expect(savedDraft(m.data).draft.notes[0].level).toBe('strong');
  });

  it('안내 문구', () => {
    expect(S.draftRestoreFailed).toBe('만들던 조합을 불러오지 못해 새로 시작해요.');
    expect(S.draftCannotSave).toBe('지금은 기기에 저장할 수 없어요. 앱을 닫으면 만들던 조합이 사라져요.');
  });
});
