import { useDeferredValue, useMemo, useState } from 'react';
import { Platform, Pressable, TextInput, useWindowDimensions, View } from 'react-native';

import { searchNotes } from '@/src/blend/blendDraft';
import { useCatalog } from '@/src/catalog/CatalogContext';
import Constants from 'expo-constants';

import { AppConfig } from '@/src/config';
import type { Note } from '@/src/engine/types';
import { useReplayOnboarding } from '@/src/onboarding/OnboardingReplay';
import { usePrefs } from '@/src/prefs/PrefsContext';
import { addDisliked, MAX_DISLIKED, MAX_PREFERRED, removeDisliked, togglePreferred } from '@/src/prefs/prefsStore';
import { S } from '@/src/strings.ko';
import { Button } from '@/src/ui/Button';
import { Icon } from '@/src/ui/Icon';
import { useNoteNames } from '@/src/ui/NoteName';
import { familyName } from '@/src/ui/NoteParts';
import { Header, Screen } from '@/src/ui/Screen';
import { TestIds } from '@/src/ui/testIds';
import { useTokenColor } from '@/src/ui/tokens';
import { Txt } from '@/src/ui/Txt';
import { myLeadVariant, myTitleVariant } from '@/src/ui/webLayout';

/**
 * 마이 (5-4a): 불호 노트 · 선호 계열(로그인 없이 기기 저장, 승인 C1~C3).
 * 로그인·계정은 아직 없어서 아래에 "곧 열려요" 안내(5-5 · 5-7).
 */
