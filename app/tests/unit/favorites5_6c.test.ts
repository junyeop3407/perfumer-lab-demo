import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import { describe, expect, it, vi } from 'vitest';

import type { DraftStorage } from '../../src/blend/draftStore';
import { makeDemoFavorites } from '../../src/library/devSeed';
import { FavoritesKeeper } from '../../src/library/favoritesKeeper';
import {
  FAVORITE_LIMIT,
  FAVORITES_BACKUP_KEY,
  FAVORITES_KEY,
  favoritesByRecent,
  missingFavorite,
  parseFavorites,
  serializeFavorites,
  type Favorite,
} from '../../src/library/favoritesStore';

/**
 * 5-6c 찜(기기 저장, 2026-11-20 담당자 OK, docs/plan_5_6_draft.md): perfume-lab.v1.favorites `{"v":1,"items":[{"perfumeKey","addedAt"}]}`.
 * 누를 때마다 켜기/끄기, 300개까지(넘으면 안내만, 몰래 안 지움), 지금 카탈로그에 없는 향수는 파일에 두고 흐리게.
 */
const T0 = new Date('2026-11-20T00:00:00.000Z');
const fav = (perfumeKey: string, addedAt = T0.toISOString()): Favorite => ({ perfumeKey, addedAt });

function mem(init: Record<string, string> = {}, opts: { failRead?: boolean; failWrite?: (k: string) => boolean } = {}) {
  const data = new Map(Object.entries(init));
  const storage: DraftStorage = {
    getItem: async (k) => {
      if (opts.failRead) throw new Error('read');
      return data.get(k) ?? null;
    },
    setItem: vi.fn(async (k: string, v: string) => {
      if (opts.failWrite?.(k)) throw new Error('quota');
      data.set(k, v);
    }),
    removeItem: vi.fn(async (k: string) => void data.delete(k)),
  };
  return { storage, data };
}
const stored = (data: Map<string, string>) => parseFavorites(data.get(FAVORITES_KEY) ?? null).items.map((f) => f.perfumeKey);

async function ready(init: Record<string, string> = {}, opts: Parameters<typeof mem>[1] = {}) {
  const m = mem(init, opts);
  let t = T0.getTime();
  const k = new FavoritesKeeper(m.storage, () => new Date((t += 1000)));
  k.start();
  await k.whenSettled();
  return { k, ...m };
}

describe('parseFavorites', () => {
  it('없음·빈 글자 → 빈 찜(empty)', () => {
    expect(parseFavorites(null)).toEqual({ status: 'empty', items: [] });
    expect(parseFavorites('  ')).toEqual({ status: 'empty', items: [] });
  });
  it('깨진 JSON·모양이 다름 → corrupt, 모르는 버전 → unknownVersion', () => {
    for (const raw of ['{oops', '[]', '{"v":1}', '{"v":1,"items":[{"perfumeKey":""}]}', '{"v":1,"items":[{"perfumeKey":"T001"}]}', `{"v":1,"items":[{"perfumeKey":"${'x'.repeat(201)}","addedAt":"2026-11-20T00:00:00.000Z"}]}`]) {
      expect(parseFavorites(raw).status, raw.slice(0, 40)).toBe('corrupt');
    }
    expect(parseFavorites('{"v":2,"items":[]}').status).toBe('unknownVersion');
  });
  it('정상 → 그대로, 같은 향수가 두 번이면 처음 것만', () => {
    const r = parseFavorites(serializeFavorites([fav('T001'), fav('T002'), fav('T001', '2026-11-21T00:00:00.000Z')]));
    expect(r.status).toBe('ok');
    expect(r.items.map((f) => f.perfumeKey)).toEqual(['T001', 'T002']);
    expect(r.items[0].addedAt).toBe(T0.toISOString());
  });
});

