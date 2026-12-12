import { T, expect, test } from '../acceptance/harness/acceptanceTest';

/**
 * 5-6b 담당자 폰 확인(2026-11-20) ❌ 2·3·4번 회귀 테스트 — 승인 목록 아님.
 * 폰 순서 그대로: 보관함 탭에서 [새 조합 만들기]로 시작(웹 승인 테스트는 홈에서 시작해 이 길을 안 지났음).
 */
type App = Parameters<Parameters<typeof test>[2]>[0]['app'];

async function buildFromLibrary(app: App) {
  await app.launchApp();
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.LIBRARY_SCREEN);
  await app.click(T.LIB_NEW_BLEND);
  for (const code of ['citrus', 'woody']) await app.click(T.family(code));
  await app.click(T.NEXT);
  await app.waitForTag(T.NOTE_LIST);
  await app.pickNote('top', 'lemon', 'strong');
  await app.pickNote('middle', 'rose', 'medium');
  await app.pickNote('base', 'sandalwood', 'weak');
  await app.goToSummary();
}

async function saveCurrent(app: App, name: string) {
  await app.click(T.SAVE_BLEND);
  await app.waitForTag(T.BLEND_NAME_FIELD);
  await app.node(T.BLEND_NAME_FIELD).fill(name);
  await app.click(T.CONFIRM_SAVE);
  await app.waitForTag(T.SAVED_NOTICE);
}

test('폰 3번: 보관함에서 시작해 저장한 뒤 같은 요약에서 다시 [조합 저장] → "이미 저장돼 있어요"', async ({ app }) => {
  await buildFromLibrary(app);
  await saveCurrent(app, '봄 산책');
  await app.click(T.SAVE_BLEND);
  await app.waitForTag(T.SAVE_DUPLICATE);
  await expect(app.node(T.SAVE_DUPLICATE)).toContainText("이미 '봄 산책'(으)로 저장돼 있어요");
  expect(await app.exists(T.BLEND_NAME_FIELD)).toBe(false);
});

test('폰 4번: 보관함에서 시작한 조합의 요약 [노트 수정] → 노트 선택 화면, 고른 노트 그대로(A10)', async ({ app }) => {
  await buildFromLibrary(app);
  await app.click(T.EDIT_NOTES);
  await app.waitForTag(T.NOTE_LIST);
  await app.waitForTag(T.selectedNote('top', 'lemon'));
});

async function reopenFromLibrary(app: App, name: string) {
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.libBlend(name));
  await app.click(T.libBlend(name));
  await app.waitForTag(T.SUMMARY_SCREEN);
}

test('폰 3번(보관함에서 다시 연 요약): [조합 저장] → "이미 저장돼 있어요"', async ({ app }) => {
  await buildFromLibrary(app);
  await saveCurrent(app, '봄산책');
  await reopenFromLibrary(app, '봄산책');
  await app.click(T.SAVE_BLEND);
  await app.waitForTag(T.SAVE_DUPLICATE);
  expect(await app.exists(T.BLEND_NAME_FIELD)).toBe(false);
});

test('폰 4번(보관함에서 다시 연 요약): [노트 수정] → 노트 선택 화면, 고른 노트 그대로(A10, requirements.md S05→S03)', async ({ app }) => {
  await buildFromLibrary(app);
  await saveCurrent(app, '봄산책');
  await reopenFromLibrary(app, '봄산책');
  await app.click(T.EDIT_NOTES);
  await app.waitForTag(T.NOTE_LIST);
  await app.waitForTag(T.selectedNote('top', 'lemon'));
});

// ---------- 담당자 결정(2026-11-20): 이름 바꾸기는 지금 이름이 채워진 채로, 보관함은 최근 수정(updatedAt)한 조합이 위로 ----------
const KEY = 'perfumer-lab.v1.blends';
const note = (noteKey: string, layer: string) => ({ noteKey, layer, level: 'medium' });
const blend = (id: string, name: string, updatedAt: string, notes: object[]) => ({
  id, name, families: ['citrus'], notes, createdAt: '2026-11-01T00:00:00.000Z', updatedAt,
});
const THREE = JSON.stringify({
  v: 1,
  items: [
    blend('a', '가을', '2026-11-02T00:00:00.000Z', [note('lemon', 'top')]),
    blend('b', '겨울', '2026-11-05T00:00:00.000Z', [note('rose', 'middle')]),
    blend('c', '여름', '2026-11-03T00:00:00.000Z', [note('sandalwood', 'base')]),
  ],
});
const shownOrder = (app: App) => app.textsWithTagPrefix('library:blendName:');

