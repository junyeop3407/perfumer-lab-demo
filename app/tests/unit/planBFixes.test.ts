import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { WIDE_MIN_WIDTH } from '../../src/ui/layout';
import { centersContent, myLeadVariant } from '../../src/ui/webLayout';

/**
 * Plan B 공개 전 필수 수정 3개(docs/plan_b_portfolio.md 6-7, 2026-11-18 담당자 OK) — 웹에서만 바뀌고 폰·태블릿(네이티브)은 그대로인지.
 * 화면 확인은 tests/regression/plan-b-fixes.spec.ts. 회귀 테스트 — 승인 목록 아님.
 */
const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf-8');

describe('(a) 웹 줄바꿈 규칙은 웹 첫 화면 틀(public/index.html)에만', () => {
  it('index.html에 keep-all과 overflow-wrap: anywhere가 있다', () => {
    const html = read('public/index.html');
    expect(html).toMatch(/word-break:\s*keep-all/);
    expect(html).toMatch(/overflow-wrap:\s*anywhere/);
  });
  it('폰에도 들어가는 global.css(NativeWind 입력)에는 넣지 않는다', () => {
    const css = read('global.css');
    expect(css).not.toMatch(/keep-all|overflow-wrap/);
  });
});

describe('(b) 본문 가운데 정렬은 웹에서만', () => {
  it.each([
    ['web', true],
    ['ios', false],
    ['android', false],
  ] as const)('%s → %s (네이티브 태블릿은 지금과 같게)', (os, expected) => {
    expect(centersContent(os)).toBe(expected);
  });
  it('Screen.tsx가 Platform.OS로 이 규칙을 쓴다', () => {
    expect(read('src/ui/Screen.tsx')).toMatch(/centersContent\(Platform\.OS\)/);
  });
});

describe('(c) 마이 설명 글씨: 웹 넓은 화면(WIDE_MIN_WIDTH부터)에서만 body(16px)', () => {
  it.each([
    ['web', 375, 'caption'],
    ['web', WIDE_MIN_WIDTH - 1, 'caption'],
    ['web', WIDE_MIN_WIDTH, 'body'],
    ['web', 1920, 'body'],
    ['ios', WIDE_MIN_WIDTH, 'caption'], // iPad Pro 세로처럼 넓은 네이티브 태블릿
    ['ios', 1366, 'caption'],
    ['android', 1280, 'caption'],
  ] as const)('%s %ipx → %s', (os, width, expected) => {
    expect(myLeadVariant(os, width)).toBe(expected);
  });
  it('기준 폭은 숫자 대신 WIDE_MIN_WIDTH를 쓴다', () => {
    const src = read('src/ui/webLayout.ts');
    expect(src).toMatch(/WIDE_MIN_WIDTH/);
    expect(src).not.toMatch(/\b1024\b/);
  });
});
