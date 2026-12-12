import { T, expect, test } from './harness/acceptanceTest';

/**
 * 승인 목록 D 데모판 (docs/tests.md D1d·D2d, 2026-11-19 담당자 지시). Plan B 데모는 로그인 없이 기기에만 저장한다(결정 ④⑤).
 * 원래 로그인판 D1·D2(d-save.spec.ts)는 5-5(로그인)용으로 남고, 데모 모드에서는 이유를 달고 건너뛴다.
 * D1d의 "찜" 부분과 D3d는 5-6c(찜, 2026-11-20)에서 더했다.
 */
test.describe('D. 저장 (데모: 로그인 없이 기기 저장)', () => {
  test('D1d 로그인 없이 조합 저장을 누르면 로그인 화면 없이 기기에 저장된다', async ({ app }) => {
    await app.launchApp();
    await app.buildA3Blend();
    await app.goToSummary();
    await app.click(T.SAVE_BLEND);
    await app.click(T.CONFIRM_SAVE);
    await app.waitForTag(T.SAVED_NOTICE);
    expect(await app.exists(T.LOGIN_SCREEN)).toBe(false);

    await app.openPerfumeBySearch('Lumière', 'T001');
    await app.click(T.FAVORITE_TOGGLE);
    expect(await app.exists(T.LOGIN_SCREEN)).toBe(false);

    await app.restartApp(); // 기기에 남았는지
    await app.openTab(T.TAB_LIBRARY);
    await app.click(T.LIB_BLENDS);
    await app.waitForTag(T.libBlend('조합 1'));
    await app.click(T.LIB_FAVORITES);
    await app.waitForTag(T.libFavorite('T001'));
  });

  test('D3d 찜하면 보관함 "찜"에 생기고 다시 눌러 풀면 사라진다', async ({ app }) => {
    await app.launchApp();
    await app.openPerfumeBySearch('Lumière', 'T001');
    await app.click(T.FAVORITE_TOGGLE);
    await app.openTab(T.TAB_LIBRARY);
    await app.click(T.LIB_FAVORITES);
    await app.waitForTag(T.libFavorite('T001'));

    await app.openPerfumeBySearch('Lumière', 'T001');
    await app.click(T.FAVORITE_TOGGLE);
    await app.openTab(T.TAB_LIBRARY);
    await app.click(T.LIB_FAVORITES);
    await app.waitUntil(async () => !(await app.exists(T.libFavorite('T001'))));
  });

  test('D2d 조합에 이름을 붙여 저장하면 보관함 "조합"에 그 이름으로 보인다', async ({ app }) => {
    await app.launchApp();
    await app.buildA3Blend();
    await app.goToSummary();
    await app.click(T.SAVE_BLEND);
    await app.type(T.BLEND_NAME_FIELD, '봄 산책');
    await app.click(T.CONFIRM_SAVE);
    await app.waitForTag(T.SAVED_NOTICE);

    await app.restartApp();
    await app.openTab(T.TAB_LIBRARY);
    await app.click(T.LIB_BLENDS);
    await app.waitForTag(T.libBlend('봄 산책'));
  });
});