test('이름 바꾸기 창은 지금 이름이 채워진 채로 열린다', async ({ app }) => {
  await app.seedStorage(KEY, THREE);
  await app.launchApp();
  await app.openTab(T.TAB_LIBRARY);
  await app.click(T.libBlendMenu('겨울'));
  await app.click(T.LIB_RENAME);
  await expect(app.node(T.RENAME_FIELD)).toHaveValue('겨울');
  await expect(app.node(T.RENAME_CONFIRM)).toBeEnabled();
});

test('보관함 목록은 최근 수정(updatedAt)한 조합이 위 — 저장·이름 바꾸기·강도 바꾸기가 "수정"', async ({ app }) => {
  await app.seedStorage(KEY, THREE);
  await app.launchApp();
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.libBlend('가을'));
  expect(await shownOrder(app)).toEqual(['겨울', '여름', '가을']);
  // 이름을 바꾸면 맨 위로
  await app.click(T.libBlendMenu('가을'));
  await app.click(T.LIB_RENAME);
  await app.node(T.RENAME_FIELD).fill('늦가을');
  await app.click(T.RENAME_CONFIRM);
  await app.waitForTag(T.libBlend('늦가을'));
  expect(await shownOrder(app)).toEqual(['늦가을', '겨울', '여름']);
  // 새로 저장한 조합도 맨 위로
  await app.buildA3Blend();
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await app.node(T.BLEND_NAME_FIELD).fill('봄');
  await app.click(T.CONFIRM_SAVE);
  await app.waitForTag(T.SAVED_NOTICE);
  await app.openTab(T.TAB_LIBRARY);
  await app.waitForTag(T.libBlend('봄'));
  expect(await shownOrder(app)).toEqual(['봄', '늦가을', '겨울', '여름']);
});

// ---------- 폰 2번: 키보드가 올라와 화면이 좁아져도 창이 위로 잘리지 않고, 이름 칸·안내·[저장]에 닿을 수 있다 ----------
// 키보드 자체는 웹 테스트로 못 띄운다(브라우저에 화면 키보드 없음). 키보드가 차지하고 남은 높이(작은 폰 + 키보드 ≈ 220px)를
// 창 높이로 흉내 내 "창이 화면보다 클 때"를 본다. 키보드를 피해 올라가는 것 자체는 담당자 폰 확인으로.
const inView = (app: App, id: string) =>
  app.node(id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight;
  });

test('좁은 높이(360×220) + 40자 넘는 안내: 저장 창 제목이 위로 잘리지 않고, 스크롤로 이름 칸·안내·[저장]·[취소]에 닿는다', async ({ app }) => {
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await app.page.setViewportSize({ width: 360, height: 220 });
  await app.click(T.SAVE_BLEND);
  await app.node(T.BLEND_NAME_FIELD).fill('가'.repeat(41));
  await app.waitForTag(T.SAVE_ERROR);
  const title = app.page.getByRole('heading', { name: '조합 저장' }).last();
  expect(await title.evaluate((el) => el.getBoundingClientRect().top >= 0), '제목이 화면 위로 잘림').toBe(true);
  for (const id of [T.BLEND_NAME_FIELD, T.SAVE_ERROR, T.CONFIRM_SAVE, T.SAVE_CANCEL]) {
    await app.node(id).scrollIntoViewIfNeeded();
    expect(await inView(app, id), `${id}에 닿지 못함`).toBe(true);
  }
});

