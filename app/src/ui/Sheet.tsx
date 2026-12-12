import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { S } from '../strings.ko';
import { WIDE_MIN_WIDTH } from './layout';
import { Txt } from './Txt';

/**
 * 아래에서 올라오는 창(폰) / 가운데 창(PC) — 등급 설명 창(Grade.tsx)과 같은 모양. 5-6b 저장·이름 바꾸기·지우기 확인에 쓴다.
 * 바깥(어두운 부분)을 누르거나 안드로이드 뒤로 가기 = 닫기.
 * 키보드(2026-11-20 담당자 폰 확인 2번): 창이 화면 끝까지 그리는 Modal(statusBarTranslucent·navigationBarTranslucent)이라
 * 안드로이드가 키보드만큼 창을 줄여 주지 않는다 → 폰(앱)에서는 KeyboardAvoidingView로 키보드 위로 올린다.
 * 남은 높이가 모자라면(작은 폰·글자 크기 최대·40자 안내) 창 안을 스크롤. 키보드가 떠 있어도 [저장]이 한 번에 눌리게 handled.
 * 웹·태블릿(넓은 화면)은 키보드 피하기를 쓰지 않는다(그대로).
 */
export function Sheet({ visible, title, onClose, testID, children }: { visible: boolean; title: string; onClose: () => void; testID?: string; children: ReactNode }) {
  const wide = useWindowDimensions().width >= WIDE_MIN_WIDTH;
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reduceMotion ? 'none' : wide ? 'fade' : 'slide'}
      onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior="padding"
        enabled={!wide && Platform.OS !== 'web'}
        style={wide ? undefined : { paddingTop: insets.top }}
        className={`flex-1 ${wide ? 'items-center justify-center' : 'justify-end'}`}>
        <Pressable className="absolute inset-0 bg-ink/30 dark:bg-bg-dark/60" accessibilityRole="button" accessibilityLabel={S.close} onPress={onClose} />
        <View
          testID={testID}
          accessibilityViewIsModal
          style={{ maxHeight: '100%', flexShrink: 1 }}
          className={`border-line bg-surface dark:border-line-dark dark:bg-surface-dark ${
            wide ? 'w-full max-w-sm rounded border' : 'rounded-t border-t shadow-sm'
          }`}>
          <ScrollView
            bounces={false}
            style={{ flexGrow: 0 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={wide ? undefined : { paddingBottom: 24 + insets.bottom }}
            contentContainerClassName={`px-6 pt-6 ${wide ? 'pb-6' : ''}`}>
            <Txt variant="headline" accessibilityRole="header">
              {title}
            </Txt>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
