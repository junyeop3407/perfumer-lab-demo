import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Draft } from '../../src/blend/blendDraft';
import { DRAFT_KEY } from '../../src/blend/draftStore';
import { BlendsKeeper } from '../../src/library/blendsKeeper';
import {
  BLEND_LIMIT,
  BLEND_NAME_MAX,
  BLENDS_BACKUP_KEY,
  BLENDS_KEY,
  autoName,
  cleanName,
  findSame,
  missingCount,
  nameLength,
  nameProblem,
  parseBlends,
  sameNotes,
  serializeBlends,
  type SavedBlend,
} from '../../src/library/blendsStore';
import type { DraftStorage } from '../../src/blend/draftStore';
import { S } from '../../src/strings.ko';

/**
 * 5-6b 조합 저장·보관함 (2026-11-19 담당자 OK, docs/plan_5_6_draft.md). 회귀 테스트 — 승인 목록 아님(승인은 D1d·D2d).
 * 키 perfumer-lab.v1.blends(+ .backup 한 개), 100개까지, 같은 조합 = 층마다 노트 집합이 같음(순서·강도·계열 무시, 빈 층끼리 같음),
 * 이름 1~40자(글자 = 유니코드 코드 포인트, 서버 Library.name과 같은 세기), 비우면 "조합 N".
 */

type N = [string, 'top' | 'middle' | 'base', 'weak' | 'medium' | 'strong'];
const d = (...notes: N[]): Draft => ({ families: ['citrus'], notes: notes.map(([noteKey, layer, level]) => ({ noteKey, layer, level })) });
const A3 = d(['lemon', 'top', 'strong'], ['rose', 'middle', 'medium'], ['sandalwood', 'base', 'weak']);

function memStorage(init: Record<string, string> = {}, opts: { read?: 'fail'; failSet?: (k: string) => boolean } = {}) {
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
      data.delete(k);
    }),
  };
  return { storage, data, log };
}
const savedItems = (data: Map<string, string>): SavedBlend[] => JSON.parse(data.get(BLENDS_KEY) ?? '{"items":[]}').items;

async function started(storage: DraftStorage) {
  const k = new BlendsKeeper(storage);
  k.start();
  await k.whenSettled();
  return k;
}