test('좁은 높이(360×220): 이름 바꾸기 창도 제목이 잘리지 않고 이름 칸·[저장]·[취소]에 닿는다', async ({ app }) => {
  await app.seedStorage(KEY, THREE);
  await app.launchApp();
  await app.openTab(T.TAB_LIBRARY);
  await app.click(T.libBlendMenu('겨울'));
  await app.click(T.LIB_RENAME);
  await app.page.setViewportSize({ width: 360, height: 220 });
  await app.node(T.RENAME_FIELD).fill('가'.repeat(41));
  const title = app.page.getByRole('heading', { name: '이름 바꾸기' }).last();
  expect(await title.evaluate((el) => el.getBoundingClientRect().top >= 0), '제목이 화면 위로 잘림').toBe(true);
  for (const id of [T.RENAME_FIELD, T.SAVE_ERROR, T.RENAME_CONFIRM, T.RENAME_CANCEL]) {
    await app.node(id).scrollIntoViewIfNeeded();
    expect(await inView(app, id), `${id}에 닿지 못함`).toBe(true);
  }
});

// ---------- 5-6b 마무리(2026-11-20 담당자 OK): 임시 진단 [save-check] 제거 · 강도만 다를 때 안내를 두 줄로 ----------
test('임시 진단 "save-check"가 앱 코드(app/·src/)와 공개용 번들 어디에도 없다', async () => {
  const { readFileSync, readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = join(__dirname, '..', '..');
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|js|mjs)$/.test(f) ? [p] : [];
    });
  const src = [...walk(join(root, 'app')), ...walk(join(root, 'src'))];
  expect(src.length).toBeGreaterThan(20);
  expect(src.filter((f) => readFileSync(f, 'utf8').includes('save-check'))).toEqual([]);
  const dir = join(root, 'dist-test', '_expo', 'static', 'js', 'web');
  // 한글은 번들에 \uXXXX로 들어 있어 되돌려 찾는다(library-100-dev.spec.ts readBundle과 같음)
  const bundle = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  expect(bundle.includes(T.SAVE_DUPLICATE) && bundle.includes('강도만 달라요.'), '번들 검사가 동작하는지(있어야 할 id·한글)').toBe(true);
  // 번들에는 아이콘 글꼴 이름 "content-save-check"가 원래 있어서, 로그 머리 "[save-check]" 그대로 찾는다
  expect(bundle.includes('[save-check]')).toBe(false);
  expect(bundle.includes('같은 조합 없음')).toBe(false);
});

test('같은 조합인데 강도만 다르면: 첫 줄 "이미 \'○○\'(으)로 저장돼 있어요." + 둘째 줄 "강도만 달라요."(따로 줄)', async ({ app }) => {
  await app.launchApp();
  await app.buildA3Blend();
  await app.goToSummary();
  await saveCurrent(app, '봄 산책');
  await app.click(T.EDIT_NOTES);
  await app.pickNote('top', 'lemon', 'weak'); // 강도만 바꿈
  await app.goToSummary();
  await app.click(T.SAVE_BLEND);
  await app.waitForTag(T.SAVE_DUPLICATE_LEVELS);
  await expect(app.node(T.SAVE_DUPLICATE_LINE)).toHaveText("이미 '봄 산책'(으)로 저장돼 있어요.");
  await expect(app.node(T.SAVE_DUPLICATE_LEVELS)).toHaveText('강도만 달라요.');
  // 준비 코드(2026-12-12, 가끔 실패 고침): 창이 아래에서 올라오는 중에 두 줄을 따로 재면 위치가 어긋났다 →
  // 창이 멈출 때까지(두 번 잰 값이 같을 때까지) 기다린 뒤 두 줄을 잰다(멈춘 뒤라 어긋나지 않음). 검사 내용은 그대로
  const box = (id: string) => app.node(id).evaluate((el) => ({ y: el.getBoundingClientRect().y, height: el.getBoundingClientRect().height }));
  const measure = () => Promise.all([box(T.SAVE_DUPLICATE_LINE), box(T.SAVE_DUPLICATE_LEVELS)]);
  let prev = JSON.stringify(await measure());
  await app.waitUntil(async () => {
    await app.page.waitForTimeout(100);
    const now = JSON.stringify(await measure());
    const still = now === prev;
    prev = now;
    return still;
  }, 5_000, '저장 창이 멈춤');
  const [a, b] = await measure();
  expect(b.y, '둘째 줄이 첫 줄 아래').toBeGreaterThanOrEqual(a.y + a.height - 1);
});
