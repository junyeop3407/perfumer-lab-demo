import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDraft } from '../blend/DraftContext';
import { useCatalog } from '../catalog/CatalogContext';
import { useLibrary } from '../library/LibraryContext';
import { usePrefs } from '../prefs/PrefsContext';
import { S } from '../strings.ko';
import { Icon } from './Icon';
import { TestIds } from './testIds';
import { Txt } from './Txt';

/**
 * 보관함 저장 안내(5-6b 조합 · 5-6c 찜): 불러오지 못함 / 기기에 저장할 수 없음. 취향·초안 안내와 같은 모양, 그 아래.
 * 조합 안내가 먼저, 닫으면 찜 안내(둘 다 실행당 한 번씩).
 */
export function LibraryNoticeBanner() {
  const { keeper, notice: blendNotice, fav, favNotice } = useLibrary();
  const isFav = blendNotice === null && favNotice !== null;
  const notice = blendNotice ?? favNotice;
  const text = isFav
    ? notice === 'restoreFailed' ? S.favoritesRestoreFailed : S.favoritesCannotSave
    : notice === 'restoreFailed' ? S.libraryRestoreFailed : S.libraryCannotSave;
  const prefs = usePrefs();
  const draft = useDraft();
  const catalog = useCatalog();
  const insets = useSafeAreaInsets();
  if (!notice) return null;
  const above = (catalog.status === 'ready' && catalog.isSample) || prefs.notice !== null || draft.notice !== null;
  return (
    <View style={{ paddingTop: above ? 0 : insets.top }} className="flex-row items-center gap-2 bg-accentSoft px-6 dark:bg-accentSoft-dark">
      <Txt variant="label" testID={TestIds.LIBRARY_NOTICE} accessibilityLiveRegion="polite" className="flex-1 py-3">
        {text}
      </Txt>
      <Pressable
        testID={TestIds.LIBRARY_NOTICE_CLOSE}
        accessibilityRole="button"
        accessibilityLabel={S.close}
        onPress={() => (isFav ? fav.dismissNotice() : keeper.dismissNotice())}
        hitSlop={12}
        className="min-h-touch w-12 items-center justify-center">
        <Icon name="close" size={20} color="inkSub" />
      </Pressable>
    </View>
  );
}