describe('FavoritesKeeper', () => {
  it('누르면 켜지고 다시 누르면 꺼진다 — 기기에 바로 저장', async () => {
    const { k, data } = await ready();
    expect(k.toggle('T001')).toBe('added');
    expect(k.has('T001')).toBe(true);
    await k.flush();
    expect(stored(data)).toEqual(['T001']);
    expect(k.toggle('T001')).toBe('removed');
    expect(k.has('T001')).toBe(false);
    await k.flush();
    expect(stored(data)).toEqual([]);
  });

  it('읽기 전에는 바꾸지 않는다(loading)', async () => {
    const m = mem({ [FAVORITES_KEY]: serializeFavorites([fav('T001')]) });
    const k = new FavoritesKeeper(m.storage);
    expect(k.toggle('T002')).toBe('loading');
    k.start();
    await k.whenSettled();
    expect(k.items.map((f) => f.perfumeKey)).toEqual(['T001']);
  });

  it('300번째는 되고 301번째는 limit — 아무것도 지우지 않음, 찜 풀기는 계속 됨', async () => {
    const full = Array.from({ length: FAVORITE_LIMIT - 1 }, (_, i) => fav(`P${i}`));
    const { k, data } = await ready({ [FAVORITES_KEY]: serializeFavorites(full) });
    expect(k.toggle('T300')).toBe('added');
    expect(k.items).toHaveLength(300);
    expect(k.toggle('T301')).toBe('limit');
    expect(k.items).toHaveLength(300);
    expect(k.has('P0')).toBe(true);
    expect(k.toggle('P0')).toBe('removed');
    expect(k.toggle('T301')).toBe('added');
    await k.flush();
    expect(stored(data)).toHaveLength(300);
  });

  it('지금 카탈로그에 없는 향수도 개수에 세고, 풀 수 있다(파일에서 몰래 안 지움)', async () => {
    const { k, data } = await ready({ [FAVORITES_KEY]: serializeFavorites([fav('gone-1'), fav('T001')]) });
    expect(k.items).toHaveLength(2);
    expect(missingFavorite(k.items[0], new Set(['T001']))).toBe(true);
    expect(missingFavorite(k.items[1], new Set(['T001']))).toBe(false);
    expect(missingFavorite(k.items[0], undefined)).toBe(false); // 카탈로그를 아직 모르면 흐리게 하지 않음
    k.remove('gone-1');
    await k.flush();
    expect(stored(data)).toEqual(['T001']);
  });

  for (const [name, raw] of [['깨진 값', '{broken'], ['모르는 버전', '{"v":9,"items":[]}']] as const) {
    it(`${name} → 빈 찜 + 안내 한 번, 처음 덮어쓰기 전에 원본을 .backup에`, async () => {
      const { k, data } = await ready({ [FAVORITES_KEY]: raw });
      expect(k.items).toEqual([]);
      expect(k.notice).toBe('restoreFailed');
      k.dismissNotice();
      expect(k.notice).toBeNull();
      k.toggle('T001');
      await k.flush();
      expect(data.get(FAVORITES_BACKUP_KEY)).toBe(raw);
      expect(stored(data)).toEqual(['T001']);
      expect(k.notice).toBeNull();
    });
  }

  it('저장 실패 → 안내 한 번(실행당), 이번 실행에는 찜이 남고 앱은 계속 동작', async () => {
    const { k } = await ready({}, { failWrite: (key) => key === FAVORITES_KEY });
    k.toggle('T001');
    await k.flush();
    expect(k.has('T001')).toBe(true);
    expect(k.notice).toBe('cannotSave');
    expect(k.canPersist).toBe(false);
    k.dismissNotice();
    k.toggle('T002');
    await k.flush();
    expect(k.notice).toBeNull(); // 두 번째부터는 다시 안 띄움
    expect(k.has('T002')).toBe(true);
  });

  it('읽기 실패 → 이번 실행에는 쓰지 않음(진짜 찜을 지키려고), 바꾸면 안내 한 번', async () => {
    const { k, storage } = await ready({}, { failRead: true });
    expect(k.ready).toBe(true);
    expect(k.toggle('T001')).toBe('added');
    await k.flush();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(k.notice).toBe('cannotSave');
  });

  it('빠르게 여러 번 바꿔도 저장은 차례대로 — 기기에는 마지막 상태', async () => {
    const { k, data } = await ready();
    k.toggle('T001');
    k.toggle('T002');
    k.toggle('T001');
    await k.flush();
    expect(stored(data)).toEqual(['T002']);
  });

  it('찜 키(perfumer-lab.v1.favorites·.backup) 말고는 쓰지 않는다', async () => {
    const { k, storage } = await ready();
    k.toggle('T001');
    await k.flush();
    const keys = new Set((storage.setItem as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]));
    expect([...keys]).toEqual([FAVORITES_KEY]);
  });
});

