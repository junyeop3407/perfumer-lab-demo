// 빌드 전에 앱에 넣을 카탈로그를 고른다 (plan_stage5.md 1-4). `expo export`·`expo prebuild` 앞에 돈다.
//
// 자리 (app/assets/catalog/, 모두 커밋 안 함 — .gitignore):
//   catalog.real.json.gz        실제(backend `./gradlew dbCatalogFetch -Papply=true`가 받음)
//   catalog.real.release.json   받을 때 남긴 catalog_releases 기록(버전·sha256·크기)
//   catalog.sample.json.gz      샘플(pipeline/sample_catalog.py가 만듦)
//   catalog.json.gz             이번 빌드에 넣을 것(폰 앱) ← 고른 쪽을 복사. 웹은 app/public/catalog.json.gz에도 복사
// 실제·샘플 파일은 따로 두므로 CATALOG_SOURCE를 바꿔도 다시 받거나 다시 만들 필요가 없다(담당자 결정 2026-11-11).
//
//   CATALOG_SOURCE=real   node scripts/prepare-catalog.mjs
//       실제 파일이 있고 · 기록과 해시·크기·버전이 같고 · 샘플이 아니어야 통과 → 복사.
//   CATALOG_SOURCE=sample node scripts/prepare-catalog.mjs [--public]
//       샘플을 만들고(같은 seed라 매번 같은 바이트) 실제 이름 검사(pipeline/real_names.py) → 복사.
//       --public(공개 데모 빌드, Plan B Pages): sample만 허용, 실제 이름 검사를 건너뛰면(키·목록 없음) 실패.
//       --demo(키 없이 되는 데모 전용 공개 빌드, 2026-12-12): sample만·데모 모드만. 실제 이름 검사 대신
//       빌드가 끝난 뒤 --verify-demo dist --names <이름 목록 JSON>이 세 가지를 막는다(아래 verifyDemoDist).
//
// 키·이름은 출력하지 않는다.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PIPELINE = resolve(APP, '..', 'pipeline');
export const CATALOG_DIR = join(APP, 'assets', 'catalog');
export const PUBLIC_DIR = join(APP, 'public');
const FETCH_HINT = '실제 카탈로그 받기: cd backend && ./gradlew dbCatalogFetch (미리 보기) → ./gradlew dbCatalogFetch -Papply=true';

/** 자리 이름들 */
export function catalogPaths(dir = CATALOG_DIR, publicDir = PUBLIC_DIR) {
  return {
    real: join(dir, 'catalog.real.json.gz'),
    realNote: join(dir, 'catalog.real.release.json'),
    sample: join(dir, 'catalog.sample.json.gz'),
    active: join(dir, 'catalog.json.gz'),
    web: join(publicDir, 'catalog.json.gz'),
  };
}

/** 받기 기록 이름: catalog.real.json.gz → catalog.real.release.json (backend CatalogFetch.releaseNote와 같은 규칙) */
export function releaseNotePath(file) {
  return join(dirname(file), basename(file).replace(/\.json\.gz$/, '') + '.release.json');
}

function readCatalog(bytes) {
  return JSON.parse((bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString('utf8'));
}

function findPython(env) {
  const tries = [env.SCENT_PY, 'py', 'python3', 'python'].filter(Boolean);
  for (const cmd of tries) {
    const r = spawnSync(cmd, ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 12))'], { env, encoding: 'utf8' });
    if (r.status === 0) return cmd;
  }
  throw new Error('Python 3.12 이상을 찾지 못했습니다(샘플 카탈로그 생성에 필요). Windows: py / Mac: python3.12');
}

function py(python, args, env) {
  return spawnSync(python, ['-I', '-X', 'utf8', ...args], { env, encoding: 'utf8' });
}