export default function MyScreen() {
  const catalog = useCatalog();
  // 개수 제한은 파일 기준(지금 카탈로그에 없어 숨은 것도 셈, 5-4a 리뷰 중간 1)
  const { prefs, stored, update } = usePrefs();
  const names = useNoteNames();
  const color = useTokenColor();
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [notice, setNotice] = useState<'dislike' | 'prefer' | null>(null);
  const deferred = useDeferredValue(query);
  // 설명 글씨: 웹 PC 배치에서만 16px (Plan B 6-7 (c), 폰·태블릿은 12px 그대로)
  const { width } = useWindowDimensions();
  const leadVariant = myLeadVariant(Platform.OS, width);
  // 제목은 그때 설명보다 크고 굵게 (담당자 웹 확인 11-18)
  const titleVariant = myTitleVariant(Platform.OS, width);

  const cat = catalog.status === 'ready' ? catalog.catalog : null;
  const noteByKey = useMemo(() => new Map((cat?.notes ?? []).map((n) => [n.key, n])), [cat]);
  const results = useMemo(() => (cat ? searchNotes(cat, deferred) : []), [cat, deferred]);

  if (!cat) {
    return (
      <Screen needsCatalog>
        <Header title={S.tabMy} />
      </Screen>
    );
  }
  const families = [...cat.families].sort((a, b) => a.wheelOrder - b.wheelOrder);
  const disliked = new Set(prefs.disliked);

  const add = (n: Note) => {
    if (stored.disliked.length >= MAX_DISLIKED && !stored.disliked.includes(n.key)) {
      setNotice('dislike');
      return;
    }
    update((p) => addDisliked(p, n.key));
    setNotice(null);
  };
  const replayOnboarding = useReplayOnboarding();
  const toggle = (code: string) => {
    if (!stored.preferred.includes(code) && stored.preferred.length >= MAX_PREFERRED) {
      setNotice('prefer');
      return;
    }
    update((p) => togglePreferred(p, code));
    setNotice(null);
  };

  return (
    <Screen>
      <Header title={S.tabMy} />

      {/* 불호 노트 */}
      <Txt variant={titleVariant} testID="my:dislikeTitle">
        {S.dislikeTitle}
      </Txt>
      <Txt variant={leadVariant} sub className="mt-1" testID="my:dislikeLead">
        {S.dislikeLead}
      </Txt>
      <View className="mt-2 flex-row flex-wrap gap-x-3">
        {prefs.disliked.length === 0 ? (
          <Txt variant="label" sub className="py-3">
            {S.dislikeEmpty}
          </Txt>
        ) : (
          prefs.disliked.map((k) => {
            const n = noteByKey.get(k);
            const label = n ? names.label(n) : k;
            return (
              <Pressable
                key={k}
                testID={TestIds.dislikedChip(k)}
                accessibilityRole="button"
                accessibilityLabel={`${label}${S.dislikeRemove}`}
                onPress={() => update((p) => removeDisliked(p, k))}
                className="min-h-touch justify-center">
                <View className="h-9 flex-row items-center gap-1 rounded-chip border border-line bg-surfaceAlt pl-2.5 pr-1.5 dark:border-line-dark dark:bg-surfaceAlt-dark">
                  <Txt variant="label">{label}</Txt>
                  <Icon name="close" size={16} color="inkSub" />
                </View>
              </Pressable>
            );
          })
        )}
      </View>
      {notice === 'dislike' && (
        <Txt variant="label" testID={TestIds.DISLIKE_NOTICE} accessibilityLiveRegion="polite" className="mt-2 text-accentStrong dark:text-accentStrong-dark">
          {S.dislikeLimit}
        </Txt>
      )}
      <View
        className={`mt-3 min-h-touch flex-row items-center gap-2 rounded border bg-surfaceAlt px-3 dark:bg-surfaceAlt-dark ${
          focused ? 'border-primary dark:border-primary-dark' : 'border-surfaceAlt dark:border-surfaceAlt-dark'
        }`}>
        <Icon name="search" color="inkSub" />
        <TextInput
          testID={TestIds.DISLIKE_SEARCH}
          value={query}
          onChangeText={setQuery}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={S.dislikeSearchPlaceholder}
          placeholderTextColor={color('inkSub')}
          accessibilityLabel={S.dislikeSearchLabel}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          id="dislike-search"
          autoComplete="off"
          className="min-h-touch min-w-0 flex-1 font-sans text-body text-ink dark:text-ink-dark"
        />
        {query !== '' && (
          <Pressable
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel="검색어 지우기"
            className="-mr-3 h-12 w-12 items-center justify-center">
            <Icon name="close" color="inkSub" size={20} />
          </Pressable>
        )}
      </View>
      {deferred.trim() !== '' && (
        <View className="mt-2">
          {results.length === 0 ? (
            <Txt sub className="mt-2">
              {S.searchEmpty}
            </Txt>
          ) : (
            <View className="flex-row flex-wrap gap-x-3">
              {results.map((n) => {
                const on = disliked.has(n.key);
                const label = names.label(n);
                return (
                  <Pressable
                    key={n.key}
                    testID={TestIds.dislikeOption(n.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${label}, ${familyName(cat, n.family)}${on ? S.dislikeAdded : ''}`}
                    onPress={() => (on ? update((p) => removeDisliked(p, n.key)) : add(n))}
                    className="min-h-touch justify-center">
                    <View
                      className={`h-9 flex-row items-center gap-1 rounded-chip border px-2.5 ${
                        on ? 'border-ink bg-surfaceAlt dark:border-ink-dark dark:bg-surfaceAlt-dark' : 'border-line dark:border-line-dark'
                      }`}>
                      {on && <Icon name="check" size={16} color="ink" />}
                      <Txt variant="label">{label}</Txt>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      )}

      {/* 선호 계열 */}
      <Txt variant={titleVariant} className="mt-8" testID="my:preferTitle">
        {S.preferTitle}
      </Txt>
      <Txt variant={leadVariant} sub className="mt-1" testID="my:preferLead">
        {`${S.preferLead} (${prefs.preferred.length}/${MAX_PREFERRED})`}
      </Txt>
      <View className="mt-2 flex-row flex-wrap gap-x-3">
        {families.map((f) => {
          const on = prefs.preferred.includes(f.code);
          return (
            <Pressable
              key={f.code}
              testID={TestIds.preferredFamily(f.code)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={f.nameKo}
              onPress={() => toggle(f.code)}
              // 5-7(2026-12-12): 3개를 다 골랐으면 나머지는 흐리게(누르면 "최대 3개" 안내는 그대로)
              style={!on && prefs.preferred.length >= MAX_PREFERRED ? { opacity: 0.55 } : undefined}
              accessibilityHint={!on && prefs.preferred.length >= MAX_PREFERRED ? S.preferredFullHint : undefined}
              className="min-h-touch justify-center">
              <View
                className={`h-9 flex-row items-center gap-1 rounded-chip border px-2.5 ${
                  on ? 'border-primary bg-surface dark:border-primary-dark dark:bg-surface-dark' : 'border-line dark:border-line-dark'
                }`}>
                {on && <Icon name="check" size={16} color="primary" />}
                <Txt variant="label" className={on ? 'text-primary dark:text-primary-dark' : undefined}>
                  {familyName(cat, f.code)}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </View>
      {notice === 'prefer' && (
        <Txt variant="label" testID={TestIds.PREFER_NOTICE} accessibilityLiveRegion="polite" className="mt-2 text-accentStrong dark:text-accentStrong-dark">
          {S.preferLimit}
        </Txt>
      )}

      {/* 로그인·계정 (5-5 · 5-7). Plan B 데모(결정 ⑤)는 로그인 화면·문구 대신 안내 한 줄 */}
      <View testID={TestIds.EMPTY_STATE} className="mt-10">
        {AppConfig.demoMode ? (
          <Txt sub testID={TestIds.MY_DEMO_NOTE}>
            {S.myDemoNote}
          </Txt>
        ) : (
          <Txt sub>{S.soonMy}</Txt>
        )}
      </View>
      {/* 앱 정보(5-7, 2026-12-12): 데모는 데이터 출처 대신 "가상 데이터로 만든 데모" 안내 + 버전 */}
      <View testID={TestIds.MY_APP_INFO} className="mt-4">
        {AppConfig.demoMode && <Txt sub>{S.demoInfo}</Txt>}
        <Txt variant="caption" sub className="mt-1">
          {S.appVersion(Constants.expoConfig?.version ?? '0.0.0')}
        </Txt>
      </View>
      <View className="mt-4 items-start">
        <Button kind="secondary" testID={TestIds.MY_REPLAY_ONBOARDING} label={S.replayOnboarding} onPress={replayOnboarding} />
      </View>
    </Screen>
  );
}
