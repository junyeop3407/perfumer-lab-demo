import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6c 찜·보관함 [찜] 화면 캡처(2026-11-20, 가짜 카탈로그).
 * 빈 찜 · 1개 · 많을 때(30개 + 사라진 향수) · 긴 이름(다른 글자 섞임) · 흐린 항목 · 향수 상세 ♡(꺼짐·켜짐·300개 안내)
 * × 폭 360·412·1023·1024·1440 + 1440의 200%(720×450) × 라이트·다크.
 * 결과: docs/design/screens/5-6c/*.png. 다시 찍기: 앱 폴더에서 `npx playwright test -c tests/capture/playwright.capture.config.ts capture-5-6c`
 */
const OUT = path.resolve(__dirname, '../../../docs/design/screens/5-6c');
const KEY = 'perfumer-lab.v1.favorites';
const SIZES = [
  ...[360, 412, 1023, 1024, 1440].map((w) => ({ name: `${w}`, width: w, height: 800 })),
  { name: 'zoom200', width: 720, height: 450 },
];
type App = Parameters<Parameters<typeof test>[2]>[0]['app'];
const CAT = JSON.parse(gunzipSync(readFileSync(path.resolve(__dirname, '../../../tests/fixtures/test_catalog.json.gz'))).toString('utf-8'));
const ALL: string[] = CAT.perfumes.map((p: { key: string }) => p.key);
const file = (keys: string[]) => JSON.stringify({ v: 1, items: keys.map((perfumeKey, i) => ({ perfumeKey, addedAt: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString() })) });

/** 긴 이름: T001의 이름·브랜드를 길고 다른 글자가 섞인 이름으로 바꾼 카탈로그 */
async function longNames(app: App) {
  const cat = JSON.parse(JSON.stringify(CAT));
  const p = cat.perfumes.find((x: { key: string }) => x.key === 'T001');
  p.name = 'Une Très Longue Promenade du Soir au Jardin 🌸 عطر الورد الطويل Eau de Parfum Intense Édition';
  p.brand = 'Maison Imaginaire des Parfums Très Longs ✦ دار العطور';
  const body = gzipSync(Buffer.from(JSON.stringify(cat)));
  await app.context.route((url) => url.pathname === '/catalog.json.gz', (route) => route.fulfill({ status: 200, contentType: 'application/gzip', body }));
}

const SCENES: { name: string; seed?: string; prep?: (app: App) => Promise<void> }[] = [
  { name: 'empty' },
  { name: 'one', seed: file(['T001']) },
  { name: 'many', seed: file(['gone-1', ...ALL.slice(0, 30)]) },
  { name: 'long-name', seed: file(['T002', 'T001']), prep: longNames },
  { name: 'missing', seed: file(['T002', 'gone-1', 'Some_Old_Brand:Some_Old_Perfume_From_Another_Catalog', 'sample-001']) }, // sample-001 = 다른 데이터(샘플)에서 찜한 것: [찜 풀기] 없음
];

for (const scheme of ['light', 'dark'] as const) {
  for (const scene of SCENES) {
    test(`찜 ${scene.name} ${scheme}`, async ({ app }) => {
      if (scene.prep) await scene.prep(app);
      if (scene.seed) await app.seedStorage(KEY, scene.seed);
      for (const s of SIZES) {
        await app.launchAppWith({ width: s.width, height: s.height }, scheme);
        await app.openTab(T.TAB_LIBRARY);
        await app.click(T.LIB_FAVORITES);
        await app.page.waitForTimeout(250);
        await app.page.screenshot({ path: `${OUT}/favorites-${scene.name}-${s.name}-${scheme}.png` });
      }
    });
  }

  test(`향수 상세 ♡ 꺼짐·켜짐·300개 안내 ${scheme}`, async ({ app }) => {
    await app.seedStorage(KEY, file(Array.from({ length: 300 }, (_, i) => `gone-${i}`)));
    for (const s of SIZES) {
      await app.launchAppWith({ width: s.width, height: s.height }, scheme);
      await app.openPerfumeBySearch('Lumière', 'T001');
      await app.page.waitForTimeout(250);
      await app.page.screenshot({ path: `${OUT}/detail-off-${s.name}-${scheme}.png` });
      await app.click(T.FAVORITE_TOGGLE);
      await app.waitForTag(T.FAVORITE_LIMIT);
      await app.page.waitForTimeout(150);
      await app.page.screenshot({ path: `${OUT}/detail-limit-${s.name}-${scheme}.png` });
    }
  });

  test(`향수 상세 ♡ 켜짐 ${scheme}`, async ({ app }) => {
    await app.seedStorage(KEY, file(['T001']));
    for (const s of SIZES) {
      await app.launchAppWith({ width: s.width, height: s.height }, scheme);
      await app.openPerfumeBySearch('Lumière', 'T001');
      await app.page.waitForTimeout(250);
      await app.page.screenshot({ path: `${OUT}/detail-on-${s.name}-${scheme}.png` });
    }
  });
}
