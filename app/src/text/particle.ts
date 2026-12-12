/**
 * 목적격 조사 을/를 (5-8, 2026-12-12): 마지막 글자(끝의 문장 부호·이모지·공백은 건너뜀)의 받침으로 고른다.
 * 한글 → 받침 있으면 "을", 없으면 "를". 숫자 → 읽는 소리(1 일·3 삼·0 영 …). 영어 등 읽는 법을 모르면 "을(를)".
 */
const DIGIT_HAS_FINAL: Record<string, boolean> = { '0': true, '1': true, '2': false, '3': true, '4': false, '5': false, '6': true, '7': true, '8': true, '9': false };

export function objectParticle(word: string): '을' | '를' | '을(를)' {
  const chars = [...word];
  for (let i = chars.length - 1; i >= 0; i--) {
    const c = chars[i];
    const code = c.codePointAt(0)!;
    if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? '를' : '을';
    if (c in DIGIT_HAS_FINAL) return DIGIT_HAS_FINAL[c] ? '을' : '를';
    if (/[A-Za-zㄱ-ㆎ]/.test(c)) return '을(를)';
  }
  return '을(를)';
}