function checkReal(file) {
  if (!existsSync(file)) throw new Error(`실제 카탈로그 파일이 없습니다. ${FETCH_HINT}`);
  const note = releaseNotePath(file);
  if (!existsSync(note)) throw new Error(`받을 때 남긴 기록(${basename(note)})이 없습니다. ${FETCH_HINT}`);
  let want;
  try {
    want = JSON.parse(readFileSync(note, 'utf8'));
  } catch {
    want = null;
  }
  if (!want || typeof want.version !== 'string' || !/^[0-9a-f]{64}$/.test(String(want.sha256)) || !Number.isInteger(want.size)) {
    throw new Error(`${basename(note)} 모양이 틀립니다. 다시 받아 주세요. ${FETCH_HINT}`);
  }
  const body = readFileSync(file);
  const sha = createHash('sha256').update(body).digest('hex');
  if (sha !== want.sha256 || body.length !== want.size) {
    throw new Error(`카탈로그 파일 해시가 catalog_releases 기록과 다릅니다. 다시 받아 주세요. ${FETCH_HINT}`);
  }
  let cat;
  try {
    cat = readCatalog(body);
  } catch (e) {
    throw new Error(`카탈로그를 읽지 못했습니다(${e.code ?? e.name}). 다시 받아 주세요. ${FETCH_HINT}`);
  }
  if (cat.version !== want.version) throw new Error(`파일 안 버전이 기록(${want.version})과 다릅니다. ${FETCH_HINT}`);
  // 앱의 새 버전 비교(catalogUpdate.ts)와 같은 모양이어야 한다. 모양이 다르면 매번 "더 새 버전"으로 보여 받기를 낭비한다(리뷰 5-1 QA 낮음-6)
  if (!/^[0-9]{4}\.(0[1-9]|1[0-2])\.(0[1-9]|[12][0-9]|3[01])(\.[1-9][0-9]{0,2})?$/.test(String(cat.version))) {
    throw new Error('실제 카탈로그 버전 모양이 틀립니다(YYYY.MM.DD 또는 YYYY.MM.DD.n)');
  }
  if (!Number.isInteger(cat.engineVersion) || cat.engineVersion < 1) throw new Error('카탈로그에 engineVersion이 없습니다');
  if (String(cat.source?.name ?? '').toLowerCase() === 'sample') throw new Error('샘플 카탈로그입니다. 실제 빌드에는 쓸 수 없습니다');
  return cat.version;
}

function makeSample(file, publicBuild, env, python) {
  const pyCmd = python ?? findPython(env);
  const gen = py(pyCmd, [join(PIPELINE, 'sample_catalog.py'), '--out', file], env);
  if (gen.status !== 0) throw new Error(`샘플 카탈로그를 만들지 못했습니다\n${gen.stderr}`);
  const args = [join(PIPELINE, 'real_names.py'), 'check', file];
  if (publicBuild) args.push('--require');
  const chk = py(pyCmd, args, env);
  if (chk.status === 1) throw new Error(`실제 이름 검사 실패: 샘플에 실제 브랜드·향수 이름이 있습니다\n${chk.stdout}`);
  if (chk.status === 3) {
    throw new Error('실제 이름 검사를 건너뛸 수 없습니다(공개 빌드). SCENT_KEY_SECRET과 비공개 카탈로그가 있는 컴퓨터에서 빌드해 주세요');
  }
  // 2 = 검사를 돌리지 못함(키·목록 불일치, 파일 깨짐). 원인은 표준 출력에 있다(리뷰 5-1 QA 중간-1)
  if (chk.status !== 0) throw new Error(`실제 이름 검사를 돌리지 못했습니다(종료 코드 ${chk.status})\n${chk.stdout}${chk.stderr}`);
  const cat = readCatalog(readFileSync(file));
  if (String(cat.source?.name ?? '').toLowerCase() !== 'sample') throw new Error('샘플 생성 결과의 source가 sample이 아닙니다');
  return { version: cat.version, nameCheck: chk.stdout.includes('건너뜀') ? 'skipped' : 'pass', message: chk.stdout.trim() };
}

/** 임시 파일에 쓴 뒤 바꿔치기(도중에 멈춰도 반쪽 파일이 남지 않게) */
function place(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  const tmp = `${to}.tmp`;
  copyFileSync(from, tmp);
  renameSync(tmp, to);
}

/**
 * source: 'real' | 'sample'. 고른 쪽을 이번 빌드 자리(폰·웹)에 복사한다. 맞지 않으면 Error를 던진다
 * @param {{ source?: string, dir?: string, publicDir?: string, publicBuild?: boolean, demoBuild?: boolean, env?: NodeJS.ProcessEnv, python?: string }} [opts]
 * @returns {{ source: string, version: string, nameCheck?: 'pass' | 'skipped', message?: string }}
 */
