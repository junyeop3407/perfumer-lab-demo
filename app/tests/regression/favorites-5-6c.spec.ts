import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6c 찜·보관함 [찜] — 웹(localStorage), 가짜 카탈로그(T001~). 회귀 테스트 — 승인 목록 아님(승인은 D1d 찜 부분·D3d).
 * 설계 docs/plan_5_6_draft.md: 향수 상세 머리의 ♡만(추천 카드에는 없음), 300개, 사라진 향수는 흐리게 + [찜 풀기].
 */
const KEY = 'perfumer-lab.v1.favorites';
const BACKUP = 'perfumer-lab.v1.favorites.backup';
type App = Parameters<Parameters<typeof test>[2]>[0]['app'];
const get = (app: App, key = KEY) => app.page.evaluate((k) => localStorage.getItem(k), key);
const keys = async (app: App) => ((JSON.parse((await get(app)) ?? '{"items":[]}').items as { perfumeKey: string }[]).map((f) => f.perfumeKey));
const file = (list: [string, string][]) => JSON.stringify({ v: 1, items: list.map(([perfumeKey, addedAt]) => ({ perfumeKey, addedAt })) });
const pressed = (app: App) => app.node(T.FAVORITE_TOGGLE).getAttribute('aria-pressed'); // 켜짐/꺼짐 버튼(qa 낮음: aria-selected → aria-pressed)

/** 추천 목록에서 T001(Lumière d'Agrumes)을 눌러 상세를 연다 */
async function openT001FromRecs(app: App) {
  const rank = (await app.recommendations()).find((r) => r.name.includes("Lumière d'Agrumes"))?.rank;
  expect(rank, '추천에 T001 있음').toBeDefined();
  await app.click(T.rec(rank!));
  await app.waitForTag(T.DETAIL_SCREEN);
}

async function openFavorites(app: App) {
  await app.openTab(T.TAB_LIBRARY);
  await app.click(T.LIB_FAVORITES);
}

test('빈 찜: 안내 문구', async ({ app }) => {
  await app.launchApp();
  await openFavorites(app);
  await expect(app.node(T.LIB_FAV_EMPTY)).toHaveText('아직 찜한 향수가 없어요. 향수 상세에서 하트를 누르면 여기 모여요.');
});

test('검색 상세에서 ♡ → 보관함 [찜]에 이름·"찜 1 / 300", 같은 향수를 추천에서 열어도 ♡가 켜져 있고, 거기서 풀면 사라짐', async ({ app }) => {
  await app.launchApp();
  await app.openPerfumeBySearch('Lumière', 'T001');
  expect(await pressed(app)).toBe('false');
  await expect(app.node(T.FAVORITE_TOGGLE)).toHaveAttribute('aria-label', '찜하기');
  await app.click(T.FAVORITE_TOGGLE);
  expect(await pressed(app)).toBe('true');
  await expect(app.node(T.FAVORITE_TOGGLE)).toHaveAttribute('aria-label', '찜 풀기');
  expect(await keys(app)).toEqual(['T001']);
  await app.click('header:back'); // 향수 찾기 탭은 열어 둔 상세를 기억한다 → 목록으로 돌려 둠(가려진 상세를 누르지 않게)
  await openFavorites(app);
  await app.waitForTag(T.libFavorite('T001'));
  await expect(app.node(T.LIB_FAV_COUNT)).toHaveText('찜 1 / 300');
  await expect(app.node(T.libFavorite('T001'))).toContainText("Lumière d'Agrumes");

  // 추천에서 같은 향수(T001 = A3 조합 1위)
  await app.buildA3Blend();
  await app.goToSummary();
  await app.showRecommendations();
  await openT001FromRecs(app);
  expect(await pressed(app)).toBe('true');
  await app.click(T.FAVORITE_TOGGLE);
  expect(await pressed(app)).toBe('false');
  await openFavorites(app);
  await app.waitForTag(T.LIB_FAV_EMPTY);
  expect(await keys(app)).toEqual([]);
});

test('넓은 화면(1024) 추천 옆 상세에서도 ♡ 상태가 보관함과 같다', async ({ app }) => {
  await app.seedStorage(KEY, file([['T001', '2026-11-20T00:00:00.000Z']]));
  await app.launchAppWith({ width: 1024, height: 800 });
  await app.buildA3Blend();
  await app.goToSummary();
  await app.showRecommendations();
  await openT001FromRecs(app);
  expect(await pressed(app)).toBe('true');
});

test('빠르게 두 번 누르면 한 번만 바뀐다(찜이 켜진 채, 기기에 1개)', async ({ app }) => {
  await app.launchApp();
  await app.openPerfumeBySearch('Lumière', 'T001');
  await app.node(T.FAVORITE_TOGGLE).dblclick();
  await app.page.waitForTimeout(300);
  expect(await pressed(app)).toBe('true');
  expect(await keys(app)).toEqual(['T001']);
  await app.page.waitForTimeout(700); // 잠깐 지나면 다시 누를 수 있다
  await app.click(T.FAVORITE_TOGGLE);
  expect(await pressed(app)).toBe('false');
});

