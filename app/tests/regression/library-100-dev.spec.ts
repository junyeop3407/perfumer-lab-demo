import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { serializeBlends } from '../../src/library/blendsStore';
import { makeDemoBlends } from '../../src/library/devSeed';
// 개발용 id는 공개 번들에 들어가는 testIds.ts에 두지 않는다(src/ui/DevLibraryTools.tsx DEV_IDS와 같은 값)
const DEV = { TOOLS: 'library:devTools', FILL: 'library:devFill', CLEAR: 'library:devClear', CLEAR_CONFIRM: 'library:devClearConfirm' } as const;
import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 보관함 100개 성능 확인 (2026-11-20 담당자 OK). 회귀 테스트 — 승인 목록 아님.
 * - 개발 모드 전용 "가짜 조합 채우기·전부 지우기"는 내보낸 빌드(= 데모·배포 빌드와 같은 production 번들)에 화면에도, 번들 글자에도 없어야 한다.
 *   개발 서버에서 실제로 보이고 동작하는지는 tests/devweb/library-dev-tools.spec.ts.
 * - 100개일 때 보관함 처음 그리는 시간·스크롤 프레임을 잰다. 느려도 고치지 않고 수치만 남긴다(test-results/perf-library-100.json).
 *   한도는 "눈에 띄게 망가짐"만 잡는 넉넉한 값(처음 그리기 5초, 가장 긴 프레임 1초).
 * - 99·100·101번째 저장 경계.
 */
const KEY = 'perfumer-lab.v1.blends';
// 샌달우드를 빼서 A3(레몬·장미·샌달우드)와 같은 조합이 생기지 않게 한다(걸러 내면 개수가 모자람)
const KEYS = ['lemon', 'bergamot', 'grapefruit', 'rose', 'jasmine', 'musk', 'vanilla'];
const NOW = new Date('2026-11-20T00:00:00.000Z');
const A3 = [
  { noteKey: 'lemon', layer: 'top', level: 'strong' },
  { noteKey: 'rose', layer: 'middle', level: 'medium' },
  { noteKey: 'sandalwood', layer: 'base', level: 'weak' },
] as const;
type App = Parameters<Parameters<typeof test>[2]>[0]['app'];
const demo = (n: number) => makeDemoBlends([], KEYS, NOW).slice(0, n);
const DIST = join(__dirname, '..', '..', 'dist-test');

test('내보낸 빌드: 보관함에 개발용 칸이 없고, 번들에 가짜 조합 글자·버튼 id가 없음', async ({ app }) => {
  await app.launchApp();
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.LIBRARY_SCREEN);
  expect(await app.page.getByTestId(DEV.TOOLS).count()).toBe(0);
  await app.seedStorage(KEY, serializeBlends(demo(3)));
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.LIB_COUNT);
  expect(await app.page.getByTestId(DEV.TOOLS).count()).toBe(0);
  const dir = join(DIST, '_expo', 'static', 'js', 'web');
  const js = readdirSync(dir).filter((f) => f.endsWith('.js'));
  expect(js.length).toBeGreaterThan(0);
  const bundle = js.map((f) => readBundle(join(dir, f))).join('\n');
  // 검사 자체가 동작한다는 증거: 번들에 반드시 있는 영문 id·한글 문구가 찾아져야 한다(2026-11-20 qa 중간①)
  for (const present of [T.LIB_COUNT, '아직 저장한 조합이 없어요', '조합은 100개까지 저장돼요']) expect(bundle.includes(present), `있어야 함: ${present}`).toBe(true);
  // 5-6c(2026-11-20): 찜 개발 도구 글자·id도 없어야 함
  for (const needle of ['Demo 조합', '가짜 조합 채우기', '보관함 전부 지우기', '가짜 찜 채우기', '찜 전부 지우기', DEV.TOOLS, DEV.FILL, DEV.CLEAR, DEV.CLEAR_CONFIRM, 'library:devFavFill', 'library:devFavClear', 'library:devFavClearConfirm']) {
    expect(bundle.includes(needle), `없어야 함: ${needle}`).toBe(false);
  }
});

