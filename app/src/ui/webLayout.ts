/**
 * Plan B 공개 전 필수 수정 (docs/plan_b_portfolio.md 6-7, 2026-11-18 담당자 OK) — 웹에서만 바뀌는 배치 규칙.
 * 폰·태블릿(네이티브)은 지금과 같게 둔다. 확인: tests/unit/planBFixes.test.ts, tests/regression/plan-b-fixes.spec.ts
 */
import type { TxtVariant } from './Txt';
import { WIDE_MIN_WIDTH } from './layout';

/** (b) 넓은 화면에서 본문을 가운데로: 웹만 (네이티브 태블릿은 왼쪽 정렬 그대로) */
export const centersContent = (os: string): boolean => os === 'web';

const wideWeb = (os: string, width: number) => os === 'web' && width >= WIDE_MIN_WIDTH;

/** (c) 마이 설명 글씨: 웹의 PC 배치(WIDE_MIN_WIDTH부터)에서만 body(16px), 나머지는 caption(12px) */
export const myLeadVariant = (os: string, width: number): TxtVariant => (wideWeb(os, width) ? 'body' : 'caption');

/**
 * 마이 제목("불호 노트"·"선호 계열"): 설명이 16px가 되는 웹 PC에서는 headline(18px 굵게)으로 — 설명보다 크고 굵게
 * (2026-11-18 담당자 웹 확인: 설명이 제목보다 커져 크기가 뒤집힘). 나머지는 label(14px) 그대로
 */
export const myTitleVariant = (os: string, width: number): TxtVariant => (wideWeb(os, width) ? 'headline' : 'label');
