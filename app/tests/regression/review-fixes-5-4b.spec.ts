import { SIZES, T, expect, test } from '../acceptance/harness/acceptanceTest';

/** 5-4b QA 리뷰 지적(2026-11-17). 회귀 테스트 — 승인 목록 아님 */

test('안내가 나오기 전에 홈이 잠깐이라도 보이지 않는다', async ({ app }) => {
  await app.context.addInitScript(() => {
    const w = window as unknown as { __homeSeen: boolean };
    w.__homeSeen = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="onboarding"]')) return;
      if (document.querySelector('[data-testid="tab:home"]')) w.__homeSeen = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await app.launchFirstRun();
  await app.waitForTag(T.ONBOARDING);
  expect(await app.page.evaluate(() => (window as unknown as { __homeSeen: boolean }).__homeSeen)).toBe(false);
});

test('글자 200%(작은 화면)에서도 장마다 제목 시작 높이가 같고, 넘기면 맨 위부터 보인다', async ({ app }) => {
  app.page = await app.context.newPage();
  await app.page.setViewportSize(SIZES.smallPhoneFont200);
  await app.launchFirstRun();
  await app.waitForTag(T.ONBOARDING);
  const tops: number[] = [];
  for (let i = 0; i < 3; i++) {
    // 내용을 끝까지 내린 뒤 넘긴다 → 다음 장은 맨 위(제목)부터 보여야 한다
    const title = app.node(T.ONBOARDING_TITLE);
    await expect(title).toBeVisible();
    tops.push((await title.boundingBox())!.y);
    const moved = await title.evaluate((el) => {
      const s = scrollerOf(el);
      s.scrollTop = 10_000;
      return s.scrollTop;
    });
    expect(moved, '내용이 스크롤되지 않음(테스트가 헛돎)').toBeGreaterThan(0);
    if (i < 2) await app.click(T.ONBOARDING_NEXT);
  }
  expect(new Set(tops).size, `제목 높이: ${tops}`).toBe(1);
});

test('큰 글씨(최대 2배)에서도 1장 층 이름(TOP·MIDDLE·BASE)이 한 줄로 — 쪼개지지 않고, 카드가 옆으로 넘치지 않는다', async ({ app }) => {
  // 2026-11-17 담당자 폰(글꼴 최대): "MIDD / LE". 웹은 시스템 글꼴 배율이 없어, 안내 카드 안 모든 글자(층 이름·노트 이름·약중강)를
  // 2배로 키워 같은 상황을 만든다(QA 리뷰 재확인: 층 이름만 키우면 옆 칸이 줄어드는 영향을 못 봄)
  app.page = await app.context.newPage();
  await app.page.setViewportSize(SIZES.smallPhone);
  await app.launchFirstRun();
  await app.waitForTag(T.ONBOARDING);
  // 층 이름은 글자 크기만 2배(칸 너비는 그대로 — zoom을 쓰면 칸까지 커져 쪼개짐이 재현되지 않음), 옆 글자들은 zoom 2배
  await app.page.addStyleTag({
    content:
      '[data-testid^="onboarding:layer:"]{font-size:24px!important;line-height:32px!important;letter-spacing:2.88px!important}' +
      '[data-testid^="onboarding:layer:"] ~ * [dir="auto"]{zoom:2}',
  });
  for (const layer of ['TOP', 'MIDDLE', 'BASE']) {
    const label = app.node(T.onboardingLayer(layer));
    await expect(label, `${layer} 층 이름이 없음`).toBeVisible();
    const lines = await label.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines, `${layer}가 여러 줄`).toBe(1);
    const overflow = await label.evaluate((el) => {
      const row = el.parentElement!;
      const card = row.parentElement!;
      return card.scrollWidth - card.clientWidth;
    });
    expect(overflow, `${layer} 줄이 카드 밖으로 넘침`).toBeLessThanOrEqual(1);
  }
});