/** 번들 읽기. 압축 도구가 한글을 \uXXXX로 바꿔 쓰므로 되돌려서 찾는다(글자 그대로 찾으면 한글은 늘 "없음" — 2026-11-20 확인) */
function readBundle(file: string): string {
  return readFileSync(file, 'utf8').replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

async function measure(app: App, n: number) {
  if (!(app as unknown as { launched?: boolean }).launched) {
    await app.seedStorage(KEY, serializeBlends(demo(n)));
    await app.launchAppWith({ width: 412, height: 915 });
  } else {
    // 같은 페이지에서 개수만 바꿔 다시 연다(1개와 100개를 같은 조건으로 비교)
    await app.page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, serializeBlends(demo(n))] as const);
    await app.page.goto('/');
    await app.waitForTag(T.TAB_LIBRARY);
  }
  await app.waitUntil(async () => JSON.parse((await app.page.evaluate((k) => localStorage.getItem(k), KEY)) ?? '{"items":[]}').items.length === n, 3_000, '저장 확인');
  const t0 = await app.page.evaluate(() => performance.now());
  await app.openTab(T.TAB_LIBRARY);
  const last = app.page.getByTestId(/^library:blend:/).nth(n - 1);
  await last.waitFor({ state: 'attached', timeout: 10_000 });
  const firstPaint = (await app.page.evaluate(() => performance.now())) - t0;
  // 스크롤: 목록 마지막 항목의 스크롤 칸을 찾아 맨 아래까지 60프레임에 나눠 내리며 프레임 간격을 잰다
  const frames = await last.evaluate(async (el) => {
    let box: HTMLElement | null = el as HTMLElement;
    while (box && !(box.scrollHeight > box.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    // 스크롤 칸을 못 찾으면 다른 칸으로 넘어가지 않는다(넘어가면 아무것도 안 재고 통과 — 2026-11-20 qa 중간②)
    if (!box) return { found: false, total: 0, gaps: [] as number[], bottom: false };
    const target = box;
    const total = target.scrollHeight - target.clientHeight;
    const gaps: number[] = [];
    let prev = performance.now();
    for (let i = 1; i <= 60; i += 1) {
      target.scrollTop = (total * i) / 60;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const now = performance.now();
      gaps.push(now - prev);
      prev = now;
    }
    return { found: true, total, gaps, bottom: Math.abs(target.scrollTop - total) <= 2 };
  });
  await expect(last).toBeInViewport();
  const sorted = [...frames.gaps].sort((a, b) => a - b);
  return {
    items: n,
    scrollBoxFound: frames.found,
    firstPaintMs: Math.round(firstPaint),
    scrollPx: Math.round(frames.total),
    frameMedianMs: sorted.length ? Math.round(sorted[Math.floor(sorted.length / 2)] * 10) / 10 : null,
    frameMaxMs: sorted.length ? Math.round(sorted[sorted.length - 1] * 10) / 10 : null,
    framesOver50ms: frames.gaps.filter((g) => g > 50).length,
    reachedBottom: frames.bottom,
  };
}

test('1개·100개: 보관함 처음 그리는 시간·스크롤 프레임 재기(같은 페이지, 수치는 test-results/perf-library-100.json)', async ({ app }) => {
  test.setTimeout(120_000);
  await measure(app, 1); // 미리 한 번(처음 여는 비용이 1개 쪽에만 섞이지 않게, 이 값은 버림)
  const one = await measure(app, 1);
  await expect(app.node(T.LIB_COUNT)).toHaveText('조합 1 / 100');
  const hundred = await measure(app, 100);
  await expect(app.node(T.LIB_COUNT)).toHaveText('조합 100 / 100');
  const result = { measuredAt: new Date().toISOString(), viewport: '412x915', build: 'dist-test(production)', one, hundred };
  mkdirSync(join(__dirname, '..', '..', 'test-results'), { recursive: true });
  writeFileSync(join(__dirname, '..', '..', 'test-results', 'perf-library-100.json'), JSON.stringify(result, null, 2));
  console.log(`[perf] 보관함 ${JSON.stringify(result)}`);
  expect(hundred.scrollBoxFound, '100개인데 스크롤 칸을 못 찾음').toBe(true);
  expect(hundred.scrollPx, '100개 스크롤 거리 > 1개').toBeGreaterThan(one.scrollPx);
  expect(hundred.reachedBottom).toBe(true);
  expect(hundred.firstPaintMs).toBeLessThan(5_000);
  expect(hundred.frameMaxMs!).toBeLessThan(1_000);
  expect(one.firstPaintMs).toBeLessThan(5_000);
});

test('99개 → 100번째 저장 성공(조합 100 / 100) → 101번째는 저장 안 하고 한도 안내', async ({ app }) => {
  await app.seedStorage(KEY, serializeBlends(demo(99)));
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await app.waitForTag(T.BLEND_NAME_FIELD);
  await app.node(T.BLEND_NAME_FIELD).fill('백 번째');
  await app.click(T.CONFIRM_SAVE);
  await app.waitForTag(T.SAVED_NOTICE);
  const count = async () => JSON.parse((await app.page.evaluate((k) => localStorage.getItem(k), KEY))!).items.length as number;
  await app.waitUntil(async () => (await count()) === 100, 3_000, '100개 저장');

  await app.click(T.EDIT_NOTES);
  await app.pickNote('top', 'bergamot', 'medium'); // 다른 조합
  await app.goToSummary();
  const before = await app.page.evaluate((k) => localStorage.getItem(k), KEY);
  await app.click(T.SAVE_BLEND);
  await expect(app.node(T.SAVE_LIMIT)).toHaveText('조합은 100개까지 저장돼요. 보관함에서 지운 뒤 다시 저장해 주세요.');
  expect(await app.exists(T.BLEND_NAME_FIELD)).toBe(false);
  expect(await app.page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(before);
  await app.click(T.SAVE_CANCEL);
  await app.openTab(T.TAB_LIBRARY);
  await expect(app.node(T.LIB_COUNT)).toHaveText('조합 100 / 100');
  await app.waitForTag(T.libBlend('백 번째'));
});
