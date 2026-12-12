/**
 * 취향(불호 노트·선호 계열)을 기기에 저장하는 형식 (5-4a, 2026-11-16 담당자 결정). 화면을 모른다.
 * 저장 값: {"v":1,"disliked":[노트 key…],"preferred":[계열 code…]}  — v는 5-5 서버 합치기 대비.
 * 읽을 때:
 * - 파일이 깨졌으면(JSON이 아님, 객체가 아님) 빈 취향으로 시작.
 * - 버전이 1이 아니면 빈 취향으로 시작하되, 사용자가 취향을 바꾸기 전에는 덮어쓰지 않는다. 덮어쓸 때는 원본을 먼저 백업(prefsKeeper.ts).
 * - 그 밖에는 고쳐서 살린다: 중복 제거, key 모양이 이상한 것 버림, 불호 앞 200개 · 선호 앞 3개.
 * - 카탈로그에 없는 노트·계열은 파일에 남기고, 화면·추천 계산에서만 forCatalog로 무시한다(2026-11-17 담당자 정정).
 * 저장은 사용자가 취향을 바꿀 때만 한다(읽기만으로는 쓰지 않음).
 */
export const PREFS_STORAGE_KEY = 'scent.prefs';
export const PREFS_VERSION = 1;
/** 서버 PreferencesController.MAX_DISLIKED와 같게 */
export const MAX_DISLIKED = 200;
/** 화면에서 고를 수 있는 선호 계열 수(서버는 10개까지 받음) */
export const MAX_PREFERRED = 3;
/** 서버 PreferencesController.KEY · MAX_KEY와 같은 글자 규칙 */
const KEY = /^[!-~]([ -~]*[!-~])?$/;
const MAX_KEY = 100;

export type Prefs = { disliked: string[]; preferred: string[] };
export const EMPTY_PREFS: Prefs = { disliked: [], preferred: [] };

export type ParseResult =
  | { status: 'none' | 'ok' | 'repaired'; prefs: Prefs }
  | { status: 'corrupt' | 'unknownVersion'; prefs: Prefs };

const validKey = (k: unknown): k is string => typeof k === 'string' && k.length <= MAX_KEY && KEY.test(k);

function cleanList(x: unknown, max: number): { list: string[]; changed: boolean } {
  if (!Array.isArray(x)) return { list: [], changed: x !== undefined };
  const seen = new Set<string>();
  for (const k of x) if (validKey(k)) seen.add(k);
  const list = [...seen].slice(0, max);
  return { list, changed: list.length !== x.length };
}

export function parsePrefs(raw: string | null): ParseResult {
  if (raw === null) return { status: 'none', prefs: EMPTY_PREFS };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { status: 'corrupt', prefs: EMPTY_PREFS };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { status: 'corrupt', prefs: EMPTY_PREFS };
  const o = data as Record<string, unknown>;
  if (o.v !== PREFS_VERSION) return { status: 'unknownVersion', prefs: EMPTY_PREFS };
  const d = cleanList(o.disliked, MAX_DISLIKED);
  const p = cleanList(o.preferred, MAX_PREFERRED);
  return { status: d.changed || p.changed ? 'repaired' : 'ok', prefs: { disliked: d.list, preferred: p.list } };
}

export function serializePrefs(p: Prefs): string {
  return JSON.stringify({ v: PREFS_VERSION, disliked: p.disliked, preferred: p.preferred });
}

/** 지금 카탈로그에 있는 것만 보이게(순서는 그대로). 파일에는 쓰지 않는다 */
export function forCatalog(p: Prefs, noteKeys: ReadonlySet<string>, familyCodes: ReadonlySet<string>): Prefs {
  const disliked = p.disliked.filter((k) => noteKeys.has(k));
  const preferred = p.preferred.filter((c) => familyCodes.has(c));
  return disliked.length === p.disliked.length && preferred.length === p.preferred.length ? p : { disliked, preferred };
}

// ---------- 바꾸기 (화면이 쓰는 순수 함수) ----------

export function addDisliked(p: Prefs, key: string): Prefs {
  if (p.disliked.includes(key) || p.disliked.length >= MAX_DISLIKED || !validKey(key)) return p;
  return { ...p, disliked: [...p.disliked, key] };
}

export function removeDisliked(p: Prefs, key: string): Prefs {
  return p.disliked.includes(key) ? { ...p, disliked: p.disliked.filter((k) => k !== key) } : p;
}

/** 선호 계열 켜기/끄기. 이미 3개면 새로 켜지지 않는다(그대로 돌려줌) */
export function togglePreferred(p: Prefs, code: string): Prefs {
  if (p.preferred.includes(code)) return { ...p, preferred: p.preferred.filter((c) => c !== code) };
  if (p.preferred.length >= MAX_PREFERRED || !validKey(code)) return p;
  return { ...p, preferred: [...p.preferred, code] };
}

// ---------- 저장소 ----------

export type PrefsStorage = { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> };

/** 읽기만 한다(쓰지 않음). 읽지 못하면 빈 취향 */
export async function loadPrefs(storage: PrefsStorage): Promise<Prefs> {
  let raw: string | null = null;
  try {
    raw = await storage.getItem(PREFS_STORAGE_KEY);
  } catch (e) {
    console.warn(`[prefs] 취향을 읽지 못해 빈 취향으로 시작합니다: ${(e as Error).message}`);
    return EMPTY_PREFS;
  }
  const r = parsePrefs(raw);
  if (r.status === 'corrupt') console.warn('[prefs] 저장된 취향 파일이 깨져 빈 취향으로 시작합니다');
  if (r.status === 'unknownVersion') console.warn('[prefs] 모르는 버전의 취향 파일 — 빈 취향으로 시작하고, 바꾸기 전에는 덮어쓰지 않습니다');
  return r.prefs;
}

export async function savePrefs(storage: PrefsStorage, p: Prefs): Promise<void> {
  try {
    await storage.setItem(PREFS_STORAGE_KEY, serializePrefs(p));
  } catch (e) {
    console.warn(`[prefs] 취향을 저장하지 못했습니다(이번 실행에는 적용됨): ${(e as Error).message}`);
  }
}
