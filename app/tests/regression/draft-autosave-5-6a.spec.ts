import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6a 만들던 조합 자동 저장 — 웹(브라우저 localStorage)에서 (2026-11-19 담당자 OK, docs/plan_5_6_draft.md). 회귀 테스트 — 승인 목록 아님(승인은 E1).
 */
const KEY = 'perfumer-lab.v1.draft';
const BACKUP = 'perfumer-lab.v1.draft.backup';
const fileOf = (notes: { noteKey: string; layer: string; level: string }[], nextLevel = 'medium') =>
  JSON.stringify({ v: 1, draft: { families: ['citrus', 'floral'], notes }, nextLevel, savedAt: '2026-11-19T00:00:00.000Z' });
const stored = (app: { page: import('@playwright/test').Page }, key = KEY) => app.page.evaluate((k) => localStorage.getItem(k), key);

test('첫 실행(저장된 초안 없음) → 홈에 [이어 하기]가 없다', async ({ app }) => {
  await app.launchApp();
  expect(await app.exists(T.RESUME_BLEND)).toBe(false);
  expect(await stored(app)).toBeNull();
});

test('노트를 고르면 저장되고, 새로 고침 뒤 [이어 하기]로 노트·강도 그대로', async ({ app }) => {
  await app.launchApp();
  await app.startNewBlend('citrus', 'floral');
  await app.pickNote('top', 'lemon', 'strong');
  await app.pickNote('middle', 'rose', 'medium');
  await app.waitUntil(async () => (await stored(app))?.includes('"rose"') ?? false, 3_000, '0.3초 뒤 저장');
  await app.page.goto('/'); // 같은 탭에서 홈 주소로 다시 열기(새로 고침하면 노트 화면이 다시 열림)
  await app.waitForTag(T.TAB_HOME);
  await app.click(T.RESUME_BLEND);
  await app.waitForTag(T.NOTE_LIST);
  expect(await app.textOf(T.selectedNote('top', 'lemon'))).toContain('강');
  expect(await app.textOf(T.selectedNote('middle', 'rose'))).toContain('중');
});

test('고른 직후 바로 탭을 닫아도(0.3초 전) 저장된다 — 페이지를 떠날 때 바로 씀', async ({ app }) => {
  await app.launchApp();
  await app.startNewBlend('citrus');
  await app.pickNote('top', 'lemon', 'strong');
  // 헛돌지 않게: 아직 0.3초가 안 지나 저장되지 않은 상태에서 닫아야 "떠날 때 바로 씀"을 시험한다
  expect(await stored(app), '아직 저장 전이어야 함(0.3초 모으는 중)').toBeNull();
  await app.restartApp(); // 기다리지 않고 바로 닫기
  await app.click(T.RESUME_BLEND);
  await app.waitForTag(T.NOTE_LIST);
  expect(await app.textOf(T.selectedNote('top', 'lemon'))).toContain('강');
});

test('새 조합을 시작하면(노트 0개) 저장된 초안 키가 지워진다', async ({ app }) => {
  await app.seedStorage(KEY, fileOf([{ noteKey: 'lemon', layer: 'top', level: 'strong' }]));
  await app.launchApp();
  await app.waitForTag(T.RESUME_BLEND);
  await app.startNewBlend('woody');
  await app.waitUntil(async () => (await stored(app)) === null, 3_000, '키 삭제');
  await app.openTab(T.TAB_HOME);
  expect(await app.exists(T.RESUME_BLEND)).toBe(false);
});

for (const [name, raw] of [
  ['깨진 값', '{broken'],
  ['모르는 버전', JSON.stringify({ v: 7, draft: {} })],
] as const) {
  test(`저장된 초안이 ${name} → 앱은 멈추지 않고 빈 상태 + 안내 한 번, 바꾸면 원본을 백업`, async ({ app }) => {
    await app.seedStorage(KEY, raw);
    await app.launchApp();
    await app.waitForTag(T.DRAFT_NOTICE);
    await expect(app.node(T.DRAFT_NOTICE)).toHaveText('만들던 조합을 불러오지 못해 새로 시작해요.');
    expect(await app.exists(T.RESUME_BLEND)).toBe(false);
    await app.click(T.DRAFT_NOTICE_CLOSE);
    await expect(app.page.getByTestId(T.DRAFT_NOTICE)).toHaveCount(0);
    await app.startNewBlend('citrus');
    await app.pickNote('top', 'lemon', 'strong');
    await app.waitUntil(async () => (await stored(app))?.includes('"lemon"') ?? false, 3_000, '새 초안 저장');
    expect(await stored(app, BACKUP)).toBe(raw);
  });
}

test('빈 값("")은 안내 없이 빈 상태', async ({ app }) => {
  await app.seedStorage(KEY, '');
  await app.launchApp();
  expect(await app.exists(T.DRAFT_NOTICE)).toBe(false);
  expect(await app.exists(T.RESUME_BLEND)).toBe(false);
});

