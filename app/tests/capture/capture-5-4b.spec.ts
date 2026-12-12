import path from 'node:path';

import { SIZES, T, test } from '../acceptance/harness/acceptanceTest';

/** 5-4b 첫 실행 안내 실제 화면 캡처(2026-11-17). 결과: docs/design/screens/5-4b/app-*.png (가짜 카탈로그 — 화면 위 띠 없음) */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/5-4b');

for (const scheme of ['light', 'dark'] as const) {
  test(`5-4b ${scheme}`, async ({ app, context }) => {
    app.page = await context.newPage();
    await app.page.setViewportSize(SIZES.smallPhone);
    await app.page.emulateMedia({ colorScheme: scheme });
    await app.launchFirstRun();
    await app.waitForTag(T.ONBOARDING);
    for (let i = 1; i <= 3; i++) {
      await app.page.waitForTimeout(300);
      await app.page.screenshot({ path: `${OUT}/app-p${i}-360-${scheme}.png` });
      if (i < 3) await app.click(T.ONBOARDING_NEXT);
    }
  });
}

test('5-4b pc', async ({ app, context }) => {
  app.page = await context.newPage();
  await app.page.setViewportSize(SIZES.pc);
  await app.launchFirstRun();
  await app.waitForTag(T.ONBOARDING);
  await app.page.waitForTimeout(300);
  await app.page.screenshot({ path: `${OUT}/app-p1-1280-light.png` });
});
