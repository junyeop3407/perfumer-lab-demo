import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDraft } from '../blend/DraftContext';
import { useCatalog } from '../catalog/CatalogContext';
import { usePrefs } from '../prefs/PrefsContext';
import { S } from '../strings.ko';
import { Icon } from './Icon';
import { TestIds } from './testIds';
import { Txt } from './Txt';

/**
 * 만들던 조합 저장 안내(5-6a, 2026-11-19): 저장된 초안을 불러오지 못함 / 기기에 저장할 수 없음.
 * 취향 안내(PrefsNoticeBanner)와 같은 모양·자리(그 아래), 닫을 때까지 보인다.
 */
export function DraftNoticeBanner() {
  const { notice, dismissNotice } = useDraft();
  const prefs = usePrefs();
  const catalog = useCatalog();
  const insets = useSafeAreaInsets();
  if (!notice) return null;
  // 위에 샘플 표시나 취향 안내가 있으면 그쪽이 상태 표시줄 높이를 이미 띄움
  const above = (catalog.status === 'ready' && catalog.isSample) || prefs.notice !== null;
  const text = notice === 'restoreFailed' ? S.draftRestoreFailed : S.draftCannotSave;
  return (
    <View
      style={{ paddingTop: above ? 0 : insets.top }}
      className="flex-row items-center gap-2 bg-accentSoft px-6 dark:bg-accentSoft-dark"
    >
      <Txt variant="label" testID={TestIds.DRAFT_NOTICE} accessibilityLiveRegion="polite" className="flex-1 py-3">
        {text}
      </Txt>
      <Pressable
        testID={TestIds.DRAFT_NOTICE_CLOSE}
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
