import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

import type { Page } from '@playwright/test';

import { WIDE_MIN_WIDTH } from '../../src/ui/layout';
import { TEST_CATALOG_PATH, T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * Plan B 공개 전 필수 수정 3개(docs/plan_b_portfolio.md 6-7, 2026-11-18 담당자 OK). 회귀 테스트 — 승인 목록 아님.
 * (a) 웹 한국어 단어 중간 줄바꿈 막기(keep-all) + 긴 글자가 칸을 뚫고 나가지 않기(overflow-wrap: anywhere)
 * (b) 넓은 화면에서 본문 가운데 정렬(웹만)  (c) 마이 설명 글씨 PC 16px(WIDE_MIN_WIDTH부터, 웹만)
 * 폭: 320 / 375 / 768 / 1023 / 1024 / 1440 / 1920, 라이트·다크, 1440 화면의 200% 확대 = 720×450.
 */
const WIDTHS = [320, 375, 768, 1023, 1024, 1440, 1920] as const;
const ZOOM200_OF_1440 = { width: 720, height: 450 };

// ---------- 넣어서 볼 글자 (가짜 카탈로그를 고쳐서 내보낸다) ----------
const LONG40 = 'Supercalifragilisticexpialidociousabcdef';
const URL_NAME = 'https://example.invalid/perfumes/notes/very-long-path-without-any-spaces';
const MIXED = 'Demo 로즈 Rose 오드퍼퓸 Intense 머스크·파우더리';
const WORST = {
  T001: { name: LONG40 },
  T002: { name: URL_NAME },
  T003: { brand: 'X', name: 'Y' },
  T004: { name: MIXED },
} as const;

function worstCatalog(): Buffer {
  const c = JSON.parse(gunzipSync(readFileSync(TEST_CATALOG_PATH)).toString('utf-8'));
  for (const p of c.perfumes) Object.assign(p, WORST[p.key as keyof typeof WORST] ?? {});
  const note = c.notes.find((n: { tier: string }) => n.tier === 'browse');
  note.nameEn = 'Iso-e-super';
  note.nameKo = 'iso-e-super';
  return gzipSync(Buffer.from(JSON.stringify(c), 'utf-8'));
}

async function useWorstCatalog(page: Page) {
  const body = worstCatalog();
  // 준비 코드의 가짜 카탈로그보다 나중에 등록 → 이쪽이 먼저 답한다
  await page.context().route(
    (url) => url.pathname === '/catalog.json.gz',
    (route) => route.fulfill({ status: 200, contentType: 'application/gzip', body }),
  );
}

// ---------- 브라우저 안 검사 ----------

/**
 * 글자가 자기 칸·잘라 내는 상자·화면 밖으로 나간 곳.
 * 일부러 가로로 스크롤하는 상자(overflowX auto/scroll이면서 가로로 넘치는 상자) 안만 뺀다.
 * react-native-web의 세로 ScrollView는 overflowX: hidden이라 "잘라 내는 상자"로 보고 그 오른쪽 끝과 비교한다(리뷰 11-18 중간).
 */
function overflowing(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const out: string[] = [];
    const doc = document.scrollingElement ?? document.documentElement;
    if (doc.scrollWidth > vw + 1) out.push(`(화면이 옆으로 ${doc.scrollWidth - vw}px 넘침)`);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[dir="auto"]'))) {
      if (!el.innerText?.trim() || el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      let clip: Element | null = null;
      let hscroll = false;
      for (let p = el.parentElement; p && !clip; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (/(auto|scroll)/.test(ox) && p.scrollWidth > p.clientWidth + 1) hscroll = true;
        if (ox !== 'visible') clip = p;
      }
      if (hscroll) continue;
      const r = el.getBoundingClientRect();
      const right = Math.min(vw, clip ? clip.getBoundingClientRect().left + clip.clientWidth : vw);
      const left = Math.max(0, clip ? clip.getBoundingClientRect().left : 0);
      if (el.scrollWidth > el.clientWidth + 1) out.push(`칸 넘침: ${el.innerText.slice(0, 40)}`);
      else if (r.right > right + 1 || r.left < left - 1) out.push(`잘림: ${el.innerText.slice(0, 40)} (${Math.round(r.left)}..${Math.round(r.right)} / ${Math.round(left)}..${Math.round(right)})`);
    }
    return out;
  });
}

/**
 * 두 줄에 걸쳐 나뉜 한글 낱말(12글자 이하). 칸 폭으로 예외를 두지 않는다: overflow-wrap: anywhere는 가로 배치에서 칸을
 * 한 글자 폭까지 줄일 수 있어서, "칸보다 긴 낱말이라 어쩔 수 없음"으로 빼면 이번 수정이 만든 깨짐을 놓친다(리뷰 11-18 중간).
 */