export function prepareCatalog({ source, dir = CATALOG_DIR, publicDir = PUBLIC_DIR, publicBuild = false, demoBuild = false, env = process.env, python } = {}) {
  if (source !== 'real' && source !== 'sample') {
    throw new Error('CATALOG_SOURCE를 real 또는 sample로 정해 주세요 (예: CATALOG_SOURCE=sample npm run export:web)');
  }
  if (demoBuild && source !== 'sample') throw new Error('데모 빌드는 CATALOG_SOURCE=sample만 허용합니다');
  if (demoBuild && env.EXPO_PUBLIC_DEMO_MODE === '0') throw new Error('데모 빌드는 데모 모드로만 만듭니다(EXPO_PUBLIC_DEMO_MODE=0을 지우세요)');
  if (publicBuild && source !== 'sample') throw new Error('공개 데모 빌드는 CATALOG_SOURCE=sample만 허용합니다');
  // 5-6d(2026-12-12): 공개 빌드는 데모 모드(로그인 없음·서버 안 부름)로만. EXPO_PUBLIC_DEMO_MODE=0이면 만들기 전에 막는다
  if (publicBuild && env.EXPO_PUBLIC_DEMO_MODE === '0') throw new Error('공개 데모 빌드는 데모 모드로만 만듭니다(EXPO_PUBLIC_DEMO_MODE=0을 지우세요)');
  const p = catalogPaths(dir, publicDir);
  let result;
  let from;
  if (source === 'real') {
    result = { source, version: checkReal(p.real) };
    from = p.real;
  } else {
    result = { source, ...makeSample(p.sample, publicBuild, env, python) };
    from = p.sample;
  }
  // 공개 빌드: 복사하기 **전에** 넣을 파일이 샘플인지 확인한다(2026-11-13 담당자 지시 — 예전에는 복사한 뒤에 확인해서,
  // 첫 막기가 빠지면 실제 카탈로그가 public/에 먼저 들어갔다). 복사한 뒤 확인(아래)도 그대로 둔다.
  if (publicBuild) assertPublicSource(p, readFileSync(from));
  place(from, p.active);
  place(from, p.web);
  if (publicBuild) {
    const want = readFileSync(p.sample);
    for (const f of [p.active, p.web]) {
      if (!readFileSync(f).equals(want)) throw new Error('공개 빌드 자리에 샘플이 아닌 파일이 있습니다');
    }
  }
  return result;
}

/**
 * 공개 빌드에 넣으려는 파일(bytes)이 샘플 자리의 파일과 같은지 — 복사하기 전에 부른다.
 * @param {ReturnType<typeof catalogPaths>} p
 * @param {Uint8Array} bytes
 */
export function assertPublicSource(p, bytes) {
  if (!existsSync(p.sample) || !readFileSync(p.sample).equals(Buffer.from(bytes))) {
    throw new Error('공개 빌드에는 샘플 카탈로그만 넣을 수 있습니다(복사하지 않았습니다)');
  }
}

/**
 * 공개 빌드가 끝난 뒤 결과물(dist)의 카탈로그가 샘플과 같은지 대조한다.
 * `npx expo export`를 준비 없이 바로 돌려 남아 있던 실제 파일이 들어가는 경로를 막는다(리뷰 5-1 QA 중간-5).
 * @param {string} distDir
 * @param {string} [dir]
 */
export function verifyPublicDist(distDir, dir = CATALOG_DIR) {
  const out = join(distDir, 'catalog.json.gz');
  if (!existsSync(out)) throw new Error('공개 빌드 결과물에 catalog.json.gz가 없습니다');
  const sample = catalogPaths(dir).sample;
  if (!existsSync(sample) || !readFileSync(out).equals(readFileSync(sample))) {
    throw new Error('공개 빌드 결과물의 카탈로그가 샘플이 아닙니다. 배포하지 마세요(npm run export:web:public으로 다시 빌드)');
  }
  // 5-6d(2026-12-12): 공개 번들에 개발 모드 도구·임시 진단 로그·테스트용 가짜 서버 주소가 없어야 한다.
  // 같은 검사를 dist-test에도 하는 회귀 테스트: tests/regression/library-100-dev.spec.ts · phone-fixes-5-6b.spec.ts
  const jsDir = join(distDir, '_expo', 'static', 'js', 'web');
  if (!existsSync(jsDir)) throw new Error('공개 빌드 결과물에 번들(_expo/static/js/web)이 없습니다');
  const bundle = readdirSync(jsDir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(jsDir, f), 'utf8'))
    .join('\n')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); // 압축 도구가 한글을 \uXXXX로 씀
  const found = PUBLIC_BUNDLE_FORBIDDEN.filter((n) => bundle.includes(n));
  if (found.length > 0) throw new Error(`공개 번들에 들어가면 안 되는 글자가 있습니다: ${found.join(', ')}`);
}

