import path from 'node:path';
import { defineConfig } from '@playwright/test';

import base from '../../playwright.config';

/** 화면 캡처 전용(테스트 아님, run.sh에 안 들어감): 앱 폴더에서 npx playwright test -c tests/capture/playwright.capture.config.ts */
export default defineConfig({
  ...base,
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  webServer: { ...(base.webServer as object), cwd: path.resolve(__dirname, '../..') } as typeof base.webServer,
});
