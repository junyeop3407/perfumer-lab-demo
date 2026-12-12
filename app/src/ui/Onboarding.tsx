/**
 * 첫 실행 안내 3장 (승인 K1·K2, 5-4b, 시안 docs/design/onboarding_mock.html 2차 + 담당자 수정 2026-11-17).
 * - 모든 장 오른쪽 위 [건너뛰기](마지막 장은 자리만 남기고 숨김), 아래 점 + [다음] → 마지막 [시작하기].
 * - 제목 시작 높이는 장마다 같다(넘길 때 위아래로 움직이지 않게). 내용이 길면(글자 200%) 가운데만 스크롤.
 * - PC 넓은 화면에서는 폰 폭(max-w-onboarding 420)으로 가운데.
 * - 안드로이드 뒤로 = 건너뛰기.
 */
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { S } from '../strings.ko';
import { Button } from './Button';
import { GradeBadge } from './Grade';
import { Icon } from './Icon';
import { Ticks } from './Intensity';
import { TestIds, type IntensityLevel } from './testIds';
import { Txt } from './Txt';

const PAGES = S.onboardingPages.length;

export function Onboarding({ onDone, bannerAbove }: { onDone: () => void; bannerAbove: boolean }) {
  const [page, setPage] = useState(0);
  const insets = useSafeAreaInsets();
  const last = page === PAGES - 1;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onDone();
      return true;
    });
    return () => sub.remove();
  }, [onDone]);

  const { title, body } = S.onboardingPages[page];
  return (
    <View
      style={{ paddingTop: bannerAbove ? 0 : insets.top, paddingBottom: insets.bottom }}
      className="flex-1 items-center bg-bg dark:bg-bg-dark">
      <View testID={TestIds.ONBOARDING} accessibilityLabel={S.onboardingStep(page + 1, PAGES)} className="w-full max-w-onboarding flex-1 px-6">
        <View className="min-h-touch flex-row items-center justify-end">
          {!last && (
            <Pressable
              testID={TestIds.ONBOARDING_SKIP}
              accessibilityRole="button"
              onPress={onDone}
              className="-mr-3 min-h-touch justify-center px-3">
              <Txt variant="label" className="text-primary dark:text-primary-dark">
                {S.onboardingSkip}
              </Txt>
            </Pressable>
          )}
        </View>
        {/* key: 장을 넘기면 스크롤을 맨 위로(글자 200%, 5-4b 리뷰) */}
        <ScrollView key={page} className="flex-1" contentContainerClassName="pb-4 pt-12">
          <Txt variant="display" testID={TestIds.ONBOARDING_TITLE} accessibilityRole="header">
            {title}
          </Txt>
          <Txt sub className="mt-3">
            {body}
          </Txt>
          <View className="mt-8">{page === 0 ? <LayersFigure /> : page === 1 ? <AccordFigure /> : <PrefsFigure />}</View>
          {page === 1 && (
            <Txt variant="caption" sub className="mt-3">
              {S.onboardingNote}
            </Txt>
          )}
        </ScrollView>
        <View className="pb-8 pt-2">
          <View
            accessible
            accessibilityLabel={S.onboardingStep(page + 1, PAGES)}
            className="mb-4 flex-row items-center justify-center gap-2">
            {S.onboardingPages.map((_, i) => (
              <View
                key={i}
                className={`h-1.5 rounded-full ${i === page ? 'w-4 bg-primary dark:bg-primary-dark' : 'w-1.5 bg-line dark:bg-line-dark'}`}
              />
            ))}
          </View>
          {last ? (
            <Button testID={TestIds.ONBOARDING_START} label={S.onboardingStart} onPress={onDone} />
          ) : (
            <Button testID={TestIds.ONBOARDING_NEXT} label={S.onboardingNext} onPress={() => setPage(page + 1)} />
          )}
        </View>
      </View>
    </View>
  );
}

const CARD = 'rounded border border-line bg-surface dark:border-line-dark dark:bg-surface-dark';

