import '../global.css';

import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DraftProvider } from '@/src/blend/DraftContext';
import { CatalogProvider, useCatalog } from '@/src/catalog/CatalogContext';
import { LibraryProvider } from '@/src/library/LibraryContext';
import { markOnboardingSeen, readOnboarding, shouldShowOnboarding } from '@/src/onboarding/onboardingStore';
import { OnboardingReplayContext } from '@/src/onboarding/OnboardingReplay';
import { PrefsProvider } from '@/src/prefs/PrefsContext';
import { S } from '@/src/strings.ko';
import { FONT_SOURCES } from '@/src/ui/fontSources';
import { ICON_FONT } from '@/src/ui/Icon';
import { Onboarding } from '@/src/ui/Onboarding';
import { DraftNoticeBanner } from '@/src/ui/DraftNoticeBanner';
import { LibraryNoticeBanner } from '@/src/ui/LibraryNoticeBanner';
import { PrefsNoticeBanner } from '@/src/ui/PrefsNoticeBanner';
import { useTokenColor } from '@/src/ui/tokens';
import { Txt } from '@/src/ui/Txt';

export { ErrorBoundary } from 'expo-router';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** 샘플(가상) 카탈로그면 화면 맨 위에 늘 표시 (design_rules.md 8절, plan_b_portfolio.md 1-7) */
function SampleBanner() {
  const catalog = useCatalog();
  const insets = useSafeAreaInsets();
  if (catalog.status !== 'ready' || !catalog.isSample) return null;
  return (
    <View style={{ paddingTop: insets.top }} className="bg-accentSoft px-6 dark:bg-accentSoft-dark">
      <Txt variant="caption" className="py-1.5" testID="sampleBanner">
        {S.sampleBanner}
      </Txt>
    </View>
  );
}

type OnboardingPhase = 'checking' | 'show' | 'done';

/**
 * 첫 실행 안내(K1·K2, 5-4b): 처음 연 주소가 홈("/")일 때만 기록을 읽어, 안 봤으면 앱 대신 안내를 그린다.
 * 다른 주소로 바로 들어오면(웹) 읽지도 저장하지도 않는다. 읽는 동안(최대 3초)은 바탕만 그려 홈이 잠깐 보이지 않게.
 */
function useOnboardingPhase(): [OnboardingPhase, () => void] {
  const pathname = usePathname();
  const [initialPath] = useState(pathname);
  const [phase, setPhase] = useState<OnboardingPhase>(initialPath === '/' ? 'checking' : 'done');
  useEffect(() => {
    if (initialPath !== '/') return;
    let alive = true;
    void readOnboarding(AsyncStorage).then((state) => {
      if (alive) setPhase(shouldShowOnboarding(initialPath, state) ? 'show' : 'done');
    });
    return () => {
      alive = false;
    };
  }, [initialPath]);
  const finish = useCallback(() => {
    setPhase('done');
    void markOnboardingSeen(AsyncStorage);
  }, []);
  return [phase, finish];
}

function useSampleShown(): boolean {
  const catalog = useCatalog();
  return catalog.status === 'ready' && catalog.isSample;
}

/** 안내 · 앱 중 하나를 그린다(가상 데이터 띠 아래) */
function Body({ phase, finish }: { phase: OnboardingPhase; finish: () => void }) {
  const banner = useSampleShown();
  if (phase === 'show') return <Onboarding onDone={finish} bannerAbove={banner} />;
  if (phase === 'checking') return <View className="flex-1 bg-bg dark:bg-bg-dark" />;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const c = useTokenColor();
  // 화면 이동 중 비치는 바탕·선도 토큰 색으로
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: { ...base.colors, background: c('bg'), card: c('surface'), border: c('line'), text: c('ink'), primary: c('primary') },
  };
  // 글꼴을 못 읽어도(error) 시스템 글꼴로 계속 연다 (D6)
  const [fontsLoaded, fontError] = useFonts({ ...FONT_SOURCES, ...ICON_FONT });
  const fontsDone = fontsLoaded || !!fontError;
  const [phase, finishOnboarding] = useOnboardingPhase();
  // 마이 → [앱 안내 다시 보기](5-7): 앱 화면을 그대로 둔 채 위에 안내를 띄운다(닫으면 보던 화면)
  const [replay, setReplay] = useState(false);
  const openReplay = useCallback(() => setReplay(true), []);
  const closeReplay = useCallback(() => setReplay(false), []);

  useEffect(() => {
    if (fontError) console.warn(`[fonts] 글꼴을 읽지 못해 시스템 글꼴로 엽니다: ${fontError.message}`);
    if (fontsDone) void SplashScreen.hideAsync().catch(() => undefined);
  }, [fontsDone, fontError]);

  return (
    <SafeAreaProvider>
      <ThemeProvider value={theme}>
        <StatusBar style="auto" />
        <CatalogProvider>
          <PrefsProvider>
            <DraftProvider>
              <LibraryProvider>
              {fontsDone ? (
                <View className="flex-1 bg-bg dark:bg-bg-dark">
                  <SampleBanner />
                  {phase === 'done' && <PrefsNoticeBanner />}
                  {phase === 'done' && <DraftNoticeBanner />}
                  {phase === 'done' && <LibraryNoticeBanner />}
                  <OnboardingReplayContext.Provider value={openReplay}>
                    <Body phase={phase} finish={finishOnboarding} />
                  </OnboardingReplayContext.Provider>
                  {replay && phase === 'done' && (
                    <View
                      style={StyleSheet.absoluteFill}
                      accessibilityViewIsModal
                      importantForAccessibility="yes"
                      className="bg-bg dark:bg-bg-dark">
                      <Onboarding onDone={closeReplay} bannerAbove={false} />
                    </View>
                  )}
                </View>
              ) : null}
              </LibraryProvider>
            </DraftProvider>
          </PrefsProvider>
        </CatalogProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
