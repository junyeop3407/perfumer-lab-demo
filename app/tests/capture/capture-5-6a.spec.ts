import path from 'node:path';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6a 만들던 조합 자동 저장 화면 캡처(2026-11-19, 가짜 카탈로그).
 * 홈 [이어 하기](다시 켠 뒤) · 불러오지 못함 안내 · 저장할 수 없음 안내 — 폭 360·412·1023·1024·1440 × 라이트·다크, 1440의 200%(720×450).
 * 결과: docs/design/screens/5-6a/*.png. 다시 찍기: 앱 폴더에서 `npx playwright test -c tests/capture/playwright.capture.config.ts capture-5-6a`
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/5-6a');
const KEY = 'perfumer-lab.v1.draft';
const WIDTHS = [360, 412, 1023, 1024, 1440] as const;
const SIZES = [...WIDTHS.map((w) => ({ name: `${w}`, width: w, height: 800 })), { name: 'zoom200', width: 720, height: 450 }];
const saved = JSON.stringify({
  v: 1,
  draft: { families: ['citrus', 'floral'], notes: [{ noteKey: 'lemon', layer: 'top', level: 'strong' }, { noteKey: 'rose', layer: 'middle', level: 'medium' }] },
  nextLevel: 'medium',
  savedAt: '2026-11-19T00:00:00.000Z',
});

for (const scheme of ['light', 'dark'] as const) {
  test(`홈 이어 하기 ${scheme}`, async ({ app }) => {
    await app.seedStorage(KEY, saved);
    for (const s of SIZES) {
      await app.launchAppWith({ width: s.width, height: s.height }, scheme);
      await app.waitForTag(T.RESUME_BLEND);
      await app.page.screenshot({ path: `${OUT}/home-resume-${s.name}-${scheme}.png` });
    }
  });

  test(`불러오지 못함 안내 ${scheme}`, async ({ app }) => {
    await app.seedStorage(KEY, '{broken');
    for (const s of SIZES) {
      await app.launchAppWith({ width: s.width, height: s.height }, scheme);
      await app.waitForTag(T.DRAFT_NOTICE);
      await app.page.screenshot({ path: `${OUT}/notice-restore-${s.name}-${scheme}.png` });
    }
  });

  test(`저장할 수 없음 안내 ${scheme}`, async ({ app }) => {
    await app.context.addInitScript((key) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === key) throw new DOMException('가득(캡처)', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    }, KEY);
    for (const s of SIZES) {
      await app.launchAppWith({ width: s.width, height: s.height }, scheme);
      await app.startNewBlend('citrus');
      await app.pickNote('top', 'lemon', 'strong');
      await app.waitForTag(T.DRAFT_NOTICE);
      await app.page.screenshot({ path: `${OUT}/notice-cannot-save-${s.name}-${scheme}.png` });
      await app.page.close();
      app.page = await app.context.newPage();
    }
  });
}
