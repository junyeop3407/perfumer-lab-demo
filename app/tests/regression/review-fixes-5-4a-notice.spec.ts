import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 2026-11-17 담당자 결정: 취향 읽기가 끝내 실패하면 취향을 바꿀 때 "지금은 취향을 저장할 수 없어요"를 한 번.
 * (늦게 읽힘 안내는 웹 저장소가 바로 읽혀 화면으로 못 만듦 → unit/reviewFixes5_4a_notice.test.ts) 회귀 테스트 — 승인 목록 아님.
 */
test('읽기 실패 → 바꾸면 저장할 수 없다는 안내 한 번, 닫으면 다시 안 뜸', async ({ app }) => {
  await app.context.addInitScript((key) => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k: string) {
      if (k === key) throw new Error('읽기 실패(테스트)');
      return get.call(this, k);
    };
  }, 'scent.prefs');
  await app.launchApp();
  expect(await app.exists(T.PREFS_NOTICE), '바꾸기 전에는 조용히').toBe(false);

  await app.addDislikedNote('머스크', 'musk');
  await app.waitForTag(T.PREFS_NOTICE);
  await expect(app.node(T.PREFS_NOTICE)).toHaveText('지금은 취향을 저장할 수 없어요');

  await app.click(T.PREFS_NOTICE_CLOSE);
  await expect(app.page.getByTestId(T.PREFS_NOTICE)).toHaveCount(0);
  await app.addDislikedNote('패출', 'patchouli');
  expect(await app.exists(T.PREFS_NOTICE), '한 번만').toBe(false);
});

test('읽기가 정상이면 바꿔도 안내가 없다', async ({ app }) => {
  await app.launchApp();
  await app.addDislikedNote('머스크', 'musk');
  expect(await app.exists(T.PREFS_NOTICE)).toBe(false);
});
