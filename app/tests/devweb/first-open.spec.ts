import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 개발 서버로 연 웹 첫 진입(크롬 시크릿 창처럼 저장된 것 없음)에서 페이지 오류가 없어야 한다.
 * 2026-11-17 담당자: "Cannot manually set color scheme, as dark mode is type 'media'" (color-scheme.js:46)
 */
for (const scheme of ['light', 'dark'] as const) {
  test(`개발 서버 첫 진입(${scheme}): 페이지 오류 없음, 시스템 라이트·다크를 따른다`, async ({ app }) => {
    const errors: string[] = [];
    app.page = await app.context.newPage();
    app.page.on('pageerror', (e) => errors.push(e.message));
    await app.page.emulateMedia({ colorScheme: scheme });
    await app.launchFirstRun();
    await app.waitForTag(T.ONBOARDING, 120_000); // 첫 번들은 오래 걸린다
    await app.page.waitForTimeout(1500);
    expect(errors, '페이지 오류').toEqual([]);
    // 시스템 설정을 따르는지: 안내 바탕색이 토큰 bg(라이트 #F5F1E8 / 다크 #141614)
    const bg = await app.page.evaluate(() => {
      let el: HTMLElement | null = document.querySelector('[data-testid="onboarding"]');
      while (el && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') el = el.parentElement;
      return el ? getComputedStyle(el).backgroundColor : '';
    });
    expect(bg).toBe(scheme === 'light' ? 'rgb(245, 241, 232)' : 'rgb(20, 22, 20)');
  });
}
