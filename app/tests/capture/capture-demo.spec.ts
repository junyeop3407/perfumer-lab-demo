import { readFileSync } from 'node:fs';
import path from 'node:path';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 데모(공개 빌드와 같은 샘플 카탈로그) 6화면 캡처(2026-12-12): 홈 · 노트 고르기 · 추천 결과 · 상세 · 보관함 · 마이
 * 폭 1440·1024·1023·375 × 라이트·다크. 결과: docs/design/screens/demo/  (보관함은 조합 1개·찜 1개, 마이는 선호 3/3)
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/demo');
const SAMPLE = path.resolve(__dirname, '../../assets/catalog/catalog.sample.json.gz');

for (const width of [1440, 1024, 1023, 375] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`demo ${width} ${scheme}`, async ({ app, context }) => {
      test.setTimeout(120_000);
      const body = readFileSync(SAMPLE);
      await context.route((u) => u.pathname === '/catalog.json.gz', (r) => r.fulfill({ status: 200, contentType: 'application/gzip', body }));
      await app.launchAppWith({ width, height: width === 375 ? 812 : 900 }, scheme);
      const page = app.page!;
      const shot = async (name: string) => {
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${OUT}/${name}-${width}-${scheme}.png` });
      };
      await shot('1-home');
      await app.buildA3Blend();
      await shot('2-notes');
      await app.goToSummary();
      await app.click(T.SAVE_BLEND);
      await app.type(T.BLEND_NAME_FIELD, '봄 산책');
      await app.click(T.CONFIRM_SAVE);
      await page.waitForTimeout(300);
      await app.showRecommendations();
      await shot('3-recs');
      await app.click(T.rec(1));
      await app.waitForTag(T.DETAIL_SCREEN);
      await app.click(T.FAVORITE_TOGGLE);
      await shot('4-detail');
      await app.openTab(T.TAB_LIBRARY);
      await app.waitForTag(T.LIBRARY_SCREEN);
      await shot('5-library');
      await app.openTab(T.TAB_MY);
      const ids = await page.locator('[data-testid^="my:preferred:"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
      for (const id of ids.slice(0, 3)) await app.click(id);
      await shot('6-my');
    });
  }
}