test('저장 실패(시크릿 창·저장공간 가득 흉내) → 안내 한 번, 앱은 계속 동작', async ({ app }) => {
  await app.context.addInitScript((key) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) throw new DOMException('저장공간 가득(테스트)', 'QuotaExceededError');
      return set.call(this, k, v);
    };
  }, KEY);
  await app.launchApp();
  await app.startNewBlend('citrus', 'floral');
  await app.pickNote('top', 'lemon', 'strong');
  await app.waitForTag(T.DRAFT_NOTICE);
  await expect(app.node(T.DRAFT_NOTICE)).toHaveText('지금은 기기에 저장할 수 없어요. 앱을 닫으면 만들던 조합이 사라져요.');
  await app.click(T.DRAFT_NOTICE_CLOSE);
  await app.pickNote('middle', 'rose', 'medium');
  await app.page.waitForTimeout(600);
  expect(await app.exists(T.DRAFT_NOTICE), '한 번만').toBe(false);
  await app.goToSummary();
  await app.showRecommendations();
  expect(await app.recommendations()).toHaveLength(10);
});

test('카탈로그에 없는 노트가 저장돼 있으면 화면에서만 빼고, 바꿔 저장해도 파일에는 남는다', async ({ app }) => {
  await app.seedStorage(
    KEY,
    fileOf([
      { noteKey: 'lemon', layer: 'top', level: 'strong' },
      { noteKey: 'no-such-note', layer: 'base', level: 'weak' },
    ]),
  );
  await app.launchApp();
  await app.click(T.RESUME_BLEND);
  await app.waitForTag(T.NOTE_LIST);
  expect(await app.exists(T.selectedNote('top', 'lemon'))).toBe(true);
  expect(await app.exists(T.selectedNote('base', 'no-such-note'))).toBe(false);
  await app.pickNote('middle', 'rose', 'medium');
  await app.waitUntil(async () => (await stored(app))?.includes('"rose"') ?? false, 3_000, '저장');
  expect(await stored(app)).toContain('no-such-note');
});

test('같은 노트가 두 층에 저장돼 있으면(엔진이 거부하는 꼴) 처음 것만 보이고 추천이 된다', async ({ app }) => {
  await app.seedStorage(
    KEY,
    fileOf([
      { noteKey: 'lemon', layer: 'top', level: 'strong' },
      { noteKey: 'lemon', layer: 'base', level: 'weak' },
      { noteKey: 'rose', layer: 'middle', level: 'medium' },
    ]),
  );
  await app.launchApp();
  await app.click(T.RESUME_BLEND);
  await app.waitForTag(T.NOTE_LIST);
  expect(await app.exists(T.selectedNote('base', 'lemon'))).toBe(false);
  await app.goToSummary();
  await app.showRecommendations();
  expect(await app.recommendations()).toHaveLength(10);
});

test('노트 최대치(층마다 3개) 초안도 그대로 이어 한다', async ({ app }) => {
  const nine = {
    top: ['lemon', 'bergamot', 'grapefruit'],
    middle: ['rose', 'jasmine', 'osmanthus'],
    base: ['sandalwood', 'cedarwood', 'vetiver'],
  } as const;
  await app.launchApp();
  await app.startNewBlend('citrus', 'floral', 'woody');
  for (const [layer, keys] of Object.entries(nine)) for (const k of keys) await app.pickNote(layer as 'top', k, 'medium');
  await app.waitUntil(async () => ((await stored(app))?.match(/noteKey/g)?.length ?? 0) === 9, 3_000, '9개 저장');
  await app.restartApp();
  await app.click(T.RESUME_BLEND);
  await app.waitForTag(T.NOTE_LIST);
  for (const [layer, keys] of Object.entries(nine)) for (const k of keys) expect(await app.exists(T.selectedNote(layer as 'top', k)), `${layer}/${k}`).toBe(true);
});

test('다른 앱 이름 키(scent.* 옛 키, 다른 프로젝트 키)는 건드리지 않는다', async ({ app }) => {
  const others: Record<string, string> = { 'scent.draft': 'old-key', draft: 'other project', 'other-project.v1.draft': 'x', 'scent.prefs.backup': 'b' };
  for (const [k, v] of Object.entries(others)) await app.seedStorage(k, v);
  await app.launchApp();
  await app.startNewBlend('citrus');
  await app.pickNote('top', 'lemon', 'strong');
  await app.waitUntil(async () => (await stored(app)) !== null, 3_000, '저장');
  await app.startNewBlend('woody');
  await app.waitUntil(async () => (await stored(app)) === null, 3_000, '지움');
  for (const [k, v] of Object.entries(others)) expect(await stored(app, k), k).toBe(v);
});
