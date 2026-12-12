import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { WIDE_MIN_WIDTH } from '../../src/ui/layout';
import { myLeadVariant, myTitleVariant } from '../../src/ui/webLayout';

/**
 * 2026-11-18 담당자 웹 확인에서 나온 것. 회귀 테스트 — 승인 목록 아님. 화면 확인은 tests/regression/owner-web-fixes-11-18.spec.ts
 */
const SIZE = { caption: 12, label: 14, body: 16, headline: 18 } as const;

describe('4-(a) 마이 제목은 언제나 설명보다 크다, 웹 PC에서만 바뀐다', () => {
  it.each([
    ['web', 375, 'label'],
    ['web', WIDE_MIN_WIDTH - 1, 'label'],
    ['web', WIDE_MIN_WIDTH, 'headline'],
    ['web', 1920, 'headline'],
    ['ios', 1366, 'label'], // 넓은 네이티브 태블릿은 그대로
    ['android', 1280, 'label'],
  ] as const)('%s %ipx → 제목 %s', (os, width, expected) => {
    const title = myTitleVariant(os, width);
    expect(title).toBe(expected);
    const lead = myLeadVariant(os, width) as keyof typeof SIZE;
    expect(SIZE[title as keyof typeof SIZE]).toBeGreaterThan(SIZE[lead]);
  });
});

describe('4-(b) 오른쪽 패널 왼쪽 여백 = 추천 PC 상세 칸', () => {
  it('Screen 패널 pl-8, 추천 상세 px-8', () => {
    const root = path.resolve(__dirname, '../..');
    expect(readFileSync(path.join(root, 'src/ui/Screen.tsx'), 'utf-8')).toMatch(/testID="screen:side" className="w-panel pl-8 /);
    expect(readFileSync(path.join(root, 'app/(tabs)/(home)/recs.tsx'), 'utf-8')).toMatch(/contentContainerClassName=\{`px-8 /);
  });
});
