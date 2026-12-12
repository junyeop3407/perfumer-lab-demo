import { defineConfig } from '@playwright/test';

import base from './playwright.config';

/**
 * 개발 서버(npx expo start) 웹 첫 진입 확인 (2026-11-17 담당자 웹 PC 확인에서 발견).
 * 다른 화면 테스트는 내보낸 웹 빌드(dist-test)로 도는데, 개발 서버는 CSS를 JS가 나중에 넣어서
 * 라이브러리가 다른 길로 움직인다(react-native-css-interop color-scheme.js). 그 차이를 여기서 본다.
 */
const PORT = 8099;
export default defineConfig({
  ...base,
  testDir: './tests/devweb',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `npx expo start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    env: { CI: '1', BROWSER: 'none', EXPO_NO_TELEMETRY: '1' },
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
