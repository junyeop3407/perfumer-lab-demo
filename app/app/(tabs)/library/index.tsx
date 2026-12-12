import { useMemo, useState, type ComponentType } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { useDraft } from '@/src/blend/DraftContext';
import { LAYER_KO } from '@/src/blend/blendDraft';
import { useCatalog } from '@/src/catalog/CatalogContext';
import { useLibrary } from '@/src/library/LibraryContext';
import { favoritesByRecent, FAVORITE_LIMIT, fromOtherCatalog, missingFavorite } from '@/src/library/favoritesStore';
import { brandLabel } from '@/src/catalog/brandNames';
import { BLEND_LIMIT, byRecent, cleanName, missingCount, nameProblem, sameNotes, type SavedBlend } from '@/src/library/blendsStore';
import { S } from '@/src/strings.ko';
import { Button } from '@/src/ui/Button';
import { Icon } from '@/src/ui/Icon';
import { go } from '@/src/ui/nav';
import { Header, Screen } from '@/src/ui/Screen';
import { Sheet } from '@/src/ui/Sheet';
import { TestIds } from '@/src/ui/testIds';
import { useTokenColor } from '@/src/ui/tokens';
import { Txt } from '@/src/ui/Txt';

/**
 * 보관함 (5-6b 조합 · 5-6c 찜). 로그인 없이 기기 저장(Plan B ④⑤).
 * 조합을 누르면 요약 → 추천(승인 D5와 같은 흐름). 다른 조합을 만들던 중이면 바꿀지 먼저 묻는다(만들던 조합이 몰래 사라지지 않게).
 * 지금 카탈로그에 없는 노트가 든 조합은 흐리게 + 몇 개인지(파일은 그대로).
 */
type Mode = { kind: 'menu' | 'rename' | 'delete' | 'open'; blend: SavedBlend } | null;

// 개발 모드 전용 도구(100개 성능 확인). 내보낸 빌드에서는 Metro가 __DEV__ = false로 접어 require째 빼서 파일이 번들에 안 들어간다
// (정적 import면 쓰지 않아도 번들에 남는다). tests/regression/library-100-dev.spec.ts가 번들 글자로 확인.
const DevLibraryTools: ComponentType<{ tab: 'blends' | 'favorites' }> | null = __DEV__ ? require('@/src/ui/DevLibraryTools').DevLibraryTools : null;

