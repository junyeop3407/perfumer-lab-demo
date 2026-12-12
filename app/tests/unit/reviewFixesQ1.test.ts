import { describe, expect, it } from 'vitest';

import { noOverlapText } from '../../src/recs/perfumeView';
import { S } from '../../src/strings.ko';

/**
 * 2026-11-15 QA 리뷰(c790cff..HEAD) 회귀: 겹친 노트 없는 상세 문구(담당자 Q1)를 등급마다 정확히.
 * 화면 테스트(owner-fixes-5-3b)는 가짜 카탈로그에 "비슷 이상 + 겹친 노트 없음" 추천이 없어 그 쪽을 못 돌린다 → 여기서 세 경우 모두.
 */
describe('겹친 노트 없는 상세 문구', () => {
  it('"참고" → 일부 겹쳐요 문구', () => {
    expect(noOverlapText('REFERENCE')).toBe('어코드 구성이 일부 겹쳐요. 비슷한 방향을 참고해 보세요.');
  });
  it.each(['SIMILAR', 'VERY_SIMILAR'] as const)('%s → 예전 문구', (g) => {
    expect(noOverlapText(g)).toBe('겹친 노트는 없지만 어코드 구성이 비슷해요');
  });
  it('추천 목록 밖에서 연 상세(등급 없음) → 예전 문구', () => {
    expect(noOverlapText(undefined)).toBe(S.matchedEmpty);
    expect(S.matchedEmpty).toBe('겹친 노트는 없지만 어코드 구성이 비슷해요');
  });
});
