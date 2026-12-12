import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

import { T, TEST_CATALOG_PATH, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 2026-11-15 담당자 결정(Q1, QA 낮음-1): 겹친 노트가 없는 향수 상세의 문구를 등급에 맞춘다.
 * "참고" → "어코드 구성이 일부 겹쳐요. 비슷한 방향을 참고해 보세요." / 그 밖 → "겹친 노트는 없지만 어코드 구성이 비슷해요"
 */
const REFERENCE_TEXT = '어코드 구성이 일부 겹쳐요. 비슷한 방향을 참고해 보세요.';
const SIMILAR_TEXT = '겹친 노트는 없지만 어코드 구성이 비슷해요';

test('겹친 노트 없는 상세 문구는 등급에 맞게(참고 / 비슷 이상)', async ({ app }) => {
  const fixture = JSON.parse(gunzipSync(readFileSync(TEST_CATALOG_PATH)).toString('utf-8')) as {
    perfumes: { brand: string; name: string; top: string[]; middle: string[]; base: string[] }[];
  };
  const sharesCedar = (brand: string, name: string) => {
    const p = fixture.perfumes.find((x) => x.brand === brand && x.name === name);
    if (!p) throw new Error(`가짜 카탈로그에 없는 향수: ${brand} ${name}`);
    return [...p.top, ...p.middle, ...p.base].includes('cedarwood');
  };

  await app.launchApp();
  await app.startNewBlend('woody');
  await app.pickNote('top', 'cedarwood');
  await app.goToSummary();
  await app.showRecommendations();

  // 겹친 노트 없는 추천을 등급별로 하나씩 찾는다
  const byGrade = new Map<'reference' | 'other', number>();
  for (let rank = 1; rank <= 10; rank++) {
    await app.scrollToFind(T.REC_LIST, T.rec(rank));
    if (sharesCedar(await app.textOf(T.recBrand(rank)), await app.textOf(T.recName(rank)))) continue;
    // 등급은 배지에서 읽는다(카드 다른 문구에 "참고"가 들어가도 잘못 나누지 않게, 2026-11-15 QA 리뷰)
    const kind = (await app.textOf(T.recGrade(rank))).trim() === '참고' ? 'reference' : 'other';
    if (!byGrade.has(kind)) byGrade.set(kind, rank);
  }
  // 헛돌지 않게: "참고" 등급이면서 겹친 노트 없는 추천이 적어도 하나 있어야 한다
  // ("비슷 이상"이면서 겹친 노트 없는 추천은 가짜 카탈로그에 없어 화면에서는 못 돈다 → 문구 선택은 unit/reviewFixesQ1.test.ts가 세 경우 모두 확인, 2026-11-15 QA 리뷰)
  expect(byGrade.has('reference'), '"참고"이면서 겹친 노트 없는 추천이 없음 — 가짜 카탈로그·조합을 바꿔야 함').toBe(true);

  for (const [kind, rank] of byGrade) {
    await app.scrollToFind(T.REC_LIST, T.rec(rank));
    await app.click(T.rec(rank));
    await app.waitForTag(T.DETAIL_SCREEN);
    const matched = app.node(T.MATCHED_NOTES);
    if (kind === 'reference') {
      await expect(matched, `${rank}위(참고)`).toContainText(REFERENCE_TEXT);
      await expect(matched).not.toContainText(SIMILAR_TEXT);
    } else {
      await expect(matched, `${rank}위(비슷 이상)`).toContainText(SIMILAR_TEXT);
    }
    await app.page!.goBack();
    await app.waitForTag(T.REC_LIST);
  }
});