/** 결과물의 JS 번들을 한 글자열로(압축 도구가 한글을 \uXXXX로 쓰므로 풀어서). 번들 폴더가 없으면 null */
function readBundle(distDir) {
  const jsDir = join(distDir, '_expo', 'static', 'js', 'web');
  if (!existsSync(jsDir)) return null;
  return readdirSync(jsDir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(jsDir, f), 'utf8'))
    .join('\n')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** 앱 코드 원본에서 검사할 파일 */
const SOURCE_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.html', '.svg', '.txt'];

/** 결과물에서 글자로 읽어 검사할 파일 */
const DEMO_TEXT_EXT = ['.js', '.mjs', '.html', '.json', '.css', '.txt', '.svg', '.xml', '.webmanifest', '.map'];

/** dir 아래 파일 전부. keepDir(이름)이 false인 폴더는 들어가지 않는다. 링크는 가리키는 쪽으로 판단 */
function walk(dir, keepDir = () => true) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    const isDir = e.isDirectory() || (e.isSymbolicLink() && existsSync(p) && statSync(p).isDirectory());
    if (isDir) return keepDir(e.name) ? walk(p, keepDir) : [];
    return [p];
  });
}

/** 앱 폴더 검사에서 빼는 것: 라이브러리·빌드 결과물·테스트·도구 기록(번들에 들어가는 앱 코드가 아님) */
const APP_SKIP_DIRS = /^(node_modules|dist.*|test-results|tests|\.expo|\.git|android|ios|playwright-report|coverage)$/;
const APP_SKIP_FILES = ['package-lock.json'];

