import path from 'node:path';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6b 조합 저장·보관함 화면 캡처(2026-11-19, 가짜 카탈로그).
 * 빈 보관함 · 1개 · 많을 때(스크롤) · 긴 이름 · 같은 조합 안내 · 흐린 항목 · 지우기 확인
 * × 폭 360·412·1023·1024·1440 + 1440의 200%(720×450) × 라이트·다크.
 * 결과: docs/design/screens/5-6b/*.png. 다시 찍기: 앱 폴더에서 `npx playwright test -c tests/capture/playwright.capture.config.ts capture-5-6b`
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/5-6b');
const KEY = 'perfumer-lab.v1.blends';
const SIZES = [
  ...[360, 412, 1023, 1024, 1440].map((w) => ({ name: `${w}`, width: w, height: 800 })),
  { name: 'zoom200', width: 720, height: 450 },
];
const A3 = [
  { noteKey: 'lemon', layer: 'top', level: 'strong' },
  { noteKey: 'rose', layer: 'middle', level: 'medium' },
  { noteKey: 'sandalwood', layer: 'base', level: 'weak' },
];
const item = (id: string, name: string, notes = A3) => ({ id, name, families: ['citrus'], notes, createdAt: '2026-11-19T00:00:00.000Z', updatedAt: '2026-11-19T00:00:00.000Z' });
const file = (items: ReturnType<typeof item>[]) => JSON.stringify({ v: 1, items });
const LONG = '긴 이름의 봄 산책 Spring Walk 🌸 عطر الورد 섞임'; // 37자(40자를 넘으면 파일 전체를 깨진 것으로 봄)
const MANY = Array.from({ length: 30 }, (_, i) => item(`m${i}`, `조합 ${i + 1}`, [{ noteKey: i % 2 ? 'bergamot' : 'lemon', layer: 'top', level: 'medium' }]));

const SCENES: { name: string; seed?: string; act?: (app: Parameters<Parameters<typeof test>[2]>[0]['app']) => Promise<void> }[] = [
  { name: 'empty' },
  { name: 'one', seed: file([item('a', '봄 산책')]) },
  { name: 'many', seed: file(MANY) },
  { name: 'long-name', seed: file([item('a', LONG), item('b', '여름')]) },
  { name: 'missing', seed: file([item('a', '옛 조합', [...A3, { noteKey: 'no-such-note', layer: 'base', level: 'weak' }]), item('b', '봄 산책')]) },
  {
    name: 'delete-confirm',
    seed: file([item('a', '봄 산책')]),
    act: async (app) => {
      await app.click(T.libBlendMenu('봄 산책'));
      await app.click(T.LIB_DELETE);
      await app.waitForTag(T.LIB_DELETE_CONFIRM);
    },
  },
];

for (const scheme of ['light', 'dark'] as const) {
  for (const scene of SCENES) {
    test(`보관함 ${scene.name} ${scheme}`, async ({ app }) => {
      if (scene.seed) await app.seedStorage(KEY, scene.seed);
      for (const s of SIZES) {
        await app.launchAppWith({ width: s.width, height: s.height }, scheme);
        await app.openTab(T.TAB_LIBRARY);
        await app.waitForTag(T.LIBRARY_SCREEN);
        if (scene.act) await scene.act(app);
        await app.page.waitForTimeout(250);
        await app.page.screenshot({ path: `${OUT}/library-${scene.name}-${s.name}-${scheme}.png` });
      }
    });
  }

  test(`같은 조합 안내 ${scheme}`, async ({ app }) => {
    await app.seedStorage(KEY, file([item('a', '봄 산책')]));
    for (const s of SIZES) {
      await app.launchAppWith({ width: s.width, height: s.height }, scheme);
      await app.buildA3Blend();
      await app.goToSummary();
      await app.click(T.SAVE_BLEND);
      await app.waitForTag(T.SAVE_DUPLICATE);
      await app.page.waitForTimeout(350);
      await app.page.screenshot({ path: `${OUT}/save-duplicate-${s.name}-${scheme}.png` });
      await app.click(T.SAVE_CANCEL);
    }
  });

  test(`이름 입력 창 ${scheme}`, async ({ app }) => {
    for (const s of SIZES) {
      await app.launchAppWith({ width: s.width, height: s.height }, scheme);
      await app.buildA3Blend();
      await app.goToSummary();
      await app.click(T.SAVE_BLEND);
      await app.waitForTag(T.BLEND_NAME_FIELD);
      await app.page.waitForTimeout(350);
      await app.page.screenshot({ path: `${OUT}/save-name-${s.name}-${scheme}.png` });
      await app.click(T.SAVE_CANCEL);
    }
  });
}
