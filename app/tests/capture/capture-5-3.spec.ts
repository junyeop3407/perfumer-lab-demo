import { readFileSync } from 'node:fs';
import path from 'node:path';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-3 담당자 지시 반영분 화면 캡처(2026-11-15): 새 카드("+ 어코드"·"겹친 노트 N/전체개"), 한글 브랜드, 등급 설명 ⓘ, 상세.
 * 실제 카탈로그(app/assets/catalog/catalog.real.json.gz)를 보내야 한글 브랜드가 보인다. 결과: docs/design/screens/5-3b/
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/5-3b');
const REAL = path.resolve(__dirname, '../../assets/catalog/catalog.real.json.gz');

for (const scheme of ['light', 'dark'] as const) {
  test(`5-3b ${scheme}`, async ({ app, context }) => {
    test.setTimeout(180_000);
    const body = readFileSync(REAL);
    await context.route((u) => u.pathname === '/catalog.json.gz', (r) => r.fulfill({ status: 200, contentType: 'application/gzip', body }));
    await app.launchAppWith({ width: 412, height: 915 }, scheme);
    const page = app.page!;
    const shot = (name: string) => page.screenshot({ path: `${OUT}/${name}-412-${scheme}.png` });

    await app.buildA3Blend();
    await app.goToSummary();
    await app.showRecommendations();
    await page.waitForTimeout(500);
    await shot('recs');

    await app.click(T.GRADE_INFO);
    await app.waitForTag(T.GRADE_INFO_SHEET);
    await page.waitForTimeout(400);
    await shot('gradeinfo');
    await app.node(T.GRADE_INFO_SHEET).getByRole('button', { name: '닫기' }).click();

    await app.click(T.rec(1));
    await app.waitForTag(T.DETAIL_SCREEN);
    await page.waitForTimeout(400);
    await shot('detail');

    await app.openTab(T.TAB_SEARCH);
    await app.type(T.PERFUME_SEARCH, '마르벨');
    await page.waitForTimeout(800);
    await shot('search-brand-ko');
  });
}
