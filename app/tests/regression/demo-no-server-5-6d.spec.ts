import { expect, T, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6d 데모 모드(2026-12-12): 웹 데모는 서버를 부르지 않는다 — 같은 사이트(테스트 웹 서버) 밖으로 나간 요청이 0개.
 * 가짜 서버(fake.scent.test)·Supabase·글꼴 CDN 등 무엇이든 밖으로 나가면 실패. 회귀 테스트 — 승인 목록 아님.
 */
test('웹 데모는 서버를 부르지 않는다: 홈·조합·추천·상세·찜·찾기·보관함·마이를 한 바퀴 돌아도 밖으로 나간 요청 0개', async ({ app, context }) => {
  const outside: string[] = [];
  let inside = 0; // 검사가 헛돌지 않게: 같은 사이트 요청(앱 파일·카탈로그)은 있어야 한다
  context.on('request', (r) => {
    const u = r.url();
    if (u.startsWith('data:') || u.startsWith('blob:')) return;
    if (new URL(u).host !== 'localhost:4317') outside.push(`${r.method()} ${u}`);
    else inside++;
  });
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await app.showRecommendations();
  await app.click(T.rec(1));
  await app.waitForTag(T.DETAIL_SCREEN);
  await app.click(T.FAVORITE_TOGGLE);
  await app.openPerfumeBySearch('Lumière', 'T001');
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.LIBRARY_SCREEN);
  await app.click(T.LIB_FAVORITES);
  await app.openTab(T.TAB_MY);
  await app.addDislikedNote('patch', 'patchouli');
  await app.restartApp();
  await app.page.waitForTimeout(1500); // 시작 뒤 늦게 나가는 요청(카탈로그 새 버전 확인 등)까지 기다림
  expect(inside, '같은 사이트 요청이 있어야 함(앱이 실제로 떴는지)').toBeGreaterThan(0);
  expect(outside).toEqual([]);
});
