import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6b 조합 저장·보관함 — 웹(localStorage) (2026-11-19 담당자 OK, docs/plan_5_6_draft.md). 회귀 테스트 — 승인 목록 아님(승인은 D1d·D2d).
 */
const KEY = 'perfumer-lab.v1.blends';
const BACKUP = 'perfumer-lab.v1.blends.backup';
const DRAFT = 'perfumer-lab.v1.draft';
type App = Parameters<Parameters<typeof test>[2]>[0]['app'];
const get = (app: App, key = KEY) => app.page.evaluate((k) => localStorage.getItem(k), key);
const items = async (app: App) => (JSON.parse((await get(app)) ?? '{"items":[]}').items as { name: string; notes: { level: string }[] }[]);
const file = (list: { id: string; name: string; notes: { noteKey: string; layer: string; level: string }[] }[]) =>
  JSON.stringify({ v: 1, items: list.map((b) => ({ families: ['citrus'], createdAt: '2026-11-19T00:00:00.000Z', updatedAt: '2026-11-19T00:00:00.000Z', ...b })) });
const A3 = [
  { noteKey: 'lemon', layer: 'top', level: 'strong' },
  { noteKey: 'rose', layer: 'middle', level: 'medium' },
  { noteKey: 'sandalwood', layer: 'base', level: 'weak' },
];

async function saveCurrent(app: App, name: string) {
  await app.click(T.SAVE_BLEND);
  await app.waitForTag(T.BLEND_NAME_FIELD);
  await app.node(T.BLEND_NAME_FIELD).fill(name);
  await app.click(T.CONFIRM_SAVE);
  await app.waitForTag(T.SAVED_NOTICE);
}

async function openLibrary(app: App) {
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.LIBRARY_SCREEN);
}

test('빈 보관함: 안내 문구 + [새 조합 만들기]', async ({ app }) => {
  await app.launchApp();
  await openLibrary(app);
  await expect(app.node(T.EMPTY_STATE)).toContainText('아직 저장한 조합이 없어요');
  await app.click(T.LIB_NEW_BLEND);
  await app.waitForTag(T.family('citrus'));
});

test('저장 → 보관함에 이름·개수, 초안(만들던 조합)은 그대로, scent.* 옛 키도 그대로', async ({ app }) => {
  await app.seedStorage('scent.prefs.backup', 'keep-me');
  await app.seedStorage('other-project.v1.blends', 'x');
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await app.waitUntil(async () => (await get(app, DRAFT)) !== null, 3_000, '초안 저장');
  const draftBefore = JSON.parse((await get(app, DRAFT))!).draft;
  await saveCurrent(app, '봄 산책');
  expect((await items(app)).map((b) => b.name)).toEqual(['봄 산책']);
  expect(JSON.parse((await get(app, DRAFT))!).draft).toEqual(draftBefore);
  await openLibrary(app);
  await app.waitForTag(T.libBlend('봄 산책'));
  await expect(app.node(T.LIB_COUNT)).toHaveText('조합 1 / 100');
  await app.openTab(T.TAB_HOME);
  await app.waitForTag(T.RESUME_BLEND);
  expect(await get(app, 'scent.prefs.backup')).toBe('keep-me');
  expect(await get(app, 'other-project.v1.blends')).toBe('x');
});

test('이름을 비우거나 공백만이면 "조합 N"', async ({ app }) => {
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await saveCurrent(app, '   ');
  expect((await items(app)).map((b) => b.name)).toEqual(['조합 1']);
});

test('이름 40자는 되고 41자는 안내 + 저장 버튼 꺼짐', async ({ app }) => {
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await app.node(T.BLEND_NAME_FIELD).fill('가'.repeat(41));
  await expect(app.node(T.SAVE_ERROR)).toHaveText('이름은 40자까지 쓸 수 있어요');
  await expect(app.node(T.CONFIRM_SAVE)).toBeDisabled();
  await app.node(T.BLEND_NAME_FIELD).fill('가'.repeat(40));
  expect(await app.exists(T.SAVE_ERROR)).toBe(false);
  await app.click(T.CONFIRM_SAVE);
  await app.waitForTag(T.SAVED_NOTICE);
  expect((await items(app))[0].name).toBe('가'.repeat(40));
});

for (const name of ['봄', '🌸 꽃 향 🌸', 'عطر الورد', '봄 Spring 산책']) {
  test(`이름 그대로 저장·표시: ${name}`, async ({ app }) => {
    await app.launchApp();
    await app.buildA3Blend();
    await app.goToSummary();
    await saveCurrent(app, name);
    await openLibrary(app);
    await expect(app.node(T.libBlendName(name))).toHaveText(name);
  });
}