/** 압축 도구가 쓰는 \uXXXX·\xNN을 글자로 */
function decodeEscapes(t) {
  return t
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** scan_public.py norm()과 같은 규칙: 악센트 빼고 소문자, 글자·숫자 아닌 것은 빈칸 하나, 앞뒤 빈칸 */
function normText(t) {
  const s = t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  return ` ${s.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')} `;
}

/**
 * 이름 목록에 걸린 개수만 센다(이름은 돌려주지 않는다). 한글 두 글자 이하는 앞뒤가 한글이 아닐 때만.
 * notBefore: { 이름: 글자 } — 이름 바로 뒤에 그 글자가 오면 다른 낱말(노트 이름 등)이라 세지 않는다. 목록 파일이 정한다
 */
function countNames(text, latin, hangul, notBefore = {}) {
  const n = normText(text);
  let hits = latin.filter((x) => x && n.includes(` ${normText(x).trim()} `)).length;
  for (const h of hangul) {
    if (!h) continue;
    const e = h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nb = typeof notBefore[h] === 'string' && notBefore[h] ? `(?!${notBefore[h].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})` : '';
    const re = h.length > 2 ? new RegExp(e + nb) : new RegExp(`(?<![가-힣])${e}(?![가-힣])`);
    if (re.test(text)) hits += 1;
  }
  return hits;
}

/** 데모 빌드 번들에 있으면 안 되는 서버 주소(데모 모드는 서버를 부르지 않는다) */
export const DEMO_BUNDLE_FORBIDDEN = ['onrender.com', 'supabase.co', 'supabase.in'];

/**
 * 키 없이 되는 데모 전용 공개 빌드 검문(2026-12-12 담당자 지시 7번). 셋 다 지켜야 통과, 하나라도 어기면 모두 모아 Error.
 * ① dist/catalog.json.gz = 샘플 생성기(pipeline/sample_catalog.py)를 지금 다시 돌린 결과와 sha256이 같음
 * ② 이름 목록(브랜드 표·별칭·유명 향수, namesFile JSON {latin, hangul})으로 카탈로그·번들·html 검사 0건. 목록이 없거나 비면 실패
 * ③ 번들에 Render·Supabase 주소, 개발용 도구, 진단 로그, 테스트 서버 주소 0
 * 이름·키는 출력하지 않는다(개수만).
 * @param {string} distDir
 * 앱 코드는 번들 예외(bundleIgnore) 없이 본다 — 예외는 번들 안 라이브러리 코드용(2026-12-12 3-1).
 * 기본은 앱 폴더(appDir) 전체에서 라이브러리·결과물·테스트를 뺀 것(theme/·설정 파일·새 폴더도). sourceDirs를 주면 그 폴더 전체
 * @param {{ namesFile?: string, env?: NodeJS.ProcessEnv, python?: string, sourceDirs?: string[], appDir?: string }} [opts]
 */
export function verifyDemoDist(distDir, { namesFile, env = process.env, python, sourceDirs, appDir = APP } = {}) {
  const problems = [];
  // ①
  const out = join(distDir, 'catalog.json.gz');
  let catalogSha = '';
  let catalogText = '';
  if (!existsSync(out)) {
    problems.push('① 결과물에 catalog.json.gz가 없습니다');
  } else {
    const bytes = readFileSync(out);
    catalogSha = createHash('sha256').update(bytes).digest('hex');
    try {
      catalogText = JSON.stringify(readCatalog(bytes));
    } catch {
      catalogText = bytes.toString('latin1');
    }
    const tmp = mkdtempSync(join(tmpdir(), 'demo-sample-'));
    try {
      const f = join(tmp, 'sample.json.gz');
      const gen = py(python ?? findPython(env), [join(PIPELINE, 'sample_catalog.py'), '--out', f], env);
      if (gen.status !== 0) problems.push('① 샘플 생성기를 돌리지 못했습니다');
      else if (createHash('sha256').update(readFileSync(f)).digest('hex') !== catalogSha) {
        problems.push('① 결과물 카탈로그가 샘플 생성기 결과와 다릅니다(해시 불일치)');
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  // ②·③은 dist 전체를 본다(리뷰 2026-12-12 QA 중간-2: 번들·html만 보면 다른 파일로 새어 나감)
  const bundle = readBundle(distDir);
  const files = walk(distDir);
  const texts = files
    .filter((f) => DEMO_TEXT_EXT.some((e) => f.endsWith(e)))
    .map((f) => [relative(distDir, f), decodeEscapes(readFileSync(f, 'utf8'))]);
  // ②
  let names = 0;
  if (!namesFile || !existsSync(namesFile)) {
    problems.push('② 이름 목록 파일이 없습니다(--names 또는 DEMO_NAMES_FILE). 검사를 건너뛸 수 없습니다');
  } else {
    const list = JSON.parse(readFileSync(namesFile, 'utf8'));
    const latin = Array.isArray(list.latin) ? list.latin : [];
    const hangul = Array.isArray(list.hangul) ? list.hangul : [];
    const notBefore = list.hangulNotBefore && typeof list.hangulNotBefore === 'object' ? list.hangulNotBefore : {};
    // 번들 안 라이브러리 코드(아이콘 이름표·압축된 코드 조각)와 우연히 겹치는 이름 — 번들에서만 빼고 카탈로그·html·다른 파일은 그대로 본다
    const ignore = new Set((Array.isArray(list.bundleIgnore) ? list.bundleIgnore : []).map((x) => normText(String(x)).trim()));
    const latinForBundle = latin.filter((x) => !ignore.has(normText(String(x)).trim()));
    names = latin.length + hangul.length;
    if (names === 0) problems.push('② 이름 목록이 비어 있습니다');
    else {
      const c0 = countNames(catalogText, latin, hangul, notBefore);
      if (c0 > 0) problems.push(`② 카탈로그에 이름 목록과 맞는 이름 ${c0}개(이름은 출력하지 않음)`);
      let inBundle = 0;
      for (const [rel, text] of texts) {
        const isBundle = rel.startsWith(join('_expo', 'static', 'js'));
        const c = countNames(text, isBundle ? latinForBundle : latin, hangul, notBefore);
        if (c === 0) continue;
        if (isBundle) inBundle += c;
        else problems.push(`② ${rel}에 이름 목록과 맞는 이름 ${c}개(이름은 출력하지 않음)`);
      }
      if (inBundle > 0) problems.push(`② 번들에 이름 목록과 맞는 이름 ${inBundle}개(이름은 출력하지 않음)`);
      let inSource = 0;
      const dirs = sourceDirs ?? [appDir];
      for (const d of dirs) {
        if (!existsSync(d)) {
          problems.push(`② 앱 코드 폴더가 없습니다: ${d}(검사를 건너뛸 수 없습니다)`);
          continue;
        }
        const files = sourceDirs ? walk(d) : walk(d, (name) => !APP_SKIP_DIRS.test(name));
        for (const f of files.filter((x) => SOURCE_EXT.some((e) => x.endsWith(e)) && !APP_SKIP_FILES.includes(basename(x)))) {
          inSource += countNames(decodeEscapes(readFileSync(f, 'utf8')), latin, hangul, notBefore);
        }
      }
      if (inSource > 0) problems.push(`② 앱 코드에 이름 목록과 맞는 이름 ${inSource}개(이름은 출력하지 않음, 번들 예외 없이 검사)`);
    }
  }
  // ③
  if (bundle === null) problems.push('③ 결과물에 번들(_expo/static/js/web)이 없습니다');
  const forbidden = [...DEMO_BUNDLE_FORBIDDEN, ...PUBLIC_BUNDLE_FORBIDDEN];
  for (const [rel, text] of texts) {
    const found = forbidden.filter((x) => text.includes(x));
    if (found.length > 0) problems.push(`③ ${rel}에 들어가면 안 되는 글자: ${found.join(', ')}`);
  }
  for (const f of files) {
    const rel = relative(distDir, f);
    const name = basename(f);
    const badGz = name.endsWith('.gz') && rel !== 'catalog.json.gz';
    if (badGz || /\.map$|^\.env|\.(key|pem|p12|jks|log)$/.test(name)) problems.push(`③ 결과물에 있으면 안 되는 파일: ${rel}`);
  }
  if (problems.length > 0) throw new Error(`데모 빌드 검문 실패 — 배포하지 마세요\n${problems.join('\n')}`);
  return { catalogSha, names };
}

/** GitHub Pages: 하위 경로를 새로고침·직접 열어도 앱이 뜨게 404.html(= index.html)과 .nojekyll(_expo 폴더 살리기)을 둔다 */
export function addPagesFallback(distDir) {
  copyFileSync(join(distDir, 'index.html'), join(distDir, '404.html'));
  writeFileSync(join(distDir, '.nojekyll'), '');
}

/** 공개 번들에 있으면 안 되는 글자(개발 모드 도구 src/ui/DevLibraryTools.tsx·임시 진단·테스트 서버) */
export const PUBLIC_BUNDLE_FORBIDDEN = [
  '가짜 조합 채우기',
  '보관함 전부 지우기',
  '가짜 찜 채우기',
  '찜 전부 지우기',
  'library:devTools',
  'library:devFill',
  'library:devClear',
  'library:devFavFill',
  'library:devFavClear',
  '[save-check]',
  'fake.scent.test',
];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--verify-dist');
  if (at > 0) {
    try {
      verifyPublicDist(resolve(process.argv[at + 1] ?? 'dist'));
      console.log('공개 빌드 결과물 확인: 카탈로그 = 샘플');
    } catch (e) {
      console.error(`공개 빌드 결과물 확인 실패: ${e.message}`);
      process.exit(1);
    }
    process.exit(0);
  }
  const vd = process.argv.indexOf('--verify-demo');
  if (vd > 0) {
    const ni = process.argv.indexOf('--names');
    const namesFile = ni > 0 ? process.argv[ni + 1] : process.env.DEMO_NAMES_FILE;
    try {
      const dist = resolve(process.argv[vd + 1] ?? 'dist');
      const r = verifyDemoDist(dist, { namesFile: namesFile && resolve(namesFile) });
      addPagesFallback(dist);
      console.log(`데모 빌드 검문 통과: ① 카탈로그 = 샘플 생성기 결과 ② 이름 ${r.names}개 목록으로 0건 ③ 서버 주소·개발 도구·진단 로그 0 (404.html·.nojekyll 둠)`);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
    process.exit(0);
  }
  try {
    const publicBuild = process.argv.includes('--public') || process.env.CATALOG_PUBLIC === '1';
    const demoBuild = process.argv.includes('--demo');
    const r = prepareCatalog({ source: process.env.CATALOG_SOURCE ?? (demoBuild ? 'sample' : undefined), publicBuild, demoBuild });
    console.log(`카탈로그 준비: ${r.source} (${r.version})${r.message ? `\n${r.message}` : ''}`);
  } catch (e) {
    console.error(`카탈로그 준비 실패: ${e.message}`);
    process.exit(1);
  }
}
