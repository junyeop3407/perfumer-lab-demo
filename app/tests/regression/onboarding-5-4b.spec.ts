import { ONBOARDING_KEY, SIZES, T, expect, test } from '../acceptance/harness/acceptanceTest';

/** 5-4b 첫 실행 안내 — 담당자 조건(2026-11-17, plan_stage5.md 2-4b). 회귀 테스트 — 승인 목록 아님 */

const stored = (app: { page: import('@playwright/test').Page }) => app.page.evaluate((k) => localStorage.getItem(k), ONBOARDING_KEY);

test('웹 주소로 향수 상세에 바로 들어오면 안내를 띄우지 않고 "봤음"으로 저장하지도 않는다', async ({ app }) => {
  await app.launchFirstRun('/search/T001');
  await app.waitForTag(T.DETAIL_SCREEN);
  expect(await app.exists(T.ONBOARDING)).toBe(false);
  expect(await stored(app)).toBeNull();
  // 그 뒤 홈 주소로 들어오면 그때 안내가 나온다
  await app.page.goto('/');
  await app.waitForTag(T.ONBOARDING);
});

test('세 장을 넘겨 시작하기 → 홈, "봤음" 저장. 마지막 장에는 건너뛰기가 없다', async ({ app }) => {
  await app.launchFirstRun();
  await app.waitForTag(T.ONBOARDING);
  await expect(app.node(T.ONBOARDING)).toHaveAttribute('aria-label', /3장 중 1장/);
  await app.click(T.ONBOARDING_NEXT);
  await app.click(T.ONBOARDING_NEXT);
  await expect(app.node(T.ONBOARDING)).toHaveAttribute('aria-label', /3장 중 3장/);
  expect(await app.exists(T.ONBOARDING_SKIP), '마지막 장에 건너뛰기').toBe(false);
  expect(await app.exists(T.ONBOARDING_NEXT)).toBe(false);
  await app.click(T.ONBOARDING_START);
  await app.waitForTag(T.TAB_HOME);
  expect(JSON.parse((await stored(app)) ?? 'null')).toEqual({ v: 1, seen: true });
});

test('깨진 값이면 한 번 보여 주고, 건너뛰면 새 형식으로 저장', async ({ app }) => {
  await app.context.addInitScript((k) => {
    // 준비 코드: 빈 페이지(about:blank)에는 저장소가 없다(2026-11-17 페이지 오류 검사로 드러남, 검사 내용은 그대로)
    if (!location.protocol.startsWith('http')) return;
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(k, '{oops');
      sessionStorage.setItem('seeded', '1');
    }
  }, ONBOARDING_KEY);
  await app.launchFirstRun();
  await app.waitForTag(T.ONBOARDING);
  await app.click(T.ONBOARDING_SKIP);
  await app.waitForTag(T.TAB_HOME);
  expect(await stored(app)).toBe('{"v":1,"seen":true}');
});

test('읽기에 실패하면 안내를 띄우지 않고 홈이 열린다', async ({ app }) => {
  await app.context.addInitScript((k) => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key === k) throw new Error('읽기 실패(테스트)');
      return get.call(this, key);
    };
  }, ONBOARDING_KEY);
  await app.launchFirstRun();
  await app.waitForTag(T.TAB_HOME);
  expect(await app.exists(T.ONBOARDING)).toBe(false);
});

test('PC 넓은 화면에서는 안내를 폰 폭(420)으로 가운데에', async ({ app }) => {
  app.page = await app.context.newPage();
  await app.page.setViewportSize(SIZES.pc);
  await app.launchFirstRun();
  await app.waitForTag(T.ONBOARDING);
  const box = (await app.node(T.ONBOARDING).boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(420);
  expect(Math.abs(box.x + box.width / 2 - SIZES.pc.width / 2)).toBeLessThanOrEqual(2);
});

test('넘겨도 제목 시작 높이가 같다', async ({ app }) => {
  await app.launchFirstRun();
  const tops: number[] = [];
  for (let i = 0; i < 3; i++) {
    tops.push((await app.node(T.ONBOARDING_TITLE).boundingBox())!.y);
    if (i < 2) await app.click(T.ONBOARDING_NEXT);
  }
  expect(new Set(tops).size, `제목 높이가 장마다 다름: ${tops}`).toBe(1);
});
