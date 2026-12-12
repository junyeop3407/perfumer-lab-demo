/** 마이 → [앱 안내 다시 보기](5-7, 2026-12-12): 첫 실행 안내를 지금 화면 위에 다시 띄운다(앱 화면은 그대로 둠) */
import { createContext, useContext } from 'react';

export const OnboardingReplayContext = createContext<() => void>(() => undefined);

export function useReplayOnboarding(): () => void {
  return useContext(OnboardingReplayContext);
}
