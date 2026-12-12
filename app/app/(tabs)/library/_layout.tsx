import { Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

/** 보관함 탭 안: 보관함 → 찜한 향수 상세(5-6c). 홈 탭은 떠나면 첫 화면으로 돌아가서(popToTopOnBlur) 상세를 여기에 둔다 */
export default function LibraryStack() {
  const reduceMotion = useReducedMotion();
  return <Stack screenOptions={{ headerShown: false, animation: reduceMotion ? 'none' : 'fade', animationDuration: 150 }} />;
}
