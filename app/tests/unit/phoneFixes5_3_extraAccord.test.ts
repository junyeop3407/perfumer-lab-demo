import { describe, expect, it } from 'vitest';

import type { AccordRatio } from '../../src/engine/types';
import { extraAccord } from '../../src/recs/perfumeView';

/**
 * 2026-11-15 담당자 폰 확인(5-3) 고칠 것 1: 카드의 "+ 어코드"가 앞의 공통 어코드 세 개와 겹쳐 나옴
 * (Oriana "스위트 · 시트러스 · 파우더리 + 파우더리" 등) → "+"는 앞의 세 개에 없는 것 중에서, 없으면 숨김.
 * 향수 쪽 %는 실제 카탈로그 2026.11.05 값(반올림). 내 조합은 그 버그가 나는 예시 조합.
 */
const r = (o: Record<string, number>): AccordRatio[] =>
  Object.entries(o).map(([accord, percent]) => ({ accord, percent }));

const ORIANA = r({ sweet: 37, powdery: 18, citrus: 17, fruity: 14, floral: 9, creamy: 5 });
const BLUE_MAN = r({
  green: 21, spicy: 20, woody: 15, aquatic: 11, powdery: 8, citrus: 4, fresh: 4, oriental: 4, earthy: 3, fougère: 3,
  animal: 1, chypre: 1, floral: 1, fruity: 1, leathery: 1, resinous: 1, smoky: 1, synthetic: 1,
});
const MIEL_VANILLE = r({ sweet: 52, spicy: 18, gourmand: 16, citrus: 9, powdery: 6 });
const SUGAR = r({ sweet: 46, powdery: 15, fruity: 13, floral: 12, gourmand: 8, citrus: 7 });

describe('카드 "+ 어코드"는 앞의 공통 어코드 세 개와 겹치지 않는다', () => {
  it.each([
    // [이름, 내 조합, 향수, 카드에 보이는 공통 어코드, 고친 뒤 "+"]
    ['Oriana(+ 파우더리였음)', r({ sweet: 60, citrus: 35, powdery: 3, floral: 2 }), ORIANA, ['sweet', 'citrus', 'powdery'], 'fruity'],
    ['First Instinct Blue Man(+ 그린이었음)', r({ spicy: 50, woody: 45, green: 5 }), BLUE_MAN, ['spicy', 'woody', 'green'], 'aquatic'],
    ['Miel & Vanille(+ 스위트였음)', r({ sweet: 20, spicy: 40, citrus: 40 }), MIEL_VANILLE, ['sweet', 'spicy', 'citrus'], 'gourmand'],
    ['Sugar(+ 스위트였음)', r({ sweet: 20, floral: 40, powdery: 40 }), SUGAR, ['sweet', 'floral', 'powdery'], 'fruity'],
  ] as [string, AccordRatio[], AccordRatio[], string[], string][])('%s', (_name, mine, theirs, shown, want) => {
    // 고치기 전 동작(공통 어코드를 빼지 않으면) 그 셋 중 하나가 나왔다 — 이 예시가 실제 버그를 재현하는지 확인
    expect(shown).toContain(extraAccord(mine, theirs));
    const got = extraAccord(mine, theirs, shown);
    expect(shown).not.toContain(got);
    expect(got).toBe(want);
  });

  it('앞의 세 개 말고는 10%p 이상 더 많은 어코드가 없으면 숨긴다(null)', () => {
    // Sugar: sweet만 크게 많고 나머지는 차이가 작음
    const mine = r({ sweet: 10, powdery: 15, fruity: 13, floral: 12, gourmand: 8, citrus: 7 });
    expect(extraAccord(mine, SUGAR)).toBe('sweet');
    expect(extraAccord(mine, SUGAR, ['sweet', 'powdery', 'fruity'])).toBeNull();
  });

  it('공통 어코드를 주지 않으면 예전과 같다(다른 곳의 동작 그대로)', () => {
    expect(extraAccord(r({ sweet: 60, citrus: 35, powdery: 3, floral: 2 }), ORIANA)).toBe('powdery');
  });
});
