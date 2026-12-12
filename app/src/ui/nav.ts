import { router, type Href } from 'expo-router';

import { navTap } from './tapLock';

/** 뒤로: 쌓인 화면이 없으면(웹에서 주소로 바로 연 경우) 홈으로 */
export function goBack() {
  navTap('back', () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  });
}

/**
 * 요약의 [노트 수정] → 늘 노트 선택 화면(승인 A10, requirements.md S05 → S03).
 * goBack은 "바로 앞 화면"이라 보관함에서 연 요약(쌓인 화면: 홈 → 요약)에서는 홈으로 갔다(2026-11-20 담당자 폰 확인 4번).
 * dismissTo: 쌓인 화면에 노트 화면이 있으면 거기까지 돌아가고, 없으면 요약을 노트 화면으로 바꾼다(화면이 쌓이지 않음).
 */
export function goToNotes() {
  navTap('notes', () => router.dismissTo('/notes'));
}

/** 다음 화면 열기(연속 클릭 잠금) */
export function go(href: Href) {
  navTap(String(href), () => router.push(href));
}