function koreanWordsSplit(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[dir="auto"]'))) {
      if (el.getClientRects().length === 0) continue;
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const text = node.textContent ?? '';
        for (const m of text.matchAll(/\S+/g)) {
          if (!/[가-힣]/.test(m[0]) || m[0].length < 2 || m[0].length > 12) continue;
          const range = document.createRange();
          range.setStart(node, m.index!);
          range.setEnd(node, m.index! + m[0].length);
          const rects = Array.from(range.getClientRects()).filter((x) => x.width > 0);
          const lines = new Set(rects.map((x) => Math.round(x.top)));
          if (lines.size > 1) out.push(m[0]);
        }
      }
    }
    return out;
  });
}

/** 본문 틀(screen:body)과 그 스크롤 영역의 위치 */
async function bodyBox(page: Page) {
  const body = page.getByTestId('screen:body').filter({ visible: true }).first();
  await expect(body).toBeVisible();
  return body.evaluate((el) => {
    let s: HTMLElement | null = el.parentElement;
    while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement;
    const area = (s ?? document.documentElement).getBoundingClientRect();
    const areaWidth = s ? s.clientWidth : window.innerWidth;
    const b = el.getBoundingClientRect();
    return { areaLeft: area.left, areaCenter: area.left + areaWidth / 2, left: b.left, center: b.left + b.width / 2, width: b.width };
  });
}

const fontPx = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

// ---------- (a) 줄바꿈 ----------

test('(a) 웹 글자에 keep-all·overflow-wrap: anywhere가 실제로 걸린다(react-native-web이 덮어쓰지 않음)', async ({ app }) => {
  await app.launchAppWith({ width: 375, height: 800 });
  await app.openTab(T.TAB_MY);
  const styles = await app.page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[dir="auto"]'))
      .filter((el) => el.innerText?.trim() && el.getClientRects().length > 0)
      .map((el) => `${getComputedStyle(el).wordBreak}/${getComputedStyle(el).overflowWrap}`),
  );
  expect(styles.length).toBeGreaterThan(3);
  expect(new Set(styles)).toEqual(new Set(['keep-all/anywhere']));
});

for (const width of [320, 375] as const) {
  test(`(a) ${width}: 한글 낱말이 중간에서 끊기지 않는다(안내 3장·마이·홈)`, async ({ app, context }) => {
    app.page = await context.newPage();
    await app.page.setViewportSize({ width, height: 700 });
    await app.launchFirstRun();
    await app.waitForTag(T.ONBOARDING);
    for (let i = 0; i < 3; i++) {
      expect(await koreanWordsSplit(app.page), `안내 ${i + 1}장`).toEqual([]);
      if (i < 2) await app.click(T.ONBOARDING_NEXT);
    }
    await app.click(T.ONBOARDING_START);
    await app.waitForTag(T.TAB_HOME);
    expect(await koreanWordsSplit(app.page), '홈').toEqual([]);
    await app.openTab(T.TAB_MY);
    await app.waitForTag('my:dislikeLead');
    expect(await koreanWordsSplit(app.page), '마이').toEqual([]);
    // 노트 목록·요약·추천 카드·상세의 한글 이름과 칩·버튼 줄 (리뷰 11-18 중간)
    await app.startNewBlend('citrus', 'floral');
    expect(await koreanWordsSplit(app.page), '노트 목록').toEqual([]);
    await app.pickNote('top', 'lemon', 'strong');
    await app.pickNote('middle', 'rose', 'medium');
    await app.pickNote('base', 'sandalwood', 'weak');
    expect(await koreanWordsSplit(app.page), '노트 목록(고른 뒤)').toEqual([]);
    await app.goToSummary();
    expect(await koreanWordsSplit(app.page), '조합 요약').toEqual([]);
    await app.showRecommendations();
    expect(await koreanWordsSplit(app.page), '추천 카드').toEqual([]);
    await app.click(T.rec(1));
    await app.waitForTag(T.DETAIL_SCREEN);
    expect(await koreanWordsSplit(app.page), '상세').toEqual([]);
  });

  test(`(a) ${width}: 긴 영어·URL·1글자·한영 섞인 이름·iso-e-super가 칸을 뚫지 않는다`, async ({ app, context }) => {
    app.page = await context.newPage();
    await useWorstCatalog(app.page);
    await app.launchAppWith({ width, height: 700 });
    for (const [key, query] of [['T001', 'Supercal'], ['T002', 'example'], ['T003', 'Y'], ['T004', '로즈']] as const) {
      await app.openTab(T.TAB_SEARCH);
      await app.type(T.PERFUME_SEARCH, query);
      await app.waitForTag(T.searchResult(key));
      expect(await overflowing(app.page), `${key} 찾기 결과`).toEqual([]);
      await app.click(T.searchResult(key));
      await app.waitForTag(T.DETAIL_SCREEN);
      expect(await overflowing(app.page), `${key} 상세`).toEqual([]);
      await app.assertNoClippedText(`${key} 상세 ${width}`);
      await app.page.goBack();
    }
    await app.openTab(T.TAB_MY);
    await app.type(T.DISLIKE_SEARCH, 'iso');
    expect(await overflowing(app.page), 'iso-e-super 노트 검색').toEqual([]);
  });
}