function blendsFile(n: number): string {
  const items: SavedBlend[] = Array.from({ length: n }, (_, i) => ({
    id: `b${i}`,
    name: `조합 ${i + 1}`,
    families: ['citrus'],
    notes: [{ noteKey: `note-${i}`, layer: 'top', level: 'medium' }],
    createdAt: '2026-11-19T00:00:00.000Z',
    updatedAt: '2026-11-19T00:00:00.000Z',
  }));
  return serializeBlends(items);
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('키·한도', () => {
  it('앱 이름·형식 버전이 붙은 키, 백업 한 개, 100개·40자', () => {
    expect(BLENDS_KEY).toBe('perfumer-lab.v1.blends');
    expect(BLENDS_BACKUP_KEY).toBe('perfumer-lab.v1.blends.backup');
    expect(BLEND_LIMIT).toBe(100);
    expect(BLEND_NAME_MAX).toBe(40);
  });
});

describe('읽기(parseBlends)', () => {
  it('없음·빈 글자 → 빈 보관함', () => {
    for (const raw of [null, '', '  ']) expect(parseBlends(raw)).toEqual({ status: 'empty', items: [] });
  });

  it('깨짐·모양 틀림 → corrupt', () => {
    const one = (o: object) => JSON.stringify({ v: 1, items: [{ id: 'a', name: 'x', families: [], notes: [], createdAt: 't', updatedAt: 't', ...o }] });
    for (const raw of ['{x', 'null', '[]', JSON.stringify({ v: 1 }), JSON.stringify({ v: 1, items: 'x' }), one({ id: 3 }), one({ name: '' }),
      one({ name: '   ' }), one({ name: 'x'.repeat(41) }),
      JSON.stringify({ v: 1, items: [{ id: 'a', name: 'x', families: [], notes: [], createdAt: 't', updatedAt: 't' }, { id: 'a', name: 'y', families: [], notes: [], createdAt: 't', updatedAt: 't' }] }), one({ notes: [{ noteKey: 'lemon', layer: 'heart', level: 'medium' }] }), one({ families: 'citrus' })]) {
      expect(parseBlends(raw).status, raw).toBe('corrupt');
    }
  });

  it('모르는 버전 → unknownVersion', () => {
    expect(parseBlends(JSON.stringify({ v: 2, items: [] })).status).toBe('unknownVersion');
  });

  it('정상 파일 왕복', () => {
    const raw = blendsFile(3);
    const r = parseBlends(raw);
    expect(r.status).toBe('ok');
    expect(r.items.map((b) => b.name)).toEqual(['조합 1', '조합 2', '조합 3']);
    expect(JSON.parse(serializeBlends(r.items)).v).toBe(1);
  });
});

describe('이름', () => {
  it('빈 이름·공백만·보이지 않는 글자만 → 비어 있음(자동 이름 "조합 N")', () => {
    for (const raw of ['', '   ', '​​', '　', ' \t ']) {
      expect(cleanName(raw), JSON.stringify(raw)).toBe('');
      expect(nameProblem(raw)).toBeNull();
    }
    expect(autoName(['조합 1', '조합 2', '조합 3'])).toBe('조합 4');
    expect(autoName(['조합 1', '조합 3', '봄'])).toBe('조합 2');
  });

  it('1글자·40글자는 되고 41글자는 안 됨', () => {
    expect(nameProblem('봄')).toBeNull();
    expect(nameProblem('가'.repeat(40))).toBeNull();
    expect(nameProblem('가'.repeat(41))).toBe('tooLong');
  });

  it('글자 수는 코드 포인트로(이모지 하나 = 1글자, 서버와 같음)', () => {
    expect(nameLength('🌸')).toBe(1);
    expect(nameProblem('🌸'.repeat(40))).toBeNull();
    expect(nameProblem('🌸'.repeat(41))).toBe('tooLong');
  });

  it('아랍어(오른쪽→왼쪽)·한영 섞임은 그대로', () => {
    expect(cleanName('  عطر الورد  ')).toBe('عطر الورد');
    expect(cleanName('봄 Spring 산책')).toBe('봄 Spring 산책');
  });

  it('줄바꿈·제어 글자는 띄어쓰기로(붙여 넣기)', () => {
    expect(cleanName('봄\n산책\t')).toBe('봄 산책');
  });
});

describe('같은 조합', () => {
  it('층마다 노트 집합이 같으면 같음(순서·강도·계열 무시)', () => {
    const b = d(['sandalwood', 'base', 'medium'], ['rose', 'middle', 'strong'], ['lemon', 'top', 'weak']);
    expect(sameNotes(A3.notes, { ...b, families: ['woody'] }.notes)).toBe(true);
  });

  it('빈 층끼리는 같고, 한쪽만 비면 다름', () => {
    expect(sameNotes(d(['lemon', 'top', 'medium']).notes, d(['lemon', 'top', 'strong']).notes)).toBe(true);
    expect(sameNotes(d(['lemon', 'top', 'medium']).notes, d(['lemon', 'top', 'medium'], ['rose', 'middle', 'medium']).notes)).toBe(false);
  });

  it('같은 노트라도 층이 다르면 다름', () => {
    expect(sameNotes(d(['lemon', 'top', 'medium']).notes, d(['lemon', 'base', 'medium']).notes)).toBe(false);
  });

  it('findSame: 강도만 다르면 levelsDiffer', () => {
    const items = parseBlends(serializeBlends([{ id: 'x', name: '봄', families: [], notes: A3.notes, createdAt: 't', updatedAt: 't' }])).items;
    expect(findSame(items, A3.notes)).toEqual({ item: items[0], levelsDiffer: false });
    const stronger = A3.notes.map((n) => ({ ...n, level: 'strong' as const }));
    expect(findSame(items, stronger)?.levelsDiffer).toBe(true);
    expect(findSame(items, d(['lemon', 'top', 'medium']).notes)).toBeNull();
  });
});

describe('지금 카탈로그에 없는 노트', () => {
  it('개수만 센다(파일은 그대로)', () => {
    const b: SavedBlend = { id: 'x', name: '옛', families: [], notes: d(['lemon', 'top', 'medium'], ['gone', 'base', 'weak']).notes, createdAt: 't', updatedAt: 't' };
    expect(missingCount(b, new Set(['lemon']))).toBe(1);
    expect(missingCount(b, undefined)).toBe(0);
  });
});

describe('보관함(BlendsKeeper)', () => {
  it('첫 실행 → 빈 보관함, 아무것도 안 씀', async () => {
    const m = memStorage();
    const k = await started(m.storage);
    expect(k.ready).toBe(true);
    expect(k.items).toEqual([]);
    expect(m.storage.setItem).not.toHaveBeenCalled();
  });

  it('저장하면 바로 기기에 쓰고, 이름을 비우면 "조합 N"', async () => {
    const m = memStorage();
    const k = await started(m.storage);
    const r = k.add('  ', A3);
    expect(r).toMatchObject({ ok: true });
    await k.flush();
    expect(savedItems(m.data).map((b) => b.name)).toEqual(['조합 1']);
    expect(savedItems(m.data)[0].notes).toHaveLength(3);
  });

  it('41글자 이름은 저장하지 않음', async () => {
    const m = memStorage();
    const k = await started(m.storage);
    expect(k.add('가'.repeat(41), A3)).toEqual({ ok: false, reason: 'tooLong' });
    await k.flush();
    expect(m.storage.setItem).not.toHaveBeenCalled();
  });

  it('100번째는 저장, 101번째는 안내만 하고 아무것도 지우지 않음', async () => {
    const m = memStorage({ [BLENDS_KEY]: blendsFile(99) });
    const k = await started(m.storage);
    expect(k.add('백 번째', A3)).toMatchObject({ ok: true });
    await k.flush();
    expect(savedItems(m.data)).toHaveLength(100);
    const before = m.data.get(BLENDS_KEY);
    expect(k.add('백한 번째', d(['rose', 'middle', 'medium']))).toEqual({ ok: false, reason: 'limit' });
    expect(k.check(d(['rose', 'middle', 'medium']))).toEqual({ reason: 'limit' });
    await k.flush();
    expect(m.data.get(BLENDS_KEY)).toBe(before);
    expect(k.items).toHaveLength(100);
  });

  it('같은 조합은 새로 만들지 않음(강도만 다르면 levelsDiffer), 강도로 바꾸기', async () => {
    const m = memStorage();
    const k = await started(m.storage);
    const first = k.add('봄', A3);
    if (!first.ok) throw new Error('저장 실패');
    const again = k.add('또', d(['rose', 'middle', 'medium'], ['lemon', 'top', 'strong'], ['sandalwood', 'base', 'weak']));
    expect(again).toEqual({ ok: false, reason: 'duplicate', item: first.item, levelsDiffer: false });
    const stronger: Draft = { ...A3, notes: A3.notes.map((n) => ({ ...n, level: 'strong' as const })) };
    expect(k.check(stronger)).toEqual({ reason: 'duplicate', item: first.item, levelsDiffer: true });
    k.updateLevels(first.item.id, stronger);
    await k.flush();
    expect(savedItems(m.data)).toHaveLength(1);
    expect(savedItems(m.data)[0].notes.every((n) => n.level === 'strong')).toBe(true);
  });

  it('이름 바꾸기·지우기', async () => {
    const m = memStorage({ [BLENDS_KEY]: blendsFile(2) });
    const k = await started(m.storage);
    expect(k.rename('b0', '새 이름')).toBe('ok');
    expect(k.rename('b0', '가'.repeat(41))).toBe('tooLong');
    expect(k.rename('b0', '   ')).toBe('empty');
    k.remove('b1');
    await k.flush();
    expect(savedItems(m.data).map((b) => b.name)).toEqual(['새 이름']);
  });

  it('깨진 파일 → 빈 보관함 + 안내 한 번, 처음 쓰기 전에 원본 백업(백업 실패면 안 덮어씀)', async () => {
    const m = memStorage({ [BLENDS_KEY]: '{broken' });
    const k = await started(m.storage);
    expect(k.items).toEqual([]);
    expect(k.notice).toBe('restoreFailed');
    expect(m.storage.setItem).not.toHaveBeenCalled();
    k.add('봄', A3);
    await k.flush();
    expect(m.data.get(BLENDS_BACKUP_KEY)).toBe('{broken');
    expect(savedItems(m.data)).toHaveLength(1);

    const m2 = memStorage({ [BLENDS_KEY]: '{broken' }, { failSet: (key) => key === BLENDS_BACKUP_KEY });
    const k2 = await started(m2.storage);
    k2.add('봄', A3);
    await k2.flush();
    expect(m2.data.get(BLENDS_KEY)).toBe('{broken');
  });

  it('모르는 버전도 백업 후 빈 보관함', async () => {
    const raw = JSON.stringify({ v: 5, items: [] });
    const m = memStorage({ [BLENDS_KEY]: raw });
    const k = await started(m.storage);
    expect(k.notice).toBe('restoreFailed');
    k.add('봄', A3);
    await k.flush();
    expect(m.data.get(BLENDS_BACKUP_KEY)).toBe(raw);
  });

  it('저장 실패 → 안내 한 번, 목록에는 남고 앱은 계속', async () => {
    const m = memStorage({}, { failSet: () => true });
    const k = await started(m.storage);
    k.add('봄', A3);
    await k.flush();
    expect(k.notice).toBe('cannotSave');
    expect(k.items).toHaveLength(1);
    k.dismissNotice();
    k.add('여름', d(['rose', 'middle', 'medium']));
    await k.flush();
    expect(k.notice).toBeNull();
    expect(k.items).toHaveLength(2);
  });

  it('읽기 실패 → 이번 실행엔 쓰지 않음(진짜 보관함을 지키려고), 저장하면 안내 한 번', async () => {
    const m = memStorage({ [BLENDS_KEY]: blendsFile(1) }, { read: 'fail' });
    const k = await started(m.storage);
    k.add('봄', A3);
    await k.flush();
    expect(m.storage.setItem).not.toHaveBeenCalled();
    expect(k.notice).toBe('cannotSave');
  });

  it('읽기가 끝나기 전에는 저장·바꾸기를 받지 않는다(중복·100개 검사를 건너뛰거나 되살아나는 일 없게, QA 리뷰 중간)', async () => {
    const m = memStorage({ [BLENDS_KEY]: blendsFile(2) });
    const get = m.storage.getItem;
    let release: () => void = () => undefined;
    m.storage.getItem = (key) => new Promise((res) => (release = () => void get(key).then(res)));
    const k = new BlendsKeeper(m.storage);
    k.start();
    expect(k.check(A3)).toEqual({ reason: 'loading' });
    expect(k.add('먼저', A3)).toEqual({ ok: false, reason: 'loading' });
    k.remove('b0');
    expect(k.rename('b0', '새')).toBe('loading');
    release();
    await k.whenSettled();
    await k.flush();
    expect(k.items.map((b) => b.name)).toEqual(['조합 1', '조합 2']);
    expect(m.storage.setItem).not.toHaveBeenCalled();
  });

  it('자동 이름은 비어 있는 가장 작은 번호(지운 뒤 겹치지 않게)', async () => {
    const m = memStorage({ [BLENDS_KEY]: blendsFile(3) });
    const k = await started(m.storage);
    k.remove('b1'); // "조합 2" 지움 → 남은 "조합 1"·"조합 3"
    const r = k.add('', A3);
    expect(r.ok && r.item.name).toBe('조합 2');
    const r2 = k.add('', d(['rose', 'middle', 'medium']));
    expect(r2.ok && r2.item.name).toBe('조합 4');
  });

  it('기기에 남길 수 있는지(canPersist): 읽기 실패·저장 실패 뒤에는 false', async () => {
    const ok = await started(memStorage().storage);
    expect(ok.canPersist).toBe(true);
    const bad = await started(memStorage({}, { read: 'fail' }).storage);
    expect(bad.canPersist).toBe(false);
    const full = memStorage({}, { failSet: () => true });
    const k = await started(full.storage);
    k.add('봄', A3);
    await k.flush();
    expect(k.canPersist).toBe(false);
  });

  it('보관함 키와 백업 말고는 건드리지 않음(만들던 조합 초안·scent.* 옛 키·다른 프로젝트)', async () => {
    const others = { [DRAFT_KEY]: '{"v":1,"draft":{"families":[],"notes":[]}}', 'scent.prefs': '{"v":1}', blends: 'other', 'other.v1.blends': 'x' };
    const m = memStorage({ ...others, [BLENDS_KEY]: '{broken' });
    const k = await started(m.storage);
    const r = k.add('봄', A3);
    if (r.ok) k.rename(r.item.id, '여름');
    k.remove(r.ok ? r.item.id : '');
    await k.flush();
    for (const [key, v] of Object.entries(others)) expect(m.data.get(key)).toBe(v);
    expect([...new Set(m.log.map((l) => l.split(' ')[1]))].sort()).toEqual([BLENDS_BACKUP_KEY, BLENDS_KEY].sort());
  });

  it('안내 문구', () => {
    expect(S.libraryRestoreFailed).toBe('저장된 보관함을 불러오지 못했어요. 원본은 기기에 따로 보관했어요.');
    expect(S.libraryCannotSave).toBe('지금은 기기에 저장할 수 없어요. 앱을 닫으면 저장한 조합이 사라져요.');
    expect(S.blendDuplicate('봄')).toBe("이미 '봄'(으)로 저장돼 있어요");
    expect(S.blendLimit).toBe('조합은 100개까지 저장돼요. 보관함에서 지운 뒤 다시 저장해 주세요.');
    expect(S.blendNameTooLong).toBe('이름은 40자까지 쓸 수 있어요');
  });
});