test('300개가 차 있으면 301번째는 안내만 — 아무것도 지우지 않고, 찜 풀기는 됨', async ({ app }) => {
  const full = Array.from({ length: 300 }, (_, i) => [`gone-${i}`, '2026-11-01T00:00:00.000Z'] as [string, string]);
  await app.seedStorage(KEY, file(full));
  await app.launchApp();
  await app.openPerfumeBySearch('Lumière', 'T001');
  await app.click(T.FAVORITE_TOGGLE);
  await expect(app.node(T.FAVORITE_LIMIT)).toHaveText('찜은 300개까지 저장돼요. 보관함에서 찜을 푼 뒤 다시 눌러 주세요.');
  expect(await pressed(app)).toBe('false');
  expect(await keys(app)).toHaveLength(300);
  expect((await keys(app))[0]).toBe('gone-0');
  await app.click('header:back');
  await openFavorites(app);
  await expect(app.node(T.LIB_FAV_COUNT)).toHaveText('찜 300 / 300');
  await app.click(T.libFavoriteRemove('gone-0'));
  await app.waitUntil(async () => (await keys(app)).length === 299, 3_000, '하나 풀림');
  await app.openPerfumeBySearch('Lumière', 'T001');
  await app.click(T.FAVORITE_TOGGLE);
  expect(await pressed(app)).toBe('true');
  expect(await app.exists(T.FAVORITE_LIMIT)).toBe(false);
});

test('지금 카탈로그에 없는 향수: 흐리게 "지금 데이터에 없는 향수예요" + [찜 풀기], 있는 향수는 누르면 상세(보관함 안)', async ({ app }) => {
  await app.seedStorage(KEY, file([['gone-1', '2026-11-01T00:00:00.000Z'], ['T002', '2026-11-02T00:00:00.000Z']]));
  await app.launchApp();
  await openFavorites(app);
  await expect(app.node(T.libFavoriteMissing('gone-1'))).toHaveText('지금 데이터에 없는 향수예요');
  const opacity = await app.node(T.libFavorite('gone-1')).evaluate((el) => getComputedStyle(el).opacity);
  expect(Number(opacity)).toBeLessThan(1);
  expect(await app.exists(T.libFavoriteMissing('T002'))).toBe(false);
  await app.click(T.libFavorite('T002'));
  await app.waitForTag(T.DETAIL_SCREEN);
  expect(await pressed(app)).toBe('true');
  await app.click('header:back');
  await app.waitForTag(T.libFavorite('T002'));
  await app.click(T.libFavoriteRemove('gone-1'));
  await app.waitUntil(async () => !(await app.exists(T.libFavorite('gone-1'))), 3_000, '사라진 향수 풀림');
  expect(await keys(app)).toEqual(['T002']);
});

test('보관함 [찜]은 최근 찜한 것이 위', async ({ app }) => {
  await app.seedStorage(KEY, file([['T003', '2026-11-03T00:00:00.000Z'], ['T001', '2026-11-05T00:00:00.000Z'], ['T002', '2026-11-04T00:00:00.000Z']]));
  await app.launchApp();
  await app.openPerfumeBySearch('Santal', 'T002');
  await app.click(T.FAVORITE_TOGGLE); // 풀고
  await app.click('header:back');
  await app.openPerfumeBySearch('Santal', 'T002');
  await app.page.waitForTimeout(700);
  await app.click(T.FAVORITE_TOGGLE); // 다시 찜 → 맨 위
  await openFavorites(app);
  await app.waitForTag(T.libFavorite('T002'));
  const order = await app.page.locator('[data-testid^="library:favorite:"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(order.filter((x) => !x!.includes('Remove') && !x!.includes('Missing'))).toEqual(['library:favorite:T002', 'library:favorite:T001', 'library:favorite:T003']);
});

for (const [name, raw] of [['깨진 값', '{broken'], ['빈 모양', '{"v":1}'], ['모르는 버전', '{"v":9,"items":[]}']] as const) {
  test(`${name}이면 빈 찜 + 안내 한 번, 처음 찜할 때 원본을 백업`, async ({ app }) => {
    await app.seedStorage(KEY, raw);
    await app.launchApp();
    await expect(app.node(T.LIBRARY_NOTICE)).toHaveText('저장된 찜 목록을 불러오지 못했어요. 원본은 기기에 따로 보관했어요.');
    await app.click(T.LIBRARY_NOTICE_CLOSE);
    await openFavorites(app);
    await app.waitForTag(T.LIB_FAV_EMPTY);
    await app.openPerfumeBySearch('Lumière', 'T001');
    await app.click(T.FAVORITE_TOGGLE);
    await app.waitUntil(async () => (await get(app, BACKUP)) === raw, 3_000, '백업');
    expect(await keys(app)).toEqual(['T001']);
    expect(await app.exists(T.LIBRARY_NOTICE)).toBe(false);
  });
}

test('기기에 저장 실패: 안내 한 번, 찜은 이번 실행에 남고 앱은 계속 동작', async ({ app }) => {
  await app.context.addInitScript((k) => {
    if (!location.protocol.startsWith('http')) return; // 준비 코드: 빈 페이지에는 저장소가 없다
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, v: string) {
      if (key === k) throw new Error('QuotaExceededError');
      return set.call(this, key, v);
    };
  }, KEY);
  await app.launchApp();
  await app.openPerfumeBySearch('Lumière', 'T001');
  await app.click(T.FAVORITE_TOGGLE);
  await expect(app.node(T.LIBRARY_NOTICE)).toHaveText('지금은 기기에 저장할 수 없어요. 앱을 닫으면 찜한 향수가 사라져요.');
  expect(await pressed(app)).toBe('true');
  await app.click(T.LIBRARY_NOTICE_CLOSE);
  await app.page.waitForTimeout(700);
  await app.click(T.FAVORITE_TOGGLE);
  expect(await pressed(app)).toBe('false');
  expect(await app.exists(T.LIBRARY_NOTICE)).toBe(false);
  await app.openTab(T.TAB_HOME); // 앱은 계속 동작
  await app.waitForTag(T.NEW_BLEND);
});

