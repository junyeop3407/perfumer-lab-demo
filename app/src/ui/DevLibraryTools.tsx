import { useState } from 'react';
import { View } from 'react-native';

import { useCatalog } from '../catalog/CatalogContext';
import { useLibrary } from '../library/LibraryContext';
import { makeDemoBlends, makeDemoFavorites } from '../library/devSeed';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { Txt } from './Txt';

/**
 * 개발 모드 전용 보관함 도구(2026-11-20 담당자 OK): 조합 100개(5-6b)·찜 300개(5-6c) 성능·스크롤 확인용.
 * library/index.tsx가 `__DEV__ &&`로만 그려서, 내보낸 빌드(데모·배포)에는 이 파일의 글자·id가 번들째 빠진다.
 * 그래서 id·문구를 testIds.ts·strings.ko.ts(공개 번들에 들어감)에 두지 않고 여기에만 둔다.
 */
export const DEV_IDS = {
  TOOLS: 'library:devTools',
  FILL: 'library:devFill',
  CLEAR: 'library:devClear',
  CLEAR_CONFIRM: 'library:devClearConfirm',
  FAV_FILL: 'library:devFavFill',
  FAV_CLEAR: 'library:devFavClear',
  FAV_CLEAR_CONFIRM: 'library:devFavClearConfirm',
} as const;

export function DevLibraryTools({ tab }: { tab: 'blends' | 'favorites' }) {
  const { keeper, items, ready, fav, favorites, favReady } = useLibrary();
  const catalog = useCatalog();
  const [asking, setAsking] = useState(false);
  const blends = tab === 'blends';
  const noteKeys = catalog.status === 'ready' ? catalog.catalog.notes.filter((n) => n.tier !== 'hidden').map((n) => n.key) : [];
  const perfumeKeys = catalog.status === 'ready' ? catalog.catalog.perfumes.map((p) => p.key) : [];
  const count = blends ? items.length : favorites.length;
  return (
    <View testID={DEV_IDS.TOOLS} className="mt-10 gap-2 rounded border border-dashed border-line p-3 dark:border-line-dark">
      <Txt variant="caption" sub>
        개발용(개발 서버에서만 보임) · 지금 {count}개
      </Txt>
      {blends ? (
        <Button
          kind="secondary"
          testID={DEV_IDS.FILL}
          label="가짜 조합 채우기(100개까지)"
          disabled={!ready || noteKeys.length < 3}
          onPress={() => keeper.addMany(makeDemoBlends(keeper.items, noteKeys, new Date()))}
        />
      ) : (
        <Button
          kind="secondary"
          testID={DEV_IDS.FAV_FILL}
          label="가짜 찜 채우기(300개까지)"
          disabled={!favReady || perfumeKeys.length === 0}
          onPress={() => fav.addMany(makeDemoFavorites(fav.items, perfumeKeys, new Date()))}
        />
      )}
      <Button
        kind="secondary"
        testID={blends ? DEV_IDS.CLEAR : DEV_IDS.FAV_CLEAR}
        label={blends ? '보관함 전부 지우기' : '찜 전부 지우기'}
        disabled={!(blends ? ready : favReady) || count === 0}
        onPress={() => setAsking(true)}
      />
      {asking && (
        <Sheet visible title={blends ? '보관함을 전부 지울까요?' : '찜을 전부 지울까요?'} onClose={() => setAsking(false)}>
          <Txt className="mt-3">{blends ? '직접 저장한 조합도 함께 지워져요.' : '직접 찜한 향수도 함께 지워져요.'}</Txt>
          <View className="mt-6 gap-2">
            <Button
              testID={blends ? DEV_IDS.CLEAR_CONFIRM : DEV_IDS.FAV_CLEAR_CONFIRM}
              label="전부 지우기"
              onPress={() => {
                if (blends) keeper.clear();
                else fav.clear();
                setAsking(false);
              }}
            />
            <Button kind="text" label="취소" onPress={() => setAsking(false)} />
          </View>
        </Sheet>
      )}
    </View>
  );
}