export default function LibraryScreen() {
  const { keeper, items, selectable, ready } = useLibrary();
  const { draft, replaceDraft } = useDraft();
  const catalog = useCatalog();
  const [tab, setTab] = useState<'blends' | 'favorites'>('blends');
  const [mode, setMode] = useState<Mode>(null);
  const [newName, setNewName] = useState('');
  const close = () => setMode(null);
  const shown = useMemo(() => byRecent(items), [items]); // 최근 수정이 위(담당자 결정 2026-11-20)

  const noteName = (k: string) => (catalog.status === 'ready' ? catalog.engine.note(k)?.nameKo : undefined);
  const open = (b: SavedBlend) => {
    replaceDraft({ families: [...b.families], notes: b.notes.map((n) => ({ ...n })) });
    setMode(null);
    go('/summary');
  };
  const tryOpen = (b: SavedBlend) => {
    const level = new Map(b.notes.map((n) => [n.noteKey, n.level]));
    const same = sameNotes(draft.notes, b.notes) && draft.notes.every((n) => level.get(n.noteKey) === n.level);
    if (draft.notes.length > 0 && !same) setMode({ kind: 'open', blend: b });
    else open(b);
  };
  const renameProblem = nameProblem(newName);
  const renameEmpty = cleanName(newName) === '';

  return (
    <Screen>
      <View testID={TestIds.LIBRARY_SCREEN}>
        <Header title={S.tabLibrary} />
        <View className="flex-row gap-2" accessibilityRole="tablist">
          {(['blends', 'favorites'] as const).map((t) => (
            <Pressable
              key={t}
              testID={t === 'blends' ? TestIds.LIB_BLENDS : TestIds.LIB_FAVORITES}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => setTab(t)}
              className={`min-h-touch flex-1 items-center justify-center rounded border ${
                tab === t ? 'border-primary bg-primary dark:border-primary-dark dark:bg-primary-dark' : 'border-line dark:border-line-dark'
              }`}>
              <Txt variant="label" className={tab === t ? 'text-onPrimary dark:text-onPrimary-dark' : ''}>
                {t === 'blends' ? S.libBlends : S.libFavorites}
              </Txt>
            </Pressable>
          ))}
        </View>

        {tab === 'favorites' ? (
          <FavoritesList />
        ) : items.length === 0 ? (
          <View testID={TestIds.EMPTY_STATE} className="mt-8 gap-6">
            <Txt sub>{S.libEmpty}</Txt>
            <Button testID={TestIds.LIB_NEW_BLEND} label={S.newBlend} onPress={() => go('/families?fresh=1')} />
          </View>
        ) : (
          <View className="mt-6">
            <Txt variant="caption" sub testID={TestIds.LIB_COUNT}>
              {S.libCount(items.length, BLEND_LIMIT)}
            </Txt>
            <View className="mt-2">
              {shown.map((b) => {
                const missing = missingCount(b, selectable);
                const summary = b.notes
                  .map((n) => ({ n, ko: noteName(n.noteKey) }))
                  .filter((x) => x.ko)
                  .map((x) => `${LAYER_KO[x.n.layer]} ${x.ko}`)
                  .join(' · ');
                return (
                  <View key={b.id} className="flex-row items-center gap-2 border-b border-line py-3 dark:border-line-dark">
                    <Pressable
                      testID={TestIds.libBlend(b.name)}
                      accessibilityRole="button"
                      disabled={!ready}
                      onPress={() => tryOpen(b)}
                      style={missing > 0 ? { opacity: 0.55 } : undefined}
                      className="min-h-touch flex-1 justify-center">
                      <Txt variant="noteName" numberOfLines={2} ellipsizeMode="tail" testID={TestIds.libBlendName(b.name)}>
                        {b.name}
                      </Txt>
                      {summary !== '' && (
                        // 5-8(2026-12-12): 한 줄이면 " · " 바로 뒤에서 잘려 폰에서 ".."처럼 보였음(추정) → 두 줄까지
                        <Txt variant="caption" sub numberOfLines={2} ellipsizeMode="tail" className="mt-1">
                          {summary}
                        </Txt>
                      )}
                      {missing > 0 && (
                        <Txt variant="caption" sub testID={TestIds.libBlendMissing(b.name)} className="mt-1">
                          {S.libMissing(missing)}
                        </Txt>
                      )}
                    </Pressable>
                    <Pressable
                      testID={TestIds.libBlendMenu(b.name)}
                      accessibilityRole="button"
                      accessibilityLabel={S.libMenu(b.name)}
                      disabled={!ready}
                      onPress={() => setMode({ kind: 'menu', blend: b })}
                      hitSlop={8}
                      className="min-h-touch w-12 items-center justify-center">
                      <Icon name="more" color="inkSub" />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        )}
        {/* 개발 모드 전용(100개 성능 확인). 내보낸 빌드에서는 __DEV__ = false라 번들째 빠진다 */}
        {DevLibraryTools && <DevLibraryTools tab={tab} />}
      </View>

      {mode?.kind === 'menu' && (
        <Sheet visible title={mode.blend.name} onClose={close}>
          <View className="mt-4 gap-2">
            <Button
              kind="secondary"
              testID={TestIds.LIB_RENAME}
              label={S.libRename}
              onPress={() => {
                setNewName(mode.blend.name);
                setMode({ kind: 'rename', blend: mode.blend });
              }}
            />
            <Button kind="secondary" testID={TestIds.LIB_DELETE} label={S.libDelete} onPress={() => setMode({ kind: 'delete', blend: mode.blend })} />
            <Button kind="text" label={S.cancel} onPress={close} />
          </View>
        </Sheet>
      )}

      {mode?.kind === 'rename' && (
        <Sheet visible title={S.libRename} onClose={close}>
          <RenameField value={newName} onChange={setNewName} bad={renameProblem !== null} />
          {renameProblem && (
            <Txt variant="caption" testID={TestIds.SAVE_ERROR} className="mt-1 text-accentStrong dark:text-accentStrong-dark">
              {S.blendNameTooLong}
            </Txt>
          )}
          <View className="mt-6 gap-2">
            <Button
              testID={TestIds.RENAME_CONFIRM}
              label={S.saveConfirm}
              disabled={renameProblem !== null || renameEmpty}
              onPress={() => {
                if (keeper.rename(mode.blend.id, newName) === 'ok') close();
              }}
            />
            <Button kind="text" testID={TestIds.RENAME_CANCEL} label={S.cancel} onPress={close} />
          </View>
        </Sheet>
      )}

      {mode?.kind === 'delete' && (
        <Sheet visible title={S.libDeleteTitle(mode.blend.name)} onClose={close}>
          <Txt className="mt-3">{S.libDeleteBody}</Txt>
          <View className="mt-6 gap-2">
            <Button
              testID={TestIds.LIB_DELETE_CONFIRM}
              label={S.libDelete}
              onPress={() => {
                keeper.remove(mode.blend.id);
                close();
              }}
            />
            <Button kind="text" testID={TestIds.LIB_DELETE_CANCEL} label={S.cancel} onPress={close} />
          </View>
        </Sheet>
      )}

      {mode?.kind === 'open' && (
        <Sheet visible title={S.libOpenReplaceTitle} onClose={close}>
          <Txt className="mt-3">{S.libOpenReplaceBody}</Txt>
          <View className="mt-6 gap-2">
            <Button testID={TestIds.OPEN_REPLACE_CONFIRM} label={S.libOpen} onPress={() => open(mode.blend)} />
            <Button kind="text" testID={TestIds.OPEN_REPLACE_CANCEL} label={S.cancel} onPress={close} />
          </View>
        </Sheet>
      )}
    </Screen>
  );
}

function RenameField({ value, onChange, bad }: { value: string; onChange: (s: string) => void; bad: boolean }) {
  const color = useTokenColor();
  return (
    <View
      className={`mt-3 min-h-touch justify-center rounded border bg-surfaceAlt px-3 dark:bg-surfaceAlt-dark ${
        bad ? 'border-accentStrong dark:border-accentStrong-dark' : 'border-surfaceAlt dark:border-surfaceAlt-dark'
      }`}>
      <TextInput
        testID={TestIds.RENAME_FIELD}
        id="blend-rename"
        autoComplete="off"
        nativeID="blend-rename"
        value={value}
        onChangeText={onChange}
        accessibilityLabel={S.saveNameLabel}
        placeholderTextColor={color('inkSub')}
        autoCorrect={false}
        className="min-h-touch font-sans text-body text-ink dark:text-ink-dark"
      />
    </View>
  );
}

/**
 * 보관함 [찜](5-6c): 최근 찜한 것이 위, "찜 N / 300". 누르면 보관함 안 향수 상세(뒤로 = 여기).
 * 지금 카탈로그에 없는 향수는 흐리게 "지금 데이터에 없는 향수예요" + [찜 풀기](파일에서 몰래 안 지움, 개수에는 셈).
 * 긴 향수·브랜드 이름은 두 줄에서 말줄임.
 */
function FavoritesList() {
  const { fav, favorites, favReady, perfumeKeys } = useLibrary();
  const catalog = useCatalog();
  const shown = useMemo(() => favoritesByRecent(favorites), [favorites]);
  const ready = catalog.status === 'ready';
  const isSample = ready && catalog.isSample;
  const byKey = useMemo(() => (catalog.status === 'ready' ? new Map(catalog.catalog.perfumes.map((p) => [p.key, p])) : undefined), [catalog]);
  if (favorites.length === 0) {
    return (
      <View className="mt-8">
        <Txt sub testID={TestIds.LIB_FAV_EMPTY}>
          {S.libFavEmpty}
        </Txt>
      </View>
    );
  }
  return (
    <View className="mt-6">
      <Txt variant="caption" sub testID={TestIds.LIB_FAV_COUNT}>
        {S.libFavCount(favorites.length, FAVORITE_LIMIT)}
      </Txt>
      {/* 카탈로그를 모르면 "없는 향수"로 판단하지 않는다 — 멀쩡한 찜을 [찜 풀기]로 지우지 않게(qa 중간, 2026-11-20) */}
      {!ready || !byKey ? (
        <Txt sub testID={TestIds.LIB_FAV_LOADING} className="mt-4">
          {S.libFavLoading}
        </Txt>
      ) : (
      <View className="mt-2">
        {shown.map((f) => {
          const missing = missingFavorite(f, perfumeKeys);
          const p = missing ? undefined : byKey.get(f.perfumeKey);
          const other = (missing || !p) && fromOtherCatalog(f, isSample);
          return (
            <View key={f.perfumeKey} className="flex-row items-center gap-2 border-b border-line py-3 dark:border-line-dark">
              {missing || !p ? (
                <View testID={TestIds.libFavorite(f.perfumeKey)} style={{ opacity: 0.55 }} className="min-h-touch flex-1 justify-center">
                  <Txt variant="noteName" testID={TestIds.libFavoriteMissing(f.perfumeKey)}>
                    {other ? S.libFavOtherCatalog : S.libFavMissing}
                  </Txt>
                  <Txt variant="caption" sub numberOfLines={1} ellipsizeMode="middle" className="mt-1">
                    {f.perfumeKey}
                  </Txt>
                </View>
              ) : (
                <Pressable
                  testID={TestIds.libFavorite(f.perfumeKey)}
                  accessibilityRole="button"
                  accessibilityLabel={`${brandLabel(p.brand)}, ${p.name}`}
                  onPress={() => go(`/library/${encodeURIComponent(f.perfumeKey)}`)}
                  className="min-h-touch flex-1 justify-center">
                  <Txt variant="caption" sub numberOfLines={2} ellipsizeMode="tail" testID={TestIds.libFavoriteBrand(f.perfumeKey)}>
                    {brandLabel(p.brand)}
                  </Txt>
                  <Txt variant="noteName" numberOfLines={2} ellipsizeMode="tail" className="mt-0.5" testID={TestIds.libFavoriteName(f.perfumeKey)}>
                    {p.name}
                  </Txt>
                </Pressable>
              )}
              {(missing || !p) && !other && (
                <Button
                  kind="text"
                  testID={TestIds.libFavoriteRemove(f.perfumeKey)}
                  label={S.favRemove}
                  disabled={!favReady}
                  onPress={() => fav.remove(f.perfumeKey)}
                />
              )}
            </View>
          );
        })}
      </View>
      )}
    </View>
  );
}