test('(a) 망가뜨려 보기: 줄바꿈 규칙을 끄면 긴 이름 넘침 검사가 실제로 잡는다(검사가 헛돌지 않음)', async ({ app, context }) => {
  app.page = await context.newPage();
  await useWorstCatalog(app.page);
  await app.launchAppWith({ width: 320, height: 700 });
  await app.page.addStyleTag({ content: '[dir="auto"]{overflow-wrap:normal!important;word-wrap:normal!important;word-break:keep-all!important}' });
  await app.openPerfumeBySearch('Supercal', 'T001');
  expect((await overflowing(app.page)).length, '40자 영어 이름이 넘쳐야 함').toBeGreaterThan(0);
});

// ---------- (b) 가운데 정렬 · (c) 마이 설명 글씨 ----------

/** testID 상자의 가운데와, 그 상자를 담은 영역(부모)의 가운데 */
async function centerIn(page: Page, id: string) {
  const el = page.getByTestId(id).filter({ visible: true }).first();
  await expect(el).toBeVisible();
  return el.evaluate((e) => {
    const p = e.parentElement!;
    const cs = getComputedStyle(p);
    const pr = p.getBoundingClientRect();
    const innerLeft = pr.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const innerWidth = p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const b = e.getBoundingClientRect();
    return { center: b.left + b.width / 2, areaCenter: innerLeft + innerWidth / 2, offset: b.left - innerLeft };
  });
}

for (const width of [375, 1023, 1440] as const) {
  test(`(b) ${width}: 노트 고르기 아래 막대 안쪽이 본문과 같이 가운데(폰 폭은 그대로 왼쪽)`, async ({ app }) => {
    await app.launchAppWith({ width, height: 900 });
    await app.startNewBlend('citrus');
    const c = await centerIn(app.page, 'notes:footerBody');
    expect(Math.abs(c.center - c.areaCenter), JSON.stringify(c)).toBeLessThanOrEqual(2);
    if (width < 688) expect(Math.round(c.offset)).toBe(0);
  });
}

for (const width of [1024, 1440, 1920] as const) {
  test(`(b) ${width}: 추천 PC 배치의 상세 칸이 가운데`, async ({ app }) => {
    await app.launchAppWith({ width, height: 900 });
    await app.startNewBlend('citrus');
    await app.pickNote('top', 'lemon', 'strong');
    await app.goToSummary();
    await app.showRecommendations();
    await app.click(T.rec(1));
    await app.waitForTag(T.DETAIL_SCREEN);
    const c = await centerIn(app.page, 'recs:detailBody');
    expect(Math.abs(c.center - c.areaCenter), JSON.stringify(c)).toBeLessThanOrEqual(2);
  });
}

for (const scheme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`(b)(c) ${width} ${scheme}: 본문이 가운데, 마이 설명 글씨 ${width >= WIDE_MIN_WIDTH ? 16 : 12}px`, async ({ app }) => {
      await app.launchAppWith({ width, height: 900 }, scheme);
      await app.openTab(T.TAB_MY);
      const box = await bodyBox(app.page);
      expect(Math.abs(box.center - box.areaCenter), `본문 중심 ${box.center} / 영역 중심 ${box.areaCenter}`).toBeLessThanOrEqual(2);
      if (box.width < 640) expect(Math.round(box.left - box.areaLeft), '좁은 화면은 지금처럼 왼쪽 여백 24').toBe(24);
      const want = width >= WIDE_MIN_WIDTH ? 16 : 12;
      expect(await fontPx(app.page, 'my:dislikeLead')).toBe(want);
      expect(await fontPx(app.page, 'my:preferLead')).toBe(want);
      expect(await overflowing(app.page)).toEqual([]);
    });
  }
}

test('(b) 넓은 화면: 홈·찾기도 본문이 가운데(1440)', async ({ app }) => {
  await app.launchAppWith({ width: 1440, height: 900 });
  for (const tab of [T.TAB_HOME, T.TAB_SEARCH]) {
    await app.openTab(tab);
    const box = await bodyBox(app.page);
    expect(Math.abs(box.center - box.areaCenter), `${tab}`).toBeLessThanOrEqual(2);
  }
});

test('(a)(b)(c) 1440 화면 200% 확대(= 720×450): 폰 배치로 바뀌고 잘림·넘침·끊긴 낱말 없음', async ({ app }) => {
  await app.launchAppWith(ZOOM200_OF_1440);
  for (const tab of [T.TAB_HOME, T.TAB_SEARCH, T.TAB_MY]) {
    await app.openTab(tab);
    await app.assertNoClippedText(`200% ${tab}`);
    expect(await overflowing(app.page), `200% ${tab}`).toEqual([]);
    expect(await koreanWordsSplit(app.page), `200% ${tab}`).toEqual([]);
    const box = await bodyBox(app.page);
    expect(Math.abs(box.center - box.areaCenter)).toBeLessThanOrEqual(2);
  }
  expect(await fontPx(app.page, 'my:dislikeLead')).toBe(12);
});
