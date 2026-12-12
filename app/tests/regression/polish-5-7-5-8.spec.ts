
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { DEMO_MODE, expect, T, test } from '../acceptance/harness/acceptanceTest';

const APP_VERSION: string = JSON.parse(readFileSync(path.resolve(__dirname, '../../app.json'), 'utf8')).expo.version;
const SAMPLE = path.resolve(__dirname, '../../assets/catalog/catalog.sample.json.gz');

/**
 * 5-7·5-8 짧은 것(2026-12-12 담당자 OK). 회귀 테스트 — 승인 목록 아님.
 * 5-7: 데모에선 데이터 출처·앱 정보 대신 "가상 데이터로 만든 데모" 안내 · 마이 → [앱 안내 다시 보기] · 선호 3/3이면 나머지 흐리게
 * 5-8: 입력칸 id·autocomplete(크롬 Issues) · 웹 스크롤바 얇게
 */
const INFO = 'my:appInfo';
const REPLAY = 'my:replayOnboarding';

test('데모(샘플 카탈로그): 마이 아래 "가상 데이터로 만든 데모" 안내와 앱 버전, 추천·상세의 출처 줄도 같은 안내', async ({ app, context }) => {
  test.skip(!DEMO_MODE, '데모 모드 전용');
  // 공개 데모와 같게 샘플 카탈로그로(가짜 테스트 카탈로그는 출처가 Parfumo — 승인 B6). 나중에 건 route가 먼저 잡힌다
  const body = readFileSync(SAMPLE);
  await context.route((u) => u.pathname === '/catalog.json.gz', (r) => r.fulfill({ status: 200, contentType: 'application/gzip', body }));
  await app.launchApp();
  await app.openTab(T.TAB_MY);
  await expect(app.node(INFO)).toContainText('가상 데이터로 만든 데모예요');
  await expect(app.node(INFO)).toContainText(`버전 ${APP_VERSION}`);
  await app.buildA3Blend();
  await app.goToSummary();
  await app.showRecommendations();
  expect(await app.screenText()).toContain('가상 데이터로 만든 데모');
  await app.click(T.rec(1));
  await app.waitForTag(T.DETAIL_SCREEN);
  expect(await app.screenText()).toContain('가상 데이터로 만든 데모');
});

test('마이 → [앱 안내 다시 보기] → 첫 실행 안내 1장 → 건너뛰면 마이로 돌아옴', async ({ app }) => {
  await app.launchApp();
  await app.openTab(T.TAB_MY);
  await app.click(REPLAY);
  await app.waitForTag(T.ONBOARDING);
  await app.click(T.ONBOARDING_SKIP);
  await app.waitForTag('my:preferTitle');
  expect(await app.exists(T.ONBOARDING)).toBe(false);
});

test('선호 계열 3/3이면 고르지 않은 계열은 흐리게, 하나를 빼면 다시 또렷하게', async ({ app }) => {
  await app.launchApp();
  await app.openTab(T.TAB_MY);
  const ids = await app.page.locator('[data-testid^="my:preferred:"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
  expect(ids.length).toBeGreaterThan(3);
  const opacity = (id: string) => app.node(id).evaluate((el) => Number(getComputedStyle(el).opacity));
  for (const id of ids.slice(0, 3)) await app.click(id);
  for (const id of ids.slice(0, 3)) expect(await opacity(id), id).toBe(1);
  for (const id of ids.slice(3)) expect(await opacity(id), id).toBeLessThan(0.7);
  await app.click(ids[0]);
  for (const id of ids) expect(await opacity(id), id).toBe(1);
});

test('입력칸마다 id와 autocomplete가 있다(크롬 Issues "id or name"·자동 완성)', async ({ app }) => {
  await app.launchApp();
  const check = async (where: string) => {
    const bad = await app.page.locator('input:visible, textarea:visible').evaluateAll((els) =>
      els.filter((e) => !e.id || !e.getAttribute('autocomplete')).map((e) => e.outerHTML.slice(0, 120)),
    );
    const n = await app.page.locator('input:visible, textarea:visible').count();
    expect(n, `${where}: 입력칸이 있어야 함`).toBeGreaterThan(0);
    expect(bad, where).toEqual([]);
  };
  await app.openTab(T.TAB_SEARCH);
  await check('향수 찾기');
  await app.openTab(T.TAB_MY);
  await check('마이');
  await app.buildA3Blend();
  await check('노트 고르기');
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await app.waitForTag(T.BLEND_NAME_FIELD);
  await check('저장 창');
  // 보관함 이름 바꾸기 칸(RenameField)은 여는 길이 길어 소스로 확인(QA 리뷰 낮음)
  const lib = readFileSync(path.resolve(__dirname, '../../app/(tabs)/library/index.tsx'), 'utf8');
  const field = lib.slice(lib.indexOf('function RenameField'));
  expect(field).toMatch(/\bid="blend-rename"/);
  expect(field).toMatch(/autoComplete="off"/);
});

test('웹 스크롤바는 얇게(scrollbar-width: thin)', async ({ app }) => {
  await app.launchApp();
  await app.openTab(T.TAB_MY);
  const widths = await app.page.evaluate(() =>
    [...document.querySelectorAll('div')]
      .filter((d) => ['auto', 'scroll'].includes(getComputedStyle(d).overflowY))
      .map((d) => getComputedStyle(d).scrollbarWidth),
  );
  expect(widths.length).toBeGreaterThan(0);
  expect([...new Set(widths)]).toEqual(['thin']);
});
