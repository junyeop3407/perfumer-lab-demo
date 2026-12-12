import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  markOnboardingSeen, ONBOARDING_KEY, ONBOARDING_READ_TIMEOUT_MS, parseOnboarding, readOnboarding, shouldShowOnboarding,
} from '../../src/onboarding/onboardingStore';
import type { PrefsStorage } from '../../src/prefs/prefsStore';
import { S } from '../../src/strings.ko';

/** 5-4b 첫 실행 안내 (2026-11-17 담당자 OK, plan_stage5.md 2-4b). QA팀 부품 테스트 — 승인 목록 아님 */

const mem = (raw: string | null, mode: 'ok' | 'fail' | 'hang' = 'ok') => {
  const setItem = vi.fn(async () => undefined);
  const s: PrefsStorage = {
    getItem: (k) =>
      mode === 'fail' ? Promise.reject(new Error('읽기 실패')) : mode === 'hang' ? new Promise(() => undefined) : Promise.resolve(k === ONBOARDING_KEY ? raw : null),
    setItem,
  };
  return { s, setItem };
};

describe('저장 형식 scent.onboarding', () => {
  it('키는 scent.prefs와 따로', () => {
    expect(ONBOARDING_KEY).toBe('scent.onboarding');
  });

  it('{"v":1,"seen":true}만 "봤음"', () => {
    expect(parseOnboarding('{"v":1,"seen":true}')).toBe('seen');
  });

  it.each([
    ['없음', null],
    ['깨진 값', '{oops'],
    ['배열', '[1]'],
    ['모르는 버전', '{"v":2,"seen":true}'],
    ['버전 없음', '{"seen":true}'],
    ['seen 아님', '{"v":1,"seen":false}'],
    ['seen 글자', '{"v":1,"seen":"true"}'],
  ])('%s → "안 봤음"(한 번 보여 줌)', (_, raw) => {
    expect(parseOnboarding(raw)).toBe('unseen');
  });

  it('봤음 저장은 정확히 {"v":1,"seen":true}', async () => {
    const m = mem(null);
    await markOnboardingSeen(m.s);
    expect(m.setItem).toHaveBeenCalledWith(ONBOARDING_KEY, '{"v":1,"seen":true}');
  });

  it('저장에 실패해도 앱은 멈추지 않는다', async () => {
    const s: PrefsStorage = { getItem: async () => null, setItem: () => Promise.reject(new Error('쓰기 실패')) };
    await expect(markOnboardingSeen(s)).resolves.toBeUndefined();
  });
});

describe('읽기', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('읽은 값대로', async () => {
    await expect(readOnboarding(mem('{"v":1,"seen":true}').s)).resolves.toBe('seen');
    await expect(readOnboarding(mem(null).s)).resolves.toBe('unseen');
    await expect(readOnboarding(mem('{oops').s)).resolves.toBe('unseen');
  });

  it('읽기 실패 → 모름(안내 안 띄움)', async () => {
    await expect(readOnboarding(mem(null, 'fail').s)).resolves.toBe('unknown');
  });

  it('3초 안에 안 끝나면 → 모름(안내 안 띄움)', async () => {
    const p = readOnboarding(mem(null, 'hang').s);
    await vi.advanceTimersByTimeAsync(ONBOARDING_READ_TIMEOUT_MS);
    await expect(p).resolves.toBe('unknown');
    expect(ONBOARDING_READ_TIMEOUT_MS).toBe(3000);
  });
});

describe('언제 보여 주나', () => {
  it('홈(첫 화면)으로 들어왔고 안 봤을 때만', () => {
    expect(shouldShowOnboarding('/', 'unseen')).toBe(true);
    expect(shouldShowOnboarding('/', 'seen')).toBe(false);
    expect(shouldShowOnboarding('/', 'unknown')).toBe(false);
  });

  it.each(['/perfume', '/search/T001', '/my', '/families', '/recs'])('웹 주소 %s로 바로 들어오면 안 보여 줌', (path) => {
    expect(shouldShowOnboarding(path, 'unseen')).toBe(false);
  });
});

describe('문구 (시안 2차 + 담당자 수정, 2026-11-17)', () => {
  it('세 장의 제목·설명', () => {
    expect(S.onboardingPages.map((p) => p.title)).toEqual(['노트를 골라\n향을 조합해요', '비슷한 향수를\n찾아 드려요', '내 취향을\n반영해요']);
    expect(S.onboardingPages[0].body).toBe('향은 시간에 따라 세 층으로 퍼져요. 층마다 노트를 고르고 세기를 정해요.');
    expect(S.onboardingPages[1].body).toBe('조합의 어코드(향의 성격) 비중이 가장 가까운 향수를 보여 줘요.');
    expect(S.onboardingPages[2].body).toBe('싫은 노트는 빼고, 좋아하는 계열은 위로 올려요. 마이에서 정하면 바로 반영돼요.');
    expect(S.onboardingNote).toBe('데이터로 계산한 유사도예요. 실제 향과는 다를 수 있어요.');
  });

  it('버튼과 화면 읽기용 장 번호', () => {
    expect([S.onboardingSkip, S.onboardingNext, S.onboardingStart]).toEqual(['건너뛰기', '다음', '시작하기']);
    expect(S.onboardingStep(1, 3)).toBe('3장 중 1장');
  });
});
