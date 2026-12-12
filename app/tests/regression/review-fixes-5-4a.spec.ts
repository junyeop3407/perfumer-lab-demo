import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-4a QA 리뷰 중간 3·4 (2026-11-17 담당자 지시). 회귀 테스트 — 승인 목록 아님.
 */

/** 가짜 카탈로그에서 A3 조합(레몬·장미·샌달우드) 밖의 노트로 모든 향수를 덮는 불호 6개 */
const COVER_ALL: [string, string][] = [
  ['베르가', 'bergamot'],
  ['머스크', 'musk'],
  ['시더', 'cedarwood'],
  ['패출', 'patchouli'],
  ['자몽', 'grapefruit'],
  ['카다', 'cardamom'],
];

test('중간 4: 추천 0개가 불호 때문이면 [마이로 가기]가 나오고 누르면 마이로 간다', async ({ app }) => {
  await app.launchApp();
  for (const [q, key] of COVER_ALL) await app.addDislikedNote(q, key);
  await app.buildA3Blend();
  await app.goToSummary();
  await app.click(T.SHOW_RECS);
  await app.waitForTag(T.EMPTY_STATE);
  await expect(app.node(T.EMPTY_STATE)).toContainText('불호 노트 때문에');
  await app.click(T.RECS_TO_MY);
  await app.waitForTag(T.DISLIKE_SEARCH);
  await app.waitForTag(T.dislikedChip('patchouli'));
});

test('중간 4: 불호와 상관없이 추천이 있으면 [마이로 가기]가 없다', async ({ app }) => {
  await app.launchApp();
  await app.addDislikedNote('패출', 'patchouli');
  await app.buildA3Blend();
  await app.goToSummary();
  await app.showRecommendations();
  expect(await app.exists(T.RECS_TO_MY)).toBe(false);
});

test('중간 3: 취향을 읽지 못해도 앱은 열리고, 바꾼 취향으로 원래 파일을 덮어쓰지 않는다', async ({ app }) => {
  const original = JSON.stringify({ v: 1, disliked: ['patchouli'], preferred: [] });
  // 기기 저장소에서 취향 읽기만 실패하게 한다(다른 값은 그대로)
  await app.context.addInitScript(
    ([key, value]) => {
      // 준비 코드: 빈 페이지(about:blank)에는 저장소가 없다(2026-11-17 페이지 오류 검사로 드러남, 검사 내용은 그대로)
      if (!location.protocol.startsWith('http')) return;
      localStorage.setItem(key, value);
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k: string) {
        if (k === key) throw new Error('읽기 실패(테스트)');
        return get.call(this, k);
      };
    },
    ['scent.prefs', original],
  );
  await app.launchApp(); // 홈 탭이 보여야 한다(앱 전체가 빈 화면이 아님)
  await app.addDislikedNote('머스크', 'musk');
  // getItem은 막아 두었으니 저장소 내용을 직접 본다
  const all = await app.page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)) as Record<string, string>);
  expect(all['scent.prefs']).toBe(original);
});
