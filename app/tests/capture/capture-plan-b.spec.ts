import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { TEST_CATALOG_PATH, T, test } from '../acceptance/harness/acceptanceTest';

/**
 * Plan B 공개 전 필수 수정 3개(6-7) 실제 화면 캡처(2026-11-18, 가짜 카탈로그 — 화면 위 띠 없음).
 * 결과: docs/design/screens/plan-b/*.png. 다시 찍기: 앱 폴더에서 `npx playwright test -c tests/capture/playwright.capture.config.ts capture-plan-b`
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/plan-b');
const WIDTHS = [320, 375, 768, 1023, 1024, 1440, 1920] as const;

for (const scheme of ['light', 'dark'] as const) {
  test(`마이 7개 폭 ${scheme}`, async ({ app }) => {
    for (const width of WIDTHS) {
      await app.launchAppWith({ width, height: 800 }, scheme);
      await app.openTab(T.TAB_MY);
      await app.waitForTag('my:dislikeLead'); // 마이 탭은 처음 누를 때 화면을 만든다(바로 찍으면 빈 화면)
      await app.page.screenshot({ path: `${OUT}/my-${width}-${scheme}.png` });
    }
  });
}

test('안내 1장 320·375 (한글 줄바꿈)', async ({ app, context }) => {
  for (const width of [320, 375]) {
    app.page = await context.newPage();
    await app.page.setViewportSize({ width, height: 700 });
    await app.launchFirstRun();
    await app.waitForTag(T.ONBOARDING);
    await app.page.waitForTimeout(300);
    await app.page.screenshot({ path: `${OUT}/onboarding-p1-${width}-light.png` });
    await app.page.close();
  }
});

test('긴 이름 상세 320·375 (40자 영어·URL)', async ({ app, context }) => {
  const c = JSON.parse(gunzipSync(readFileSync(TEST_CATALOG_PATH)).toString('utf-8'));
  c.perfumes[0].name = 'Supercalifragilisticexpialidociousabcdef';
  c.perfumes[1].name = 'https://example.invalid/perfumes/notes/very-long-path-without-any-spaces';
  const body = gzipSync(Buffer.from(JSON.stringify(c), 'utf-8'));
  await context.route((u) => u.pathname === '/catalog.json.gz', (r) => r.fulfill({ status: 200, contentType: 'application/gzip', body }));
  for (const width of [320, 375]) {
    await app.launchAppWith({ width, height: 800 });
    for (const [key, q] of [[c.perfumes[0].key, 'Supercal'], [c.perfumes[1].key, 'example']]) {
      await app.openPerfumeBySearch(q, key);
      await app.page.waitForTimeout(200);
      await app.page.screenshot({ path: `${OUT}/detail-${key}-${width}-light.png` });
      await app.page.goBack();
    }
  }
});

test('200% 확대(1440 → 720×450) 홈·마이', async ({ app }) => {
  await app.launchAppWith({ width: 720, height: 450 });
  await app.page.screenshot({ path: `${OUT}/zoom200-home.png` });
  await app.openTab(T.TAB_MY);
  await app.waitForTag('my:dislikeLead');
  await app.page.screenshot({ path: `${OUT}/zoom200-my.png` });
});

test('1440 다른 화면의 작은 설명 글씨(caption) — 이번엔 안 바꿈, 보기만', async ({ app }) => {
  await app.launchAppWith({ width: 1440, height: 900 });
  await app.page.screenshot({ path: `${OUT}/caption-1440-home.png` });
  await app.startNewBlend('citrus');
  await app.pickNote('top', 'lemon', 'strong');
  await app.page.screenshot({ path: `${OUT}/caption-1440-notes.png` });
  await app.goToSummary();
  await app.page.screenshot({ path: `${OUT}/caption-1440-summary.png` });
  await app.showRecommendations();
  await app.click(T.rec(1));
  await app.waitForTag(T.DETAIL_SCREEN);
  await app.page.waitForTimeout(200);
  await app.page.screenshot({ path: `${OUT}/caption-1440-recs-detail.png` });
  await app.openTab(T.TAB_SEARCH);
  await app.type(T.PERFUME_SEARCH, 'Verte');
  await app.page.waitForTimeout(200);
  await app.page.screenshot({ path: `${OUT}/caption-1440-search.png` });
});
