import path from 'node:path';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 9d1c786 검색칸 min-w-0 확인 캡처(2026-12-12, 가짜 카탈로그): 폭 320·375·376 × 라이트·다크 × 검색어 40자·1글자,
 * 향수 찾기·마이(불호)·노트 고르기 세 검색칸. 결과: docs/design/screens/search-fix/
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/search-fix');
const QUERIES = { long40: 'Supercalifragilisticexpialidociousabcdef', one: 'Y' } as const;

for (const width of [320, 375, 376] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`search-fix ${width} ${scheme}`, async ({ app }) => {
      await app.launchAppWith({ width, height: 700 }, scheme);
      const page = app.page!;
      for (const [name, q] of Object.entries(QUERIES)) {
        await app.openTab(T.TAB_SEARCH);
        await app.node(T.PERFUME_SEARCH).fill(q);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/search-${name}-${width}-${scheme}.png` });
        await app.node(T.PERFUME_SEARCH).fill('');
        await app.openTab(T.TAB_MY);
        await app.node(T.DISLIKE_SEARCH).fill(q);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/my-${name}-${width}-${scheme}.png` });
        await app.node(T.DISLIKE_SEARCH).fill('');
      }
      await app.startNewBlend('citrus', 'floral');
      for (const [name, q] of Object.entries(QUERIES)) {
        await app.node(T.NOTE_SEARCH).fill(q);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/notes-${name}-${width}-${scheme}.png` });
      }
    });
  }
}
