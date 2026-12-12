import { describe, expect, it } from 'vitest';

import { EngineParams } from '../../src/engine/params';
import { grade } from '../../src/engine/RecommendationEngine';
import type { Recommendation } from '../../src/engine/types';
import { scorePercent } from '../../src/recs/perfumeView';

/**
 * 2026-11-15 담당자 폰 확인(5-3) 고칠 것 3: "참고"인데 "데이터상 유사도 65%"(Kavelli Yum Hazel Sorbet | 33) — ⓘ "비슷 약 65% 이상"과 어긋남.
 * 화면 %는 내림 + 등급 범위 안으로: 참고 64% 이하 · 비슷 65~75% · 매우 비슷 76% 이상(담당자 답). 기준값 76.3 / 64.7과 ⓘ 문구는 그대로.
 * 등급은 엔진의 grade()로 매긴다(실제 화면과 같게).
 */
const rec = (similarity: number) => ({ similarity, grade: grade(similarity) }) as Recommendation;

describe('화면 % = 내림 + 등급 범위 안', () => {
  it('기준값은 그대로', () => {
    expect(EngineParams.GRADE_VERY_SIMILAR).toBe(0.763);
    expect(EngineParams.GRADE_SIMILAR).toBe(0.647);
  });

  it.each([
    [0.646, 'REFERENCE', 64],
    [0.647, 'SIMILAR', 65],
    [0.762, 'SIMILAR', 75],
    [0.763, 'VERY_SIMILAR', 76],
  ] as const)('유사도 %s → %s, 화면 %s', (sim, g, pct) => {
    const r = rec(sim);
    expect(r.grade).toBe(g);
    expect(scorePercent(r)).toBe(pct);
  });

  it('Kavelli Yum Hazel Sorbet | 33 모양: 참고인데 반올림하면 65였던 값 → 64', () => {
    expect(scorePercent(rec(0.6465))).toBe(64);
    expect(scorePercent(rec(0.6499 - 0.003))).toBe(64);
  });

  it('범위 안에서는 그냥 내림', () => {
    expect(scorePercent(rec(0.5))).toBe(50);
    expect(scorePercent(rec(0.709))).toBe(70);
    expect(scorePercent(rec(0.989))).toBe(98);
    expect(scorePercent(rec(1))).toBe(100);
  });

  it('0~100 사이 모든 값에서 등급마다 범위를 지키고, 유사도가 높을수록 %가 줄지 않는다', () => {
    let prev = -1;
    for (let i = 0; i <= 10000; i++) {
      const r = rec(i / 10000);
      const p = scorePercent(r);
      if (r.grade === 'REFERENCE') expect(p).toBeLessThanOrEqual(64);
      if (r.grade === 'SIMILAR') expect(p >= 65 && p <= 75, `${i / 100}% → ${p}`).toBe(true);
      if (r.grade === 'VERY_SIMILAR') expect(p).toBeGreaterThanOrEqual(76);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });
});