test('긴 이름은 목록에서 두 줄까지(말줄임)', async ({ app }) => {
  const long = '아주 긴 이름 '.repeat(6).slice(0, 40).trimEnd(); // 공백으로 끝나면 저장할 때 잘려 이름이 달라짐
  await app.seedStorage(KEY, file([{ id: 'x', name: long, notes: A3 }]));
  await app.launchAppWith({ width: 360, height: 800 });
  await openLibrary(app);
  const clamp = await app.node(T.libBlendName(long)).evaluate((el) => getComputedStyle(el).webkitLineClamp);
  expect(clamp).toBe('2');
});

test('같은 조합(순서만 다름)은 새로 만들지 않고 안내, 강도만 다르면 바꾸기', async ({ app }) => {
  await app.seedStorage(KEY, file([{ id: 'x', name: '봄', notes: A3 }]));
  await app.launchApp();
  await app.buildA3Blend(); // 레몬 강·장미 중·샌달우드 약 = 같음
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await expect(app.node(T.SAVE_DUPLICATE)).toHaveText("이미 '봄'(으)로 저장돼 있어요");
  expect(await app.exists(T.BLEND_NAME_FIELD)).toBe(false);
  await app.click(T.SAVE_CANCEL);
  expect(await items(app)).toHaveLength(1);

  await app.click(T.EDIT_NOTES);
  await app.pickNote('top', 'lemon', 'weak'); // 강도만 바꿈
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await expect(app.node(T.SAVE_DUPLICATE)).toContainText('강도만 달라요');
  await app.click(T.SAVE_UPDATE_LEVELS);
  await app.waitUntil(async () => (await items(app))[0].notes[0].level === 'weak', 3_000, '강도 바꿈');
  expect(await items(app)).toHaveLength(1);
});

test('100개면 저장하지 않고 안내만, 아무것도 지우지 않음', async ({ app }) => {
  const hundred = Array.from({ length: 100 }, (_, i) => ({ id: `b${i}`, name: `조합 ${i + 1}`, notes: [{ noteKey: 'bergamot', layer: 'top', level: 'medium' }] }));
  hundred[99].notes = [{ noteKey: 'grapefruit', layer: 'top', level: 'medium' }];
  await app.seedStorage(KEY, file(hundred));
  await app.launchApp();
  const before = await get(app);
  await app.buildA3Blend();
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await expect(app.node(T.SAVE_LIMIT)).toHaveText('조합은 100개까지 저장돼요. 보관함에서 지운 뒤 다시 저장해 주세요.');
  expect(await app.exists(T.BLEND_NAME_FIELD)).toBe(false);
  expect(await get(app)).toBe(before);
  await app.click(T.SAVE_CANCEL);
  await openLibrary(app);
  await expect(app.node(T.LIB_COUNT)).toHaveText('조합 100 / 100');
  expect(await app.page.getByTestId(/^library:blend:/).count()).toBe(100); // 많을 때 목록(스크롤)
});

test('이름 바꾸기, 지우기는 확인 뒤에만 — 취소하면 그대로, 지우면 목록·개수 갱신', async ({ app }) => {
  await app.seedStorage(KEY, file([{ id: 'a', name: '봄', notes: A3 }, { id: 'b', name: '여름', notes: [{ noteKey: 'rose', layer: 'middle', level: 'medium' }] }]));
  await app.launchApp();
  await openLibrary(app);
  await app.click(T.libBlendMenu('봄'));
  await app.click(T.LIB_RENAME);
  await app.node(T.RENAME_FIELD).fill('   ');
  await expect(app.node(T.RENAME_CONFIRM), '빈 이름이면 저장 버튼 꺼짐').toBeDisabled();
  await app.node(T.RENAME_FIELD).fill('새봄');
  await app.click(T.RENAME_CONFIRM);
  await app.waitForTag(T.libBlend('새봄'));

  await app.click(T.libBlendMenu('여름'));
  await app.click(T.LIB_DELETE);
  await app.waitForTag(T.LIB_DELETE_CONFIRM);
  await app.click(T.LIB_DELETE_CANCEL);
  expect(await app.exists(T.libBlend('여름'))).toBe(true);
  expect(await items(app)).toHaveLength(2);

  await app.click(T.libBlendMenu('여름'));
  await app.click(T.LIB_DELETE);
  await app.click(T.LIB_DELETE_CONFIRM);
  await app.waitUntil(async () => !(await app.exists(T.libBlend('여름'))), 3_000, '목록에서 사라짐');
  await expect(app.node(T.LIB_COUNT)).toHaveText('조합 1 / 100');
  expect((await items(app)).map((b) => b.name)).toEqual(['새봄']);
});

test('지금 카탈로그에 없는 노트가 든 조합은 흐리게 + 안내, 파일은 그대로', async ({ app }) => {
  const raw = file([{ id: 'x', name: '옛 조합', notes: [...A3, { noteKey: 'no-such-note', layer: 'base', level: 'weak' }] }]);
  await app.seedStorage(KEY, raw);
  await app.launchApp();
  await openLibrary(app);
  await expect(app.node(T.libBlendMissing('옛 조합'))).toHaveText('지금 데이터에 없는 노트 1개');
  const opacity = await app.node(T.libBlend('옛 조합')).evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(opacity).toBeLessThan(1);
  await app.click(T.libBlend('옛 조합'));
  await app.waitForTag(T.SUMMARY_SCREEN);
  expect(await get(app)).toBe(raw);
});

