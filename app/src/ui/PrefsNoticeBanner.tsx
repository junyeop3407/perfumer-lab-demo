import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCatalog } from '../catalog/CatalogContext';
import { usePrefs } from '../prefs/PrefsContext';
import { S } from '../strings.ko';
import { Icon } from './Icon';
import { TestIds } from './testIds';
import { Txt } from './Txt';

/**
 * 취향 저장 안내(2026-11-17 담당자 결정): 늦게 읽혀 바꾼 것이 반영되지 않았을 때 / 저장소 오류로 저장할 수 없을 때.
 * 화면 맨 위(샘플 표시 아래)에 닫을 때까지 보인다. 어느 탭에 있든 보이게 레이아웃에 둔다.
 */
export function PrefsNoticeBanner() {
  const { notice, dismissNotice } = usePrefs();
  const catalog = useCatalog();
  const insets = useSafeAreaInsets();
  if (!notice) return null;
  // 샘플 표시가 위에 있으면 그쪽이 상태 표시줄 높이를 이미 띄움
  const sampleShown = catalog.status === 'ready' && catalog.isSample;
  const text = notice === 'lateLoaded' ? S.prefsLateLoaded : S.prefsCannotSave;
  return (
    <View
      style={{ paddingTop: sampleShown ? 0 : insets.top }}
      className="flex-row items-center gap-2 bg-accentSoft px-6 dark:bg-accentSoft-dark"
    >
      <Txt variant="label" testID={TestIds.PREFS_NOTICE} accessibilityLiveRegion="polite" className="flex-1 py-3">
        {text}
      </Txt>
      <Pressable
        testID={TestIds.PREFS_NOTICE_CLOSE}
        accessibilityRole="button"
        accessibilityLabel={S.close}
        onPress={dismissNotice}
        hitSlop={12}
        className="min-h-touch w-12 items-center justify-center"
      >
        <Icon name="close" size={20} color="inkSub" />
      </Pressable>
    </View>
  );
}
