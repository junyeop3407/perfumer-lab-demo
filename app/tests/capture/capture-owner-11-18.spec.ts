import path from 'node:path';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 2026-11-18 담당자 웹 확인 고침 캡처(가짜 카탈로그). 결과: docs/design/screens/plan-b-owner/*.png
 * 다시 찍기: 앱 폴더에서 `npx playwright test -c tests/capture/playwright.capture.config.ts capture-owner-11-18`
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/plan-b-owner');

for (const scheme of ['light', 'dark'] as const) {
  test(`마이 제목·설명 ${scheme}`, async ({ app }) => {
    for (const width of [1023, 1024, 1440]) {
      await app.launchAppWith({ width, height: 700 }, scheme);
      await app.openTab(T.TAB_MY);
      await app.waitForTag('my:dislikeLead');
      await app.page.screenshot({ path: `${OUT}/my-${width}-${scheme}.png` });
    }
  });

  test(`오른쪽 패널 ${scheme}`, async ({ app }) => {
    for (const width of [1024, 1440, 1920]) {
      await app.launchAppWith({ width, height: 800 }, scheme);
      await app.startNewBlend('citrus');
      await app.click(T.noteInfo('lemon'));
      await app.waitForTag(T.NOTE_CARD);
      await app.page.waitForTimeout(200);
      await app.page.screenshot({ path: `${OUT}/notes-card-${width}-${scheme}.png` });
      await app.pickNote('top', 'lemon', 'strong');
      await app.goToSummary();
      await app.page.waitForTimeout(200);
      await app.page.screenshot({ path: `${OUT}/summary-${width}-${scheme}.png` });
      await app.showRecommendations();
      await app.click(T.rec(1));
      await app.waitForTag(T.DETAIL_SCREEN);
      await app.page.waitForTimeout(200);
      await app.page.screenshot({ path: `${OUT}/recs-detail-${width}-${scheme}.png` });
    }
  });
}
