import { describe, expect, it, vi } from 'vitest';

import { RecommendationEngine } from '../../src/engine/RecommendationEngine';
import type { BlendNote, Catalog } from '../../src/engine/types';
import {
  addDisliked, EMPTY_PREFS, forCatalog, loadPrefs, savePrefs, type PrefsStorage, MAX_DISLIKED, MAX_PREFERRED, parsePrefs, PREFS_STORAGE_KEY, removeDisliked, serializePrefs, togglePreferred,
} from '../../src/prefs/prefsStore';
import { recsWithPrefs } from '../../src/recs/perfumeView';
import { S } from '../../src/strings.ko';

/** 5-4a 기기 저장 형식 (2026-11-16 담당자 결정): 깨졌을 때만 빈 취향, 나머지는 고쳐서 살림, 모르는 버전은 덮어쓰지 않음 */
const v1 = (o: object) => JSON.stringify({ v: 1, ...o });

describe('취향 파일 읽기', () => {
  it('파일이 없으면 빈 취향', () => {
    expect(parsePrefs(null)).toEqual({ status: 'none', prefs: EMPTY_PREFS });
  });

  it.each([['JSON 아님', '{"v":1,'], ['배열', '[1,2]'], ['숫자', '7'], ['null', 'null'], ['빈 글자', '']])('깨진 파일(%s) → 빈 취향', (_, raw) => {
    expect(parsePrefs(raw)).toEqual({ status: 'corrupt', prefs: EMPTY_PREFS });
  });

  it.each([['v 2', { v: 2, disliked: ['a'] }], ['v 없음', { disliked: ['a'] }], ['v 글자', { v: '1', disliked: ['a'] }]])(
    '모르는 버전(%s) → 빈 취향',
    (_, o) => {
      expect(parsePrefs(JSON.stringify(o))).toEqual({ status: 'unknownVersion', prefs: EMPTY_PREFS });
    },
  );

  it('맞는 파일은 그대로', () => {
    expect(parsePrefs(v1({ disliked: ['patchouli'], preferred: ['floral'] }))).toEqual({
      status: 'ok', prefs: { disliked: ['patchouli'], preferred: ['floral'] },
    });
  });

  it('중복은 지우고 살린다(처음 나온 순서)', () => {
    const r = parsePrefs(v1({ disliked: ['b', 'a', 'b'], preferred: ['floral', 'floral'] }));
    expect(r).toEqual({ status: 'repaired', prefs: { disliked: ['b', 'a'], preferred: ['floral'] } });
  });

  it('key 모양이 이상한 것만 버린다(글자 아님 · 빈 글자 · 앞뒤 공백 · 한글 · 101자)', () => {
    const r = parsePrefs(v1({ disliked: ['ok', 3, null, '', ' sp', 'sp ', '패출리', 'x'.repeat(101), 'x'.repeat(100), 'two words'], preferred: [{}, 'woody'] }));
    expect(r).toEqual({ status: 'repaired', prefs: { disliked: ['ok', 'x'.repeat(100), 'two words'], preferred: ['woody'] } });
  });

  it('목록 칸이 없거나 배열이 아니면 그 칸만 비운다', () => {
    expect(parsePrefs(v1({ preferred: ['floral'] }))).toEqual({ status: 'ok', prefs: { disliked: [], preferred: ['floral'] } });
    expect(parsePrefs(v1({ disliked: 'patchouli', preferred: ['floral'] }))).toEqual({ status: 'repaired', prefs: { disliked: [], preferred: ['floral'] } });
  });

  it(`불호가 ${MAX_DISLIKED}개를 넘으면 앞 ${MAX_DISLIKED}개만`, () => {
    const many = Array.from({ length: 250 }, (_, i) => `n${i}`);
    const r = parsePrefs(v1({ disliked: many, preferred: [] }));
    expect(r.prefs.disliked).toEqual(many.slice(0, MAX_DISLIKED));
    expect(r.status).toBe('repaired');
  });

  it(`선호가 ${MAX_PREFERRED}개를 넘으면 앞 ${MAX_PREFERRED}개만(서버가 10개까지 받아도)`, () => {
    const r = parsePrefs(v1({ disliked: [], preferred: ['f1', 'f2', 'f3', 'f4', 'f5'] }));
    expect(r.prefs.preferred).toEqual(['f1', 'f2', 'f3']);
    expect(r.status).toBe('repaired');
  });

  it('카탈로그에 없는 노트·계열은 버린다(순서 그대로)', () => {
    const p = forCatalog({ disliked: ['gone', 'patchouli', 'rose'], preferred: ['nope', 'floral'] }, new Set(['patchouli', 'rose']), new Set(['floral']));
    expect(p).toEqual({ disliked: ['patchouli', 'rose'], preferred: ['floral'] });
  });

  it('저장 형식에 버전 1이 들어간다', () => {
    expect(JSON.parse(serializePrefs({ disliked: ['a'], preferred: ['f'] }))).toEqual({ v: 1, disliked: ['a'], preferred: ['f'] });
  });
});