test('긴 향수·브랜드 이름(다른 글자 섞임)은 두 줄에서 말줄임, 화면이 옆으로 넘치지 않는다', async ({ app }) => {
  const zlib = await import('node:zlib');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const cat = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.resolve(__dirname, '../../../tests/fixtures/test_catalog.json.gz'))).toString('utf-8'));
  const p = cat.perfumes.find((x: { key: string }) => x.key === 'T001');
  p.name = 'Une Très Longue Promenade du Soir au Jardin 🌸 عطر الورد الطويل Eau de Parfum Intense Édition';
  p.brand = 'Maison Imaginaire des Parfums Très Longs ✦ دار العطور';
  const body = zlib.gzipSync(Buffer.from(JSON.stringify(cat)));
  await app.context.route((url) => url.pathname === '/catalog.json.gz', (route) => route.fulfill({ status: 200, contentType: 'application/gzip', body }));
  await app.seedStorage(KEY, file([['T001', '2026-11-20T00:00:00.000Z']]));
  await app.launchAppWith({ width: 360, height: 800 });
  await openFavorites(app);
  await app.waitForTag(T.libFavoriteName('T001'));
  for (const id of [T.libFavoriteName('T001'), T.libFavoriteBrand('T001')]) {
    const clamp = await app.node(id).evaluate((el) => getComputedStyle(el).webkitLineClamp);
    expect(clamp, `${id} 두 줄 말줄임`).toBe('2');
  }
  expect(await app.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// ---------- QA 리뷰 중간(2026-11-20) ----------
test('카탈로그를 불러오는 중에는 찜을 "없는 향수"로 보이지 않고 [찜 풀기]도 없다(멀쩡한 찜을 지우지 않게)', async ({ app }) => {
  await app.context.route((url) => url.pathname === '/catalog.json.gz', () => undefined); // 답하지 않음 = 계속 불러오는 중
  await app.seedStorage(KEY, file([['T001', '2026-11-20T00:00:00.000Z']]));
  await app.launchApp();
  await openFavorites(app);
  await expect(app.node(T.LIB_FAV_COUNT)).toHaveText('찜 1 / 300');
  await app.waitForTag(T.LIB_FAV_LOADING);
  expect(await app.exists(T.libFavoriteMissing('T001'))).toBe(false);
  expect(await app.exists(T.libFavoriteRemove('T001'))).toBe(false);
});

test('다른 카탈로그(샘플↔실제)에서 찜한 향수는 "다른 데이터에서 찜한 향수예요" + [찜 풀기] 없음, 이 카탈로그의 사라진 향수만 [찜 풀기]', async ({ app }) => {
  // 테스트 카탈로그는 실제 쪽(sample- 아닌 key) → sample- key는 다른 카탈로그(샘플)에서 찜한 것
  await app.seedStorage(KEY, file([['sample-001', '2026-11-01T00:00:00.000Z'], ['gone-1', '2026-11-02T00:00:00.000Z']]));
  await app.launchApp();
  await openFavorites(app);
  await expect(app.node(T.libFavoriteMissing('sample-001'))).toHaveText('다른 데이터에서 찜한 향수예요');
  expect(await app.exists(T.libFavoriteRemove('sample-001'))).toBe(false);
  await expect(app.node(T.libFavoriteMissing('gone-1'))).toHaveText('지금 데이터에 없는 향수예요');
  await app.waitForTag(T.libFavoriteRemove('gone-1'));
});