for (const [name, raw] of [['깨진 값', '{broken'], ['모르는 버전', JSON.stringify({ v: 9, items: [] })]] as const) {
  test(`보관함이 ${name} → 멈추지 않고 빈 보관함 + 안내 한 번, 저장하면 원본 백업`, async ({ app }) => {
    await app.seedStorage(KEY, raw);
    await app.launchApp();
    await app.waitForTag(T.LIBRARY_NOTICE);
    await expect(app.node(T.LIBRARY_NOTICE)).toHaveText('저장된 보관함을 불러오지 못했어요. 원본은 기기에 따로 보관했어요.');
    await app.click(T.LIBRARY_NOTICE_CLOSE);
    await openLibrary(app);
    await app.waitForTag(T.EMPTY_STATE);
    await app.buildA3Blend();
    await app.goToSummary();
    await saveCurrent(app, '봄');
    expect(await get(app, BACKUP)).toBe(raw);
    expect((await items(app)).map((b) => b.name)).toEqual(['봄']);
    expect(await app.exists(T.LIBRARY_NOTICE), '한 번만').toBe(false);
  });
}

test('저장 실패(시크릿 창·저장공간 가득 흉내) → 안내 한 번, 앱은 계속', async ({ app }) => {
  await app.context.addInitScript((key) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === key) throw new DOMException('가득(테스트)', 'QuotaExceededError');
      return set.call(this, k, v);
    };
  }, KEY);
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await saveCurrent(app, '봄');
  await app.waitForTag(T.LIBRARY_NOTICE);
  await expect(app.node(T.LIBRARY_NOTICE)).toHaveText('지금은 기기에 저장할 수 없어요. 앱을 닫으면 저장한 조합이 사라져요.');
  await expect(app.node(T.SAVED_NOTICE)).toHaveText("'봄'은(는) 이번 실행에만 남아요. 기기에 저장하지 못했어요.");
  await app.click(T.LIBRARY_NOTICE_CLOSE);
  await openLibrary(app);
  await app.waitForTag(T.libBlend('봄')); // 이번 실행에는 보임
  await app.openTab(T.TAB_HOME);
  await app.click(T.RESUME_BLEND);
  await app.goToSummary();
  await app.showRecommendations();
  expect(await app.recommendations()).toHaveLength(10);
});

test('저장한 조합을 누르면 요약 → 추천. 다른 조합을 만들던 중이면 바꿀지 먼저 묻는다', async ({ app }) => {
  await app.seedStorage(KEY, file([{ id: 'x', name: '봄', notes: A3 }]));
  await app.launchApp();
  await app.startNewBlend('floral');
  await app.pickNote('middle', 'jasmine', 'medium');
  await openLibrary(app);
  await app.click(T.libBlend('봄'));
  await app.waitForTag(T.OPEN_REPLACE_CONFIRM);
  await app.click(T.OPEN_REPLACE_CANCEL);
  expect(await app.exists(T.SUMMARY_SCREEN)).toBe(false);
  await app.click(T.libBlend('봄'));
  await app.click(T.OPEN_REPLACE_CONFIRM);
  await app.waitForTag(T.SUMMARY_SCREEN);
  expect(await app.exists(T.selectedNote('top', 'lemon'))).toBe(true);
  expect(await app.exists(T.selectedNote('middle', 'jasmine'))).toBe(false);
  await app.showRecommendations();
  expect(await app.recommendations()).toHaveLength(10);
});

test('데모에는 로그인 화면·문구가 없다(보관함·요약·마이), 마이에는 데모 안내 한 줄', async ({ app }) => {
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await saveCurrent(app, '봄');
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.libBlend('봄')); // 화면이 그려진 뒤에 검사(헛돌지 않게)
  expect(await app.page.locator('body').innerText(), '보관함').not.toContain('로그인');
  await app.openTab(T.TAB_MY);
  await expect(app.node(T.MY_DEMO_NOTE)).toHaveText('데모 버전이라 계정 없이 이 기기에만 저장돼요.');
  expect(await app.page.locator('body').innerText(), '마이').not.toContain('로그인');
  expect(await app.exists(T.LOGIN_SCREEN)).toBe(false);
});

test('보관함과 만들던 조합은 서로 건드리지 않는다(초안이 깨져도 보관함 그대로)', async ({ app }) => {
  const lib = file([{ id: 'x', name: '봄', notes: A3 }]);
  await app.seedStorage(KEY, lib);
  await app.seedStorage(DRAFT, '{broken');
  await app.launchApp();
  await openLibrary(app);
  await app.waitForTag(T.libBlend('봄'));
  expect(await app.exists(T.LIBRARY_NOTICE)).toBe(false);
  expect(await get(app)).toBe(lib);
});