describe('기기 저장소', () => {
  const store = (raw: string | null, fail = false) => {
    const setItem = vi.fn(async () => undefined);
    const s: PrefsStorage = {
      getItem: async (k) => {
        if (fail) throw new Error('읽기 실패');
        return k === PREFS_STORAGE_KEY ? raw : null;
      },
      setItem,
    };
    return { s, setItem };
  };

  it('모르는 버전 파일은 읽기만으로는 덮어쓰지 않고, 바꾸면 그때 새로 쓴다', async () => {
    const { s, setItem } = store('{"v":2,"disliked":["a"]}');
    const p = await loadPrefs(s);
    expect(p).toEqual(EMPTY_PREFS);
    expect(setItem).not.toHaveBeenCalled();
    await savePrefs(s, addDisliked(p, 'rose'));
    expect(setItem).toHaveBeenCalledWith(PREFS_STORAGE_KEY, '{"v":1,"disliked":["rose"],"preferred":[]}');
  });

  it('깨진 파일·고친 파일도 읽기만으로는 쓰지 않는다', async () => {
    for (const raw of ['{oops', v1({ disliked: ['a', 'a'] })]) {
      const { s, setItem } = store(raw);
      await loadPrefs(s);
      expect(setItem).not.toHaveBeenCalled();
    }
  });

  it('저장소를 읽지 못하면 빈 취향', async () => {
    expect(await loadPrefs(store(null, true).s)).toEqual(EMPTY_PREFS);
  });
});

describe('취향 바꾸기', () => {
  it(`선호 계열은 ${MAX_PREFERRED}개까지, 4번째는 켜지지 않고 끄기는 된다`, () => {
    let p = EMPTY_PREFS;
    for (const c of ['a', 'b', 'c', 'd']) p = togglePreferred(p, c);
    expect(p.preferred).toEqual(['a', 'b', 'c']);
    expect(togglePreferred(p, 'd')).toBe(p);
    expect(togglePreferred(p, 'b').preferred).toEqual(['a', 'c']);
  });

  it('불호 노트 더하기(중복 안 됨)·빼기', () => {
    let p = addDisliked(EMPTY_PREFS, 'patchouli');
    expect(addDisliked(p, 'patchouli')).toBe(p);
    p = addDisliked(p, 'rose');
    expect(removeDisliked(p, 'patchouli').disliked).toEqual(['rose']);
  });

  it(`불호 노트는 ${MAX_DISLIKED}개에서 더 늘지 않는다`, () => {
    const full = { disliked: Array.from({ length: MAX_DISLIKED }, (_, i) => `n${i}`), preferred: [] };
    expect(addDisliked(full, 'one-more')).toBe(full);
  });
});

describe('추천 화면 표시 (0개 문구)', () => {
  const cat = {
    version: 'test', engineVersion: 8, source: { name: 'test', note: '' },
    families: [{ code: 'f1', nameKo: 'f1', wheelOrder: 1 }],
    accords: [{ key: 'a', nameKo: 'a', family: 'f1' }],
    notes: ['x', 'y'].map((key) => ({ key, nameEn: key, nameKo: key, family: 'f1', df: 1, tier: 'browse', profile: [1], pairings: [], description: '' })),
    perfumes: [{ key: 'p', brand: 'p', name: 'p', year: null, concentration: null, rating: null, ratingCount: 1, accords: ['a'], top: ['x', 'y'], middle: [], base: [], group: 'p' }],
  } as unknown as Catalog;
  const engine = new RecommendationEngine(cat);
  const X: BlendNote[] = [{ noteKey: 'x', layer: 'top', intensity: 1 }];

  it('전부 불호로 빠져 0개면 "불호 노트 때문에" 문구를 쓴다', () => {
    const r = recsWithPrefs(engine, X, { disliked: ['y'], preferred: [] });
    expect(r.recs).toEqual([]);
    expect(r.emptyBecauseDisliked).toBe(true);
    expect(S.recsEmptyDisliked).toContain('불호 노트 때문에');
  });

  it('조합에 넣은 노트를 불호로 정해도 그 향수는 남는다', () => {
    const r = recsWithPrefs(engine, X, { disliked: ['x'], preferred: [] });
    expect(r.recs.map((x) => x.perfumeKey)).toEqual(['p']);
    expect(r.emptyBecauseDisliked).toBe(false);
  });

  it('선호 계열을 고르면 부제 문구가 바뀐다는 표시', () => {
    expect(recsWithPrefs(engine, X, { disliked: [], preferred: ['f1'] }).preferredOn).toBe(true);
    expect(recsWithPrefs(engine, X, { disliked: [], preferred: [] }).preferredOn).toBe(false);
  });
});
