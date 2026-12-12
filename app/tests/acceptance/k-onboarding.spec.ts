import { T, expect, test } from './harness/acceptanceTest';

/** 승인 목록 K1·K2. 첫 실행 안내 (docs/tests.md, 5-4b) */
test.describe('K. 첫 실행 안내', () => {
  test('K1 앱을 처음 켜면 첫 실행 안내(탑·미들·베이스와 어코드 설명)가 나오고, 건너뛰기를 누르면 홈으로 간다', async ({ app }) => {
    await app.launchFirstRun();
    await app.waitForTag(T.ONBOARDING);
    const first = await app.textOf(T.ONBOARDING);
    for (const layer of ['TOP', 'MIDDLE', 'BASE']) expect(first, `첫 장에 ${layer} 설명이 없음`).toContain(layer);
    await app.click(T.ONBOARDING_NEXT);
    await expect(app.node(T.ONBOARDING)).toContainText('어코드');
    await app.click(T.ONBOARDING_SKIP);
    await app.waitForTag(T.TAB_HOME);
    expect(await app.exists(T.ONBOARDING)).toBe(false);
  });

  test('K2 K1 뒤 앱을 껐다 켜면 첫 실행 안내가 다시 나오지 않는다', async ({ app }) => {
    await app.launchFirstRun();
    await app.click(T.ONBOARDING_SKIP);
    await app.waitForTag(T.TAB_HOME);
    await app.restartApp();
    await app.waitForTag(T.TAB_HOME);
    expect(await app.exists(T.ONBOARDING)).toBe(false);
  });
});
