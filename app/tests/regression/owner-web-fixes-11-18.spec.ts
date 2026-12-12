import type { Page } from '@playwright/test';

import { WIDE_MIN_WIDTH } from '../../src/ui/layout';
import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 2026-11-18 담당자 웹 확인에서 나온 것 + 입력칸 확인. 회귀 테스트 — 승인 목록 아님.
 * 4-(a) 마이 PC: 설명이 16px가 되며 "불호 노트"·"선호 계열" 제목보다 커졌다 → PC 웹에서는 제목을 설명보다 크고 굵게
 * 4-(b) 오른쪽 패널(요약 미리보기, 노트 카드)이 왼쪽(본문 스크롤바)에 붙음 → 추천 상세 칸과 같은 왼쪽 여백
 * 2-(a) 한 줄 입력칸에 긴 글자를 넣어도 가로 밀림·커서 위치·페이지 가로 스크롤 문제 없음(keep-all 영향 확인)
 */

const style = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.fontSize), family: cs.fontFamily };
  });

// ---------- 4-(a) 마이 제목 > 설명 ----------

for (const width of [375, WIDE_MIN_WIDTH - 1, WIDE_MIN_WIDTH, 1440] as const) {
  test(`4-(a) ${width}: 마이 제목(불호 노트·선호 계열)이 설명보다 크다${width >= WIDE_MIN_WIDTH ? ', PC는 더 굵게' : ', 폰 배치는 지금 그대로'}`, async ({ app }) => {
    await app.launchAppWith({ width, height: 900 });
    await app.openTab(T.TAB_MY);
    await app.waitForTag('my:dislikeLead');
    for (const [title, lead] of [['my:dislikeTitle', 'my:dislikeLead'], ['my:preferTitle', 'my:preferLead']] as const) {
      const t = await style(app.page, title);
      const l = await style(app.page, lead);
      expect(t.size, `${title} ${t.size}px > ${lead} ${l.size}px`).toBeGreaterThan(l.size);
      if (width >= WIDE_MIN_WIDTH) {
        expect(t.family, '제목은 굵은 글꼴').toMatch(/SemiBold/);
        expect(l.family, '설명은 보통 글꼴').not.toMatch(/SemiBold|Medium/);
      } else {
        expect([t.size, l.size], '폰 배치는 지금 그대로(제목 14 · 설명 12)').toEqual([14, 12]);
      }
    }
  });
}

// ---------- 4-(b) 오른쪽 패널 왼쪽 여백 = 추천 상세 칸 ----------

/** 패널(screen:side) 왼쪽 끝에서 안쪽 내용(글자·카드)이 시작하기까지의 거리 */
async function sideInset(page: Page) {
  const side = page.getByTestId('screen:side').filter({ visible: true }).first();
  await expect(side).toBeVisible();
  return side.evaluate((el) => {
    const left = el.getBoundingClientRect().left;
    const xs = Array.from(el.querySelectorAll('*'))
      .filter((e) => e.getClientRects().length > 0 && (e as HTMLElement).innerText?.trim())
      .map((e) => e.getBoundingClientRect().left);
    return Math.round(Math.min(...xs) - left);
  });
}

/** 추천 PC 상세 칸의 왼쪽 안쪽 여백(스크롤 내용 상자 padding-left) */
async function recsDetailPadding(page: Page) {
  return page.getByTestId('recs:detailBody').evaluate((el) => parseFloat(getComputedStyle(el.parentElement!).paddingLeft));
}

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [WIDE_MIN_WIDTH, 1440, 1920] as const) {
    test(`4-(b) ${width} ${scheme}: 요약 미리보기·노트 카드 패널의 왼쪽 여백이 추천 상세 칸과 같다`, async ({ app }) => {
      await app.launchAppWith({ width, height: 900 }, scheme);
      await app.startNewBlend('citrus');
      await app.click(T.noteInfo('lemon'));
      await app.waitForTag(T.NOTE_CARD);
      const notes = await sideInset(app.page);
      await app.pickNote('top', 'lemon', 'strong');
      await app.goToSummary();
      const summary = await sideInset(app.page);
      await app.showRecommendations();
      await app.click(T.rec(1));
      await app.waitForTag(T.DETAIL_SCREEN);
      const recs = await recsDetailPadding(app.page);
      expect(recs).toBe(32);
      expect(summary, '요약 미리보기 패널').toBe(recs);
      expect(notes, '노트 카드 패널').toBe(recs);
    });
  }
}

// ---------- 2-(a) 한 줄 입력칸 ----------

const INPUT_TEXTS = {
  english40: 'Supercalifragilisticexpialidociousabcdef',
  koreanLong: '오늘은 상쾌한 시트러스와 부드러운 머스크가 어우러진 가벼운 향수를 찾고 있어요',
  mixed: 'Demo로즈Rose오드퍼퓸Intense머스크·파우더리',
} as const;

for (const width of [320, 375, 1440] as const) {
  test(`2-(a) ${width}: 검색칸에 긴 글자를 넣어도 칸 안에서만 밀리고 커서는 끝, 페이지 가로 스크롤 없음`, async ({ app }) => {
    await app.launchAppWith({ width, height: 800 });
    for (const [tab, id] of [[T.TAB_SEARCH, T.PERFUME_SEARCH], [T.TAB_MY, T.DISLIKE_SEARCH]] as const) {
      await app.openTab(tab);
      for (const [name, text] of Object.entries(INPUT_TEXTS)) {
        const input = app.node(id);
        await input.fill('');
        await input.click();
        await app.page.keyboard.type(text);
        const r = await input.evaluate((el) => {
          const i = el as HTMLInputElement;
          const box = i.getBoundingClientRect();
          return {
            tag: i.tagName,
            value: i.value,
            caret: i.selectionStart,
            // 커서(끝)가 보이도록 칸 안에서 스크롤됐는지: 보이는 오른쪽 끝 ≥ 내용 끝
            caretVisible: i.scrollWidth <= i.clientWidth + 1 || i.scrollLeft + i.clientWidth >= i.scrollWidth - 2,
            height: box.height,
            insideViewport: box.left >= -1 && box.right <= window.innerWidth + 1,
            pageScroll: (document.scrollingElement ?? document.documentElement).scrollWidth - window.innerWidth,
            wordBreak: getComputedStyle(i).wordBreak,
          };
        });
        const where = `${width} ${id} ${name}`;
        expect(r.tag, where).toBe('INPUT'); // 한 줄 입력칸(줄바꿈 없음)
        expect(r.value, where).toBe(text);
        expect(r.caret, `${where} 커서 위치`).toBe(text.length);
        expect(r.caretVisible, `${where} 커서가 보이는 곳`).toBe(true);
        expect(r.height, `${where} 칸 높이(한 줄)`).toBeLessThanOrEqual(56);
        expect(r.insideViewport, `${where} 칸이 화면 안`).toBe(true);
        expect(r.pageScroll, `${where} 페이지 가로 스크롤`).toBeLessThanOrEqual(1);
      }
      await app.node(id).fill('');
    }
  });
}
