import { describe, expect, it } from 'vitest';

import { S } from '../../src/strings.ko';
import { objectParticle } from '../../src/text/particle';

/** 5-8(2026-12-12): 지우기 확인 "을(를)" → 받침에 맞게 "을"/"를". 알 수 없으면 "을(를)" 그대로 */
describe('목적격 조사 을/를', () => {
  it.each([
    ['봄 산책', '을'],
    ['장미', '를'],
    ['시트러스 조합', '을'],
    ['봄산책2', '를'], // 2 = 이
    ['조합 1', '을'], // 1 = 일
    ['조합 3', '을'], // 3 = 삼
    ['조합 5', '를'], // 5 = 오
    ['봄 산책!!', '을'], // 끝의 문장 부호는 건너뛰고 읽음
    ['장미 🌹', '를'], // 이모지도 건너뜀
  ])("'%s' → %s", (word, p) => {
    expect(objectParticle(word)).toBe(p);
  });

  it.each([['Rose'], ['Demo'], ['!!!'], ['']])("읽는 법을 모르는 '%s' → 을(를)", (word) => {
    expect(objectParticle(word)).toBe('을(를)');
  });

  it('지우기 확인 제목에 쓰인다', () => {
    expect(S.libDeleteTitle('봄 산책')).toBe("'봄 산책'을 지울까요?");
    expect(S.libDeleteTitle('장미')).toBe("'장미'를 지울까요?");
    expect(S.libDeleteTitle('Rose')).toBe("'Rose'을(를) 지울까요?");
  });
});
