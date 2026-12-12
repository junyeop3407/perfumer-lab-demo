// 개발용 id는 공개 번들에 들어가는 testIds.ts에 두지 않는다(src/ui/DevLibraryTools.tsx DEV_IDS와 같은 값)
const DEV = { TOOLS: 'library:devTools', FILL: 'library:devFill', CLEAR: 'library:devClear', CLEAR_CONFIRM: 'library:devClearConfirm' } as const;
import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 개발 서버(npx expo start = 개발 모드)에서만 보관함 맨 아래 "개발용" 칸이 보이고 동작한다(2026-11-20 담당자 OK).
 * 내보낸 빌드에 없는 것은 tests/regression/library-100-dev.spec.ts.
 */
test('개발 서버: [가짜 조합 채우기] → 조합 100 / 100, [전부 지우기] → 확인 뒤 빈 보관함', async ({ app }) => {
  app.page = await app.context.newPage();
  await app.launchApp();
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.LIBRARY_SCREEN, 120_000); // 첫 번들은 오래 걸린다
  await app.waitForTag(DEV.TOOLS, 30_000);
  await app.click(DEV.FILL);
  await expect(app.node(T.LIB_COUNT)).toHaveText('조합 100 / 100', { timeout: 10_000 });
  await app.waitForTag(T.libBlend('Demo 조합 001'));
  await app.waitForTag(T.libBlend('Demo 조합 100'));
  await app.click(DEV.CLEAR);
  await app.waitForTag(DEV.CLEAR_CONFIRM);
  await app.click(DEV.CLEAR_CONFIRM);
  await app.waitForTag(T.EMPTY_STATE, 10_000);
  const raw = await app.page.evaluate(() => localStorage.getItem('perfumer-lab.v1.blends'));
  expect(JSON.parse(raw!).items).toEqual([]);
});

test('개발 서버: [찜] 탭 [가짜 찜 채우기] → 지금 카탈로그 향수 수만큼(300개까지), [찜 전부 지우기] → 확인 뒤 빈 찜', async ({ app }) => {
  const FAV = { FILL: 'library:devFavFill', CLEAR: 'library:devFavClear', CLEAR_CONFIRM: 'library:devFavClearConfirm' } as const;
  app.page = await app.context.newPage();
  await app.launchApp();
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.LIBRARY_SCREEN, 120_000);
  await app.click(T.LIB_FAVORITES);
  await app.waitForTag(FAV.FILL, 30_000);
  await app.click(FAV.FILL);
  // 가짜 카탈로그는 향수 38개 → 38개(실제·샘플 카탈로그면 300개)
  await expect(app.node(T.LIB_FAV_COUNT)).toHaveText('찜 38 / 300', { timeout: 10_000 });
  await app.waitForTag(T.libFavorite('T001'));
  await app.click(FAV.CLEAR);
  await app.waitForTag(FAV.CLEAR_CONFIRM);
  await app.click(FAV.CLEAR_CONFIRM);
  await app.waitForTag(T.LIB_FAV_EMPTY, 10_000);
  const raw = await app.page.evaluate(() => localStorage.getItem('perfumer-lab.v1.favorites'));
  expect(JSON.parse(raw!).items).toEqual([]);
});
