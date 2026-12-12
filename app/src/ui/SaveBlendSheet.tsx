import { useState } from 'react';
import { TextInput, View } from 'react-native';

import type { Draft } from '../blend/blendDraft';
import type { SaveCheck } from '../library/blendsKeeper';
import { autoName, nameProblem } from '../library/blendsStore';
import { useLibrary } from '../library/LibraryContext';
import { S } from '../strings.ko';
import { Button } from './Button';
import { saveSheetMode } from './saveSheetMode';
import { Sheet } from './Sheet';
import { TestIds } from './testIds';
import { useTokenColor } from './tokens';
import { Txt } from './Txt';

export type SaveOutcome = { name: string };

/**
 * [조합 저장](5-6b): 누르는 순간 같은 조합·100개를 먼저 본다 → 이름 입력 / 같은 조합 안내 / 한도 안내 중 하나.
 * 저장해도 만들던 조합(초안)은 그대로 둔다(요약 화면에 머묾, 2026-11-19 설계).
 */
export function SaveBlendSheet({ draft, check, onClose, onSaved, onOpenLibrary }: {
  draft: Draft;
  check: SaveCheck;
  onClose: () => void;
  onSaved: (o: SaveOutcome) => void;
  onOpenLibrary: () => void;
}) {
  const { keeper, items } = useLibrary();
  const color = useTokenColor();
  const [name, setName] = useState('');
  const [focused, setFocused] = useState(false);
  const problem = nameProblem(name);
  const mode = saveSheetMode(check);

  const save = () => {
    const r = keeper.add(name, draft);
    if (r.ok) onSaved({ name: r.item.name });
  };

  return (
    <Sheet visible title={S.saveTitle} onClose={onClose}>
      {mode === 'loading' ? (
        <Txt className="mt-3" accessibilityLiveRegion="polite">
          {S.libraryLoading}
        </Txt>
      ) : check?.reason === 'limit' ? (
        <Txt className="mt-3" testID={TestIds.SAVE_LIMIT} accessibilityLiveRegion="polite">
          {S.blendLimit}
        </Txt>
      ) : check?.reason === 'duplicate' ? (
        // 강도만 다르면 두 줄(첫 문장 끝 마침표) — 큰 글씨에서 한 문장처럼 이어 붙지 않게(2026-11-20 담당자 폰 확인)
        <View className="mt-3" testID={TestIds.SAVE_DUPLICATE} accessibilityLiveRegion="polite">
          <Txt testID={TestIds.SAVE_DUPLICATE_LINE}>{check.levelsDiffer ? `${S.blendDuplicate(check.item.name)}.` : S.blendDuplicate(check.item.name)}</Txt>
          {check.levelsDiffer && (
            <Txt className="mt-1" testID={TestIds.SAVE_DUPLICATE_LEVELS}>
              {S.blendDuplicateLevels}
            </Txt>
          )}
        </View>
      ) : (
        <View className="mt-3">
          <Txt variant="label">{S.saveNameLabel}</Txt>
          <View
            className={`mt-2 min-h-touch justify-center rounded border bg-surfaceAlt px-3 dark:bg-surfaceAlt-dark ${
              problem ? 'border-accentStrong dark:border-accentStrong-dark' : focused ? 'border-primary dark:border-primary-dark' : 'border-surfaceAlt dark:border-surfaceAlt-dark'
            }`}>
            <TextInput
              testID={TestIds.BLEND_NAME_FIELD}
              id="blend-name"
              autoComplete="off"
              nativeID="blend-name"
              value={name}
              onChangeText={setName}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={autoName(items.map((b) => b.name))}
              placeholderTextColor={color('inkSub')}
              accessibilityLabel={S.saveNameLabel}
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => !problem && save()}
              className="min-h-touch font-sans text-body text-ink dark:text-ink-dark"
            />
          </View>
          {problem ? (
            <Txt variant="caption" testID={TestIds.SAVE_ERROR} accessibilityLiveRegion="polite" className="mt-1 text-accentStrong dark:text-accentStrong-dark">
              {S.blendNameTooLong}
            </Txt>
          ) : (
            <Txt variant="caption" sub className="mt-1">
              {S.saveNameHint}
            </Txt>
          )}
        </View>
      )}
      <View className="mt-6 gap-2">
        {mode === 'name' && <Button testID={TestIds.CONFIRM_SAVE} label={S.saveConfirm} disabled={problem !== null} onPress={save} />}
        {check?.reason === 'duplicate' && check.levelsDiffer && (
          <Button
            testID={TestIds.SAVE_UPDATE_LEVELS}
            label={S.blendUpdateLevels}
            onPress={() => {
              keeper.updateLevels(check.item.id, draft);
              onSaved({ name: check.item.name });
            }}
          />
        )}
        {(mode === 'duplicate' || mode === 'limit') && <Button kind="secondary" testID={TestIds.SAVE_OPEN_LIBRARY} label={S.openLibrary} onPress={onOpenLibrary} />}
        <Button kind="text" testID={TestIds.SAVE_CANCEL} label={S.cancel} onPress={onClose} />
      </View>
    </Sheet>
  );
}