/** 1장: 처방전 모양(TOP · MIDDLE · BASE, 강도 눈금) */
function LayersFigure() {
  const rows: [string, IntensityLevel, string][] = [
    ['TOP', 'strong', '강'],
    ['MIDDLE', 'medium', '중'],
    ['BASE', 'weak', '약'],
  ];
  return (
    <View className={`${CARD} px-4 py-2`}>
      {rows.map(([layer, level, levelKo], i) => (
        <View key={layer} className={`flex-row items-center gap-2 py-3.5 ${i < 2 ? 'border-b border-line dark:border-line-dark' : ''}`}>
          {/* 층 이름은 줄어들지 않고 글자만큼 넓어진다(큰 글씨에서 "MIDD / LE" 쪼개짐, 2026-11-17 담당자 폰) */}
          <Txt variant="layer" sub testID={TestIds.onboardingLayer(layer)} className="min-w-20 shrink-0">
            {layer}
          </Txt>
          <View className="flex-1">
            <Txt variant="noteName">{S.onboardingExampleNotes[i]}</Txt>
            <Txt variant="caption" sub>
              {S.onboardingWhen[i]}
            </Txt>
          </View>
          <View className="flex-row items-center gap-1.5">
            <Ticks level={level} className="bg-primary dark:bg-primary-dark" />
            <Txt variant="caption" sub>
              {levelKo}
            </Txt>
          </View>
        </View>
      ))}
    </View>
  );
}

/** 2장: 어코드 막대 → 예시 향수 + 매우 비슷 */
function AccordFigure() {
  return (
    <View className={`${CARD} p-4`}>
      {S.onboardingExampleAccords.map(([name, pct], i) => (
        <View key={name} className={i > 0 ? 'mt-2.5' : ''}>
          <View className="flex-row justify-between">
            <Txt variant="label">{name}</Txt>
            <Txt variant="label">{`${pct}%`}</Txt>
          </View>
          <View className="mt-1 h-1.5 bg-surfaceAlt dark:bg-surfaceAlt-dark">
            <View style={{ width: `${pct}%` }} className="h-1.5 bg-primary dark:bg-primary-dark" />
          </View>
        </View>
      ))}
      <View className="my-3 items-center" accessible={false}>
        <Icon name="arrowDown" size={16} color="inkSub" />
      </View>
      <View className="flex-row items-center justify-between gap-2 border-t border-line pt-3 dark:border-line-dark">
        <Txt className="font-serif">{S.onboardingExamplePerfume}</Txt>
        <View className="flex-row items-center gap-1.5">
          <GradeBadge grade="VERY_SIMILAR" />
          <Txt variant="label" className="font-sans-semibold">
            82%
          </Txt>
        </View>
      </View>
    </View>
  );
}

/** 3장: 불호 노트 칩 · 선호 계열 칩(마이 화면과 같은 모양) */
function PrefsFigure() {
  return (
    <View className={`${CARD} p-4`}>
      <Txt variant="label">{S.dislikeTitle}</Txt>
      <View className="mt-2 flex-row flex-wrap gap-2">
        {S.onboardingExampleDisliked.map((n) => (
          <View
            key={n}
            className="h-9 flex-row items-center gap-1 rounded-chip border border-line bg-surfaceAlt pl-2.5 pr-1.5 dark:border-line-dark dark:bg-surfaceAlt-dark">
            <Txt variant="label">{n}</Txt>
            <Icon name="close" size={16} color="inkSub" />
          </View>
        ))}
      </View>
      <View className="mt-4 flex-row items-baseline gap-1.5">
        <Txt variant="label">{S.preferTitle}</Txt>
        <Txt variant="caption" sub>
          {S.onboardingMaxPreferred}
        </Txt>
      </View>
      <View className="mt-2 flex-row flex-wrap gap-2">
        {S.onboardingExampleFamilies.map(([n, on]) => (
          <View
            key={n}
            className={`h-9 flex-row items-center gap-1 rounded-chip border px-2.5 ${
              on ? 'border-primary bg-surface dark:border-primary-dark dark:bg-surface-dark' : 'border-line dark:border-line-dark'
            }`}>
            {on && <Icon name="check" size={16} color="primary" />}
            <Txt variant="label" className={on ? 'text-primary dark:text-primary-dark' : undefined}>
              {n}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}
