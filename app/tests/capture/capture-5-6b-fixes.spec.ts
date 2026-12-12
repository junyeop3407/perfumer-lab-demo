import path from 'node:path';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6b 담당자 폰 확인 고침(2026-11-20) 캡처, 가짜 카탈로그. 폭 360·412 × 라이트·다크.
 * - 저장 창(40자 넘는 안내) · 좁은 높이(220, 키보드가 차지하고 남은 높이 흉내)의 저장 창 · 이름 바꾸기(지금 이름 채움) · 보관함 최근 수정순
 * 결과: docs/design/screens/5-6b-fixes/*.png. 다시 찍기: 앱 폴더에서 `npx playwright test -c tests/capture/playwright.capture.config.ts capture-5-6b-fixes`
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/5-6b-fixes');
const KEY = 'perfumer-lab.v1.blends';
const WIDTHS = [360, 412];
const n = (noteKey: string, layer: string) => ({ noteKey, layer, level: 'medium' });
const item = (id: string, name: string, updatedAt: string, notes: object[]) => ({ id, name, families: ['citrus'], notes, createdAt: updatedAt, updatedAt });
const THREE = JSON.stringify({
  v: 1,
  items: [
    item('a', '가을', '2026-11-02T00:00:00.000Z', [n('lemon', 'top')]),
    item('b', '겨울', '2026-11-05T00:00:00.000Z', [n('rose', 'middle')]),
    item('c', '여름', '2026-11-03T00:00:00.000Z', [n('sandalwood', 'base')]),
  ],
});

for (const scheme of ['light', 'dark'] as const) {
  test(`저장 창 40자 안내 + 좁은 높이 ${scheme}`, async ({ app }) => {
    for (const w of WIDTHS) {
      await app.launchAppWith({ width: w, height: 800 }, scheme);
      await app.buildA3Blend();
      await app.goToSummary();
      await app.click(T.SAVE_BLEND);
      await app.node(T.BLEND_NAME_FIELD).fill('가'.repeat(41));
      await app.waitForTag(T.SAVE_ERROR);
      await app.page.waitForTimeout(350);
      await app.page.screenshot({ path: `${OUT}/save-too-long-${w}-${scheme}.png` });
      await app.page.setViewportSize({ width: w, height: 220 });
      await app.page.waitForTimeout(250);
      await app.page.screenshot({ path: `${OUT}/save-short-height-top-${w}-${scheme}.png` });
      await app.node(T.CONFIRM_SAVE).scrollIntoViewIfNeeded();
      await app.page.waitForTimeout(150);
      await app.page.screenshot({ path: `${OUT}/save-short-height-scrolled-${w}-${scheme}.png` });
      await app.click(T.SAVE_CANCEL);
    }
  });

  test(`보관함 순서 + 이름 바꾸기 ${scheme}`, async ({ app }) => {
    await app.seedStorage(KEY, THREE);
    for (const w of WIDTHS) {
      await app.launchAppWith({ width: w, height: 800 }, scheme);
      await app.openTab(T.TAB_LIBRARY);
      await app.waitForTag(T.libBlend('가을'));
      await app.page.waitForTimeout(250);
      await app.page.screenshot({ path: `${OUT}/library-order-${w}-${scheme}.png` });
      await app.click(T.libBlendMenu('겨울'));
      await app.click(T.LIB_RENAME);
      await app.waitForTag(T.RENAME_FIELD);
      await app.page.waitForTimeout(350);
      await app.page.screenshot({ path: `${OUT}/rename-prefilled-${w}-${scheme}.png` });
      await app.click(T.RENAME_CANCEL);
    }
  });
}
