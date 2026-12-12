/**
 * 첫 실행 안내를 봤는지 기기에 저장 (5-4b, 2026-11-17 담당자 OK, plan_stage5.md 2-4b). 화면을 모른다.
 * 저장 값: scent.onboarding = {"v":1,"seen":true}. 취향(scent.prefs)과 따로 둔다 — 취향은 5-5에서 서버와 합치고 이건 기기 전용.
 * - 깨진 값·모르는 버전 → "안 봤음"(한 번 보여 줌).
 * - 읽기 실패·3초 안에 안 끝남 → "모름"(안내를 띄우지 않음 — 매번 뜨는 것보다 덜 불편).
 * - 웹 주소로 홈(첫 화면) 아닌 곳에 바로 들어오면 띄우지 않고 저장도 하지 않는다.
 */
import type { PrefsStorage } from '../prefs/prefsStore';

export const ONBOARDING_KEY = 'scent.onboarding';
export const ONBOARDING_READ_TIMEOUT_MS = 3000;
const SEEN_VALUE = JSON.stringify({ v: 1, seen: true });

export type OnboardingState = 'seen' | 'unseen' | 'unknown';

export function parseOnboarding(raw: string | null): 'seen' | 'unseen' {
  if (raw === null) return 'unseen';
  try {
    const o = JSON.parse(raw) as unknown;
    return typeof o === 'object' && o !== null && (o as { v?: unknown }).v === 1 && (o as { seen?: unknown }).seen === true ? 'seen' : 'unseen';
  } catch {
    return 'unseen';
  }
}

export function readOnboarding(storage: PrefsStorage, timeoutMs = ONBOARDING_READ_TIMEOUT_MS): Promise<OnboardingState> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      console.warn('[onboarding] 안내 기록을 제때 읽지 못해 이번에는 안내를 띄우지 않습니다');
      resolve('unknown');
    }, timeoutMs);
    storage.getItem(ONBOARDING_KEY).then(
      (raw) => {
        clearTimeout(timer);
        resolve(parseOnboarding(raw));
      },
      (e: Error) => {
        clearTimeout(timer);
        console.warn(`[onboarding] 안내 기록을 읽지 못해 이번에는 안내를 띄우지 않습니다: ${e.message}`);
        resolve('unknown');
      },
    );
  });
}

export async function markOnboardingSeen(storage: PrefsStorage): Promise<void> {
  try {
    await storage.setItem(ONBOARDING_KEY, SEEN_VALUE);
  } catch (e) {
    console.warn(`[onboarding] 안내를 봤다고 저장하지 못했습니다(다음에 다시 나올 수 있음): ${(e as Error).message}`);
  }
}

/** 홈(첫 화면, 경로 "/")으로 들어왔고 안 봤을 때만 */
export function shouldShowOnboarding(initialPath: string, state: OnboardingState): boolean {
  return state === 'unseen' && initialPath === '/';
}
