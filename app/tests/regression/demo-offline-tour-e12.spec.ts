import { S } from '../../src/strings.ko';
import { DEMO_MODE, expect, T, test } from '../acceptance/harness/acceptanceTest';

/**
 * E-12(2026-12-12): 데모 웹을 연 뒤 인터넷을 끊고 모든 화면을 한 바퀴 — 흰 화면·무한 로딩·오류 화면이 없어야 한다.
 * 회귀 테스트 — 승인 목록 아님. (승인 E2는 조합·추천·상세·검색까지만 본다)
 * 2026-12-12 리뷰 보강(담당자 OK):
 *  - 끊은 직후 같은 사이트·바깥 요청이 둘 다 실제로 실패하는지 먼저 확인(끊기가 안 먹으면 "끊은 뒤에도 된다"를 못 본다)
 *  - 화면마다 그 화면 이름표(testID)로 확인하고, 정해진 오류 문구(앱 문구 + expo-router 기본 오류 화면)가 없는지 본다
 *  - 한계: 앱을 다 받아 둔 뒤 끊으므로, 처음 여는 순간부터 오프라인인 경우는 이 테스트가 보지 않는다
 */
const LOADING = [S.catalogLoading, S.recsPrefsLoading, S.libraryLoading, S.libFavLoading];
const ERRORS = [
  S.catalogError, S.libraryRestoreFailed, S.favoritesRestoreFailed, S.perfumeMissing,
  'Something went wrong', 'Unmatched Route', "This screen doesn't exist", 'Loading module',
];

test('데모 웹: 열고 나서 인터넷을 끊어도 홈·노트·요약·추천·상세·찾기·보관함(조합·찜)·마이·앱 안내가 모두 뜬다', async ({ app }) => {
  test.skip(!DEMO_MODE, '데모 모드 전용');
  const problems: string[] = [];
  const shows = async (where: string, tag: string) => {
    await app.waitForTag(tag);
    await expect
      .poll(async () => {
        const t = await app.screenText();
        const bad = [...LOADING, ...ERRORS].filter((s) => t.includes(s));
        return bad.length ? `${where}: ${bad.join(' / ')}` : 'ok';
      }, { message: `${where}: 로딩이 3초 안에 안 끝나거나 오류 문구가 보임`, timeout: 3_000 })
      .toBe('ok');
  };
  // 같은 사이트 주소(캐시 안 쓰게 매번 바꿈)를 직접 불러 본다 — 끊기 전엔 되고, 끊은 뒤엔 실패해야 "끊김"이 실제로 적용된 것
  const probe = () => app.page.evaluate(() => fetch(`/?probe=${Date.now()}`, { cache: 'no-store' }).then(() => 'ok', () => 'fail'));

  await app.launchApp();
  expect(await probe(), '끊기 전에는 같은 사이트 요청이 되어야 함(검사 자체 확인)').toBe('ok');
  await app.goOffline();
  expect(await probe(), '인터넷 끊기가 적용되지 않음').toBe('fail');
  // 검사용 요청이 남긴 콘솔 오류는 빼고, 여기부터 앱이 내는 오류만 모은다
  app.page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  app.page.on('console', (m) => { if (m.type() === 'error') problems.push(`console.error: ${m.text()}`); });

  await shows('홈', T.NEW_BLEND);
  await app.buildA3Blend();
  await shows('노트 고르기', T.TO_SUMMARY);
  await app.goToSummary();
  await shows('요약', T.SUMMARY_SCREEN);
  await app.click(T.SAVE_BLEND);
  await app.type(T.BLEND_NAME_FIELD, '오프라인 데모');
  await app.click(T.CONFIRM_SAVE);
  await app.showRecommendations();
  await shows('추천', T.rec(1));
  await app.click(T.rec(1));
  await shows('상세', T.DETAIL_SCREEN);
  await app.click(T.FAVORITE_TOGGLE);
  await app.openTab(T.TAB_SEARCH);
  await app.type(T.PERFUME_SEARCH, 'Verte');
  await shows('찾기', T.searchResult('T003'));
  await app.openTab(T.TAB_LIBRARY);
  await shows('보관함 조합', T.libBlend('오프라인 데모'));
  await app.click(T.LIB_FAVORITES);
  await shows('보관함 찜', T.LIB_FAV_COUNT);
  await app.openTab(T.TAB_MY);
  await shows('마이', 'my:appInfo');
  await app.click('my:replayOnboarding');
  await shows('앱 안내', T.ONBOARDING);
  await app.click(T.ONBOARDING_SKIP);
  await shows('마이(안내 닫은 뒤)', 'my:appInfo');
  expect(problems, '화면 오류·콘솔 오류').toEqual([]);
});