describe('favoritesByRecent — 최근 찜한 것이 위', () => {
  it('addedAt 늦은 것부터, 같은 시각이면 목록 뒤쪽이 위, 원래 목록은 그대로', () => {
    const list = [fav('a', '2026-11-02T00:00:00.000Z'), fav('b', '2026-11-05T00:00:00.000Z'), fav('c', '2026-11-05T00:00:00.000Z'), fav('d', '??')];
    expect(favoritesByRecent(list).map((f) => f.perfumeKey)).toEqual(['c', 'b', 'a', 'd']);
    expect(list.map((f) => f.perfumeKey)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('데모(샘플)와 실제 카탈로그의 향수 key가 섞이지 않는다', () => {
  const APP = path.resolve(__dirname, '../..');
  const keys = (file: string) => (JSON.parse(gunzipSync(readFileSync(file)).toString('utf-8')).perfumes as { key: string }[]).map((p) => p.key);
  const SAMPLE = path.join(APP, 'assets/catalog/catalog.sample.json.gz');
  const REAL = path.join(APP, 'assets/catalog/catalog.real.json.gz');

  it('샘플 향수 key는 모두 "sample-"로 시작 → 샘플에서 찜한 것은 실제 카탈로그에서 "없는 향수"(흐리게)로 남고, 반대도 같음', () => {
    const sample = keys(SAMPLE);
    expect(sample.length).toBeGreaterThan(0);
    expect(sample.every((k) => k.startsWith('sample-'))).toBe(true);
    const sampleSet = new Set(sample);
    expect(missingFavorite(fav('Some_Brand:Some_Perfume'), sampleSet)).toBe(true);
  });

  it('실제 카탈로그 key는 "sample-"로 시작하지 않는다', ({ skip }) => {
    skip(!existsSync(REAL), '실제 카탈로그 파일 app/assets/catalog/catalog.real.json.gz 없음(커밋 안 하는 파일 — CATALOG_SOURCE=real npm run catalog:prepare로 만듦)');
    const real = keys(REAL);
    expect(real.some((k) => k.startsWith('sample-'))).toBe(false);
    const realSet = new Set(real);
    expect(keys(SAMPLE).some((k) => realSet.has(k))).toBe(false);
  });

  it('카탈로그를 바꿔도(샘플 → 실제 → 샘플) 찜 파일은 그대로 — 되돌아오면 다시 보인다', async () => {
    const { k, data } = await ready({ [FAVORITES_KEY]: serializeFavorites([fav('sample-001'), fav('Some_Brand:Some_Perfume')]) });
    const sampleSet = new Set(keys(SAMPLE));
    expect(k.items.filter((f) => !missingFavorite(f, sampleSet)).map((f) => f.perfumeKey)).toEqual(['sample-001']);
    // 읽기만으로는 아무것도 쓰지 않는다(다른 카탈로그의 찜을 지우지 않음)
    expect(stored(data)).toEqual(['sample-001', 'Some_Brand:Some_Perfume']);
  });
});

describe('makeDemoFavorites(개발 모드 "가짜 찜 채우기")', () => {
  const KEYS = Array.from({ length: 320 }, (_, i) => `sample-${String(i + 1).padStart(3, '0')}`);
  it('빈 찜 → 300개, 겹침 없음, 지금 카탈로그 향수만', () => {
    const add = makeDemoFavorites([], KEYS, T0);
    expect(add).toHaveLength(FAVORITE_LIMIT);
    expect(new Set(add.map((f) => f.perfumeKey)).size).toBe(300);
    expect(add.every((f) => KEYS.includes(f.perfumeKey))).toBe(true);
    expect(parseFavorites(serializeFavorites(add)).status).toBe('ok');
  });
  it('이미 있는 찜은 그대로 두고 300개까지만, 이미 찜한 향수는 피함', () => {
    const add = makeDemoFavorites([fav('sample-001'), fav('gone')], KEYS, T0);
    expect(add).toHaveLength(298);
    expect(add.some((f) => f.perfumeKey === 'sample-001')).toBe(false);
  });
  it('카탈로그 향수가 모자라면 있는 만큼만', () => {
    expect(makeDemoFavorites([], KEYS.slice(0, 38), T0)).toHaveLength(38);
    expect(makeDemoFavorites(Array.from({ length: 300 }, (_, i) => fav(`x${i}`)), KEYS, T0)).toEqual([]);
  });
});
