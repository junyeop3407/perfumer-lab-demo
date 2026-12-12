import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';

import { addPagesFallback, prepareCatalog, verifyDemoDist } from '../../scripts/prepare-catalog.mjs';

/**
 * 키 없이 되는 데모 전용 공개 빌드 검문 (2026-12-12 담당자 지시 7번).
 * 기존 "키 없이 실제 이름 검사를 건너뛰면 실패"(prepareCatalog.test.ts)는 그대로 두고, 데모 전용 길을 따로 둔다.
 * 셋 다 지켜야 통과: ① 결과물 카탈로그 = 샘플 생성기를 다시 돌린 결과(sha256) ② 이름 목록(브랜드 표·별칭·유명 향수) 검사 0건
 * ③ 번들에 Render·Supabase 주소·개발용 도구·진단 로그 0.
 * 이름 목록 파일은 비공개 저장소의 scan_public.py --emit-names가 만든다(커밋 안 함). 여기서는 가상 이름을 쓴다.
 */
const T = 120_000;
const PIPELINE = resolve(__dirname, '..', '..', '..', 'pipeline');
const NAMES = { latin: ['zorblat parfums', 'quemmet'], hangul: ['조르블랏'] };
let sampleBytes: Buffer;

function python() {
  for (const c of [process.env.SCENT_PY, 'python3', 'py', 'python'].filter(Boolean) as string[]) {
    if (spawnSync(c, ['-c', 'import sys; sys.exit(sys.version_info < (3, 12))']).status === 0) return c;
  }
  throw new Error('python 3.12 없음');
}

beforeAll(() => {
  const out = join(mkdtempSync(join(tmpdir(), 'demogate-s-')), 's.json.gz');
  const r = spawnSync(python(), ['-I', '-X', 'utf8', join(PIPELINE, 'sample_catalog.py'), '--out', out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  sampleBytes = readFileSync(out);
}, T);

const esc = (s: string) => s.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

function makeDist({ catalog = sampleBytes, bundle = 'var a="hello";', names = NAMES as unknown } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'demogate-'));
  const dist = join(root, 'dist');
  mkdirSync(join(dist, '_expo', 'static', 'js', 'web'), { recursive: true });
  writeFileSync(join(dist, 'catalog.json.gz'), catalog);
  writeFileSync(join(dist, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
  writeFileSync(join(dist, '_expo', 'static', 'js', 'web', 'entry-abc.js'), bundle);
  const namesFile = join(root, 'names.json');
  if (names !== null) writeFileSync(namesFile, JSON.stringify(names));
  return { dist, namesFile };
}

function editCatalog(fn: (c: { perfumes: { name: string; brand: string }[] }) => void) {
  const c = JSON.parse(gunzipSync(sampleBytes).toString('utf8'));
  fn(c);
  return gzipSync(JSON.stringify(c));
}

describe('데모 검문: 깨끗한 결과물은 통과', () => {
  it('샘플 그대로 + 이름 0 + 금지 글자 0 → 통과하고 세 검사 결과를 돌려준다', () => {
    const { dist, namesFile } = makeDist({ bundle: `var a="${esc('아직 저장한 조합이 없어요')}";` });
    const r = verifyDemoDist(dist, { namesFile });
    expect(r.catalogSha).toMatch(/^[0-9a-f]{64}$/);
    expect(r.names).toBeGreaterThan(0);
  }, T);
});

describe('① 카탈로그가 샘플 생성기 결과와 해시로 같아야 한다', () => {
  it('카탈로그 한 줄(향수 이름 하나)을 바꾸면 실패', () => {
    const catalog = editCatalog((c) => {
      c.perfumes[0].name = `${c.perfumes[0].name} X`;
    });
    const { dist, namesFile } = makeDist({ catalog });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/①/);
  }, T);

  it('카탈로그 파일이 없으면 실패', () => {
    const { dist, namesFile } = makeDist();
    rmSync(join(dist, 'catalog.json.gz'));
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/①/);
  }, T);
});

describe('② 이름 목록 검사 0건이어야 한다 (이름은 출력하지 않는다)', () => {
  it('카탈로그에 실제 브랜드(목록에 있는 이름)를 하나 넣으면 실패 — ①과 함께 ②도 알린다', () => {
    const catalog = editCatalog((c) => {
      c.perfumes[3].brand = 'Zorblat Parfums';
    });
    const { dist, namesFile } = makeDist({ catalog });
    let msg = '';
    try {
      verifyDemoDist(dist, { namesFile });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/①/);
    expect(msg).toMatch(/②/);
    expect(msg).not.toMatch(/zorblat/i);
  }, T);

  it('번들에 목록의 영문 이름이 있으면 실패(대소문자·악센트 무시)', () => {
    const { dist, namesFile } = makeDist({ bundle: 'var b="QUEMMÉT";' });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/②/);
  }, T);

  it('번들에 \\uXXXX로 쓴 한글 이름이 있으면 실패', () => {
    const { dist, namesFile } = makeDist({ bundle: `var b="${esc('조르블랏 오 드 퍼퓸')}";` });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/②/);
  }, T);

  it('낱말 속 글자(quemmetology)는 이름이 아니다', () => {
    const { dist, namesFile } = makeDist({ bundle: 'var b="quemmetology";' });
    expect(() => verifyDemoDist(dist, { namesFile })).not.toThrow();
  }, T);

  it('이름 목록 파일이 없으면 실패(검사를 건너뛰지 않음)', () => {
    const { dist, namesFile } = makeDist({ names: null });
    expect(existsSync(namesFile)).toBe(false);
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/②/);
    expect(() => verifyDemoDist(dist, {})).toThrow(/②/);
  }, T);

  it('이름 목록이 비어 있으면 실패(빈 목록으로 통과시키지 않음)', () => {
    const { dist, namesFile } = makeDist({ names: { latin: [], hangul: [] } });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/②/);
  }, T);
});

describe('③ 번들에 서버 주소·개발용 도구·진단 로그가 없어야 한다', () => {
  it.each([
    ['Supabase 주소', 'https://abcdefgh.supabase.co/auth/v1'],
    ['Supabase 다른 주소', 'https://abcdefgh.supabase.in'],
    ['Render 주소', 'https://scent-api.onrender.com/api/v1'],
    ['개발용 버튼 id', 'library:devFavFill'],
    ['개발용 도구 글자', esc('가짜 찜 채우기(300개까지)')],
    ['임시 진단 로그', '[save-check] same'],
    ['테스트용 가짜 서버', 'https://fake.scent.test/api/v1'],
  ])('%s → 실패', (_, text) => {
    const { dist, namesFile } = makeDist({ bundle: `var a="${text}";` });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/③/);
  }, T);

  it('번들 폴더가 없으면 실패', () => {
    const { dist, namesFile } = makeDist();
    rmSync(join(dist, '_expo'), { recursive: true });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/③/);
  }, T);
});

describe('데모 빌드 준비(--demo): 키 없이 샘플만, 데모 모드만', () => {
  const dirs = () => {
    const root = mkdtempSync(join(tmpdir(), 'demoprep-'));
    return { dir: join(root, 'cat'), publicDir: join(root, 'pub') };
  };
  const noSecret = () => {
    const env = { ...process.env };
    delete env.SCENT_KEY_SECRET;
    delete env.EXPO_PUBLIC_DEMO_MODE;
    return env;
  };

  it('키가 없어도 샘플을 만들어 빌드 자리에 넣는다(바이트가 샘플 생성기 결과와 같음)', () => {
    const d = dirs();
    const r = prepareCatalog({ source: 'sample', demoBuild: true, env: noSecret(), ...d });
    expect(r.source).toBe('sample');
    expect(readFileSync(join(d.publicDir, 'catalog.json.gz')).equals(sampleBytes)).toBe(true);
  }, T);

  it('real은 허용하지 않는다', () => {
    expect(() => prepareCatalog({ source: 'real', demoBuild: true, env: noSecret(), ...dirs() })).toThrow(/sample/);
  });

  it('EXPO_PUBLIC_DEMO_MODE=0이면 실패', () => {
    expect(() => prepareCatalog({ source: 'sample', demoBuild: true, env: { ...noSecret(), EXPO_PUBLIC_DEMO_MODE: '0' }, ...dirs() })).toThrow(/데모 모드/);
  });
});

describe('GitHub Pages 하위 경로 새로고침', () => {
  it('404.html = index.html 복사본, .nojekyll(_expo 폴더가 밑줄로 시작) 생성', () => {
    const { dist } = makeDist();
    addPagesFallback(dist);
    expect(readFileSync(join(dist, '404.html')).equals(readFileSync(join(dist, 'index.html')))).toBe(true);
    expect(existsSync(join(dist, '.nojekyll'))).toBe(true);
  });
});

describe('리뷰 보강(2026-12-12 QA 중간-2·낮음): dist 전체를 보고, 빠지던 모양도 잡는다', () => {
  it('dist 아무 곳(하위 폴더 json)에 목록의 이름이 있으면 실패', () => {
    const { dist, namesFile } = makeDist();
    mkdirSync(join(dist, 'assets', 'data'), { recursive: true });
    writeFileSync(join(dist, 'assets', 'data', 'foo.json'), '{"b":"Zorblat Parfums"}');
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/②/);
  }, T);

  it('index.html에 목록의 이름이 있으면 실패', () => {
    const { dist, namesFile } = makeDist();
    writeFileSync(join(dist, 'index.html'), '<title>Quemmet</title>');
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/②/);
  }, T);

  it('번들 밖 파일(css)에 서버 주소가 있으면 실패', () => {
    const { dist, namesFile } = makeDist();
    writeFileSync(join(dist, 'x.css'), 'a{background:url(https://abc.supabase.co/x.png)}');
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/③/);
  }, T);

  it('카탈로그 말고 다른 .gz·.map·.env 파일이 dist에 있으면 실패', () => {
    for (const f of ['catalog.real.json.gz', 'entry.js.map', '.env']) {
      const { dist, namesFile } = makeDist();
      writeFileSync(join(dist, f), 'x');
      expect(() => verifyDemoDist(dist, { namesFile }), f).toThrow(/③/);
    }
  }, T);

  it('번들에 \\xNN으로 쓴 악센트 이름(QUEMM\\xc9T)도 잡는다', () => {
    const { dist, namesFile } = makeDist({ bundle: 'var b="QUEMM\\xc9T";' });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/②/);
  }, T);

  it('한글 두 글자 이하 이름은 앞뒤가 한글이 아닐 때만, 목록의 hangulNotBefore(이름 → 바로 뒤에 오면 이름이 아닌 글자)를 따른다', () => {
    // 가상 이름(공개 코드에 실제 이름을 쓰지 않는다). 실제 예외 규칙은 비공개 저장소 scan_public.py가 목록 파일에 적는다
    const names = { latin: ['zzzq'], hangul: ['쿠라', '모르텐'], hangulNotBefore: { 모르텐: '안' } };
    const ok = makeDist({ names, bundle: `var b="${esc('쿠라나는 모르텐안 로즈')}";` });
    expect(() => verifyDemoDist(ok.dist, { namesFile: ok.namesFile })).not.toThrow();
    const bad = makeDist({ names, bundle: `var b="${esc('브랜드: 쿠라, 모르텐 향수')}";` });
    expect(() => verifyDemoDist(bad.dist, { namesFile: bad.namesFile })).toThrow(/② 번들에 이름 목록과 맞는 이름 2개/);
  }, T);

  it('CLI: --verify-demo에 --names도 DEMO_NAMES_FILE도 없으면 종료 코드 1, 있으면 0이고 404.html·.nojekyll을 둔다', () => {
    const { dist, namesFile } = makeDist();
    const script = resolve(__dirname, '..', '..', 'scripts', 'prepare-catalog.mjs');
    const env = { ...process.env };
    delete env.DEMO_NAMES_FILE;
    const no = spawnSync(process.execPath, [script, '--verify-demo', dist], { env, encoding: 'utf8' });
    expect(no.status).toBe(1);
    expect(no.stderr).toMatch(/②/);
    const yes = spawnSync(process.execPath, [script, '--verify-demo', dist], { env: { ...env, DEMO_NAMES_FILE: namesFile }, encoding: 'utf8' });
    expect(yes.status, yes.stderr).toBe(0);
    expect(existsSync(join(dist, '404.html')) && existsSync(join(dist, '.nojekyll'))).toBe(true);
  }, T);
});

describe('번들 예외(bundleIgnore): 라이브러리 코드와 겹치는 이름은 번들에서만 빼고 나머지는 그대로 본다', () => {
  // 실제로 겹친 예: 아이콘 글꼴 이름표·압축된 코드 조각. 여기서는 가상 이름
  const names = { latin: ['quemmet', 'zorblat parfums'], hangul: ['조르블랏'], bundleIgnore: ['quemmet'] };

  it('번들에만 있으면 통과', () => {
    const { dist, namesFile } = makeDist({ names, bundle: 'var icons={"quemmet":985242};' });
    expect(() => verifyDemoDist(dist, { namesFile })).not.toThrow();
  }, T);

  it('같은 이름이 html·다른 파일에 있으면 실패', () => {
    const { dist, namesFile } = makeDist({ names, bundle: 'var icons={"quemmet":985242};' });
    writeFileSync(join(dist, 'index.html'), '<title>Quemmet</title>');
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/② index\.html/);
  }, T);

  it('같은 이름이 카탈로그에 있으면 실패', () => {
    const catalog = editCatalog((c) => {
      c.perfumes[1].name = 'Quemmet';
    });
    const { dist, namesFile } = makeDist({ names, catalog });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/② 카탈로그/);
  }, T);

  it('예외가 아닌 이름은 번들에서도 실패', () => {
    const { dist, namesFile } = makeDist({ names, bundle: 'var b="Zorblat Parfums";' });
    expect(() => verifyDemoDist(dist, { namesFile })).toThrow(/② 번들/);
  }, T);
});

describe('번들 예외는 라이브러리 코드에만: 앱 코드(src·app 폴더 원본)는 예외 없이 본다 (2026-12-12 담당자 확인 3-1)', () => {
  const names = { latin: ['quemmet', 'zorblat parfums'], hangul: ['조르블랏'], bundleIgnore: ['quemmet'] };
  const srcWith = (text: string, file = 'brands.ts') => {
    const root = mkdtempSync(join(tmpdir(), 'demogate-src-'));
    mkdirSync(join(root, 'src', 'ui'), { recursive: true });
    writeFileSync(join(root, 'src', 'ui', file), text);
    return [join(root, 'src')];
  };

  it('앱 코드에 번들 예외 이름을 넣으면 실패(같은 이름이 번들에 있어도)', () => {
    const { dist, namesFile } = makeDist({ names, bundle: 'var b="Quemmet";' });
    expect(() => verifyDemoDist(dist, { namesFile, sourceDirs: srcWith("export const B = 'Quemmet';") })).toThrow(/② 앱 코드/);
  }, T);

  it('앱 코드 json(\\uXXXX 한글 포함)도 본다', () => {
    const { dist, namesFile } = makeDist({ names });
    expect(() => verifyDemoDist(dist, { namesFile, sourceDirs: srcWith('{"b":"\\uC870\\uB974\\uBE14\\uB78F"}', 'brands.json') })).toThrow(/② 앱 코드/);
  }, T);

  it('앱 코드가 깨끗하면 통과(번들의 라이브러리 이름표는 예외)', () => {
    const { dist, namesFile } = makeDist({ names, bundle: 'var icons={"quemmet":985242};' });
    expect(() => verifyDemoDist(dist, { namesFile, sourceDirs: srcWith("export const B = 'Mock Violet';") })).not.toThrow();
  }, T);

  it('없는 앱 폴더를 주면 실패(검사를 건너뛰지 않음)', () => {
    const { dist, namesFile } = makeDist({ names });
    expect(() => verifyDemoDist(dist, { namesFile, sourceDirs: [join(tmpdir(), 'no-such-src-dir-xyz')] })).toThrow(/② 앱 코드/);
  }, T);

  // 리뷰(2026-12-12 QA 중간): theme/colors.js처럼 src·app 밖에서 번들에 들어가는 앱 코드도 본다 → 기본은 앱 폴더 전체(라이브러리·결과물·테스트 제외)
  const appWith = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'demogate-app-'));
    for (const [f, t] of Object.entries({ 'src/a.ts': 'export const x = 1;', ...files })) {
      mkdirSync(join(root, f, '..'), { recursive: true });
      writeFileSync(join(root, f), t);
    }
    return root;
  };

  it.each([
    ['theme/colors.js', "module.exports = { quemmet: '#fff' }"],
    ['tailwind.config.js', '// Zorblat Parfums'],
    ['lib/new.ts', "export const n = 'quemmet';"],
  ])('앱 폴더 기본 검사: %s에 이름이 있으면 실패', (f, t) => {
    const { dist, namesFile } = makeDist({ names, bundle: 'var b="quemmet";' });
    expect(() => verifyDemoDist(dist, { namesFile, appDir: appWith({ [f]: t }) })).toThrow(/② 앱 코드/);
  }, T);

  it.each([
    ['node_modules/lib/icons.js', '{"quemmet":985242}'],
    ['dist/x.js', 'quemmet'],
    ['tests/unit/x.test.ts', "'quemmet'"],
    ['package-lock.json', '{"quemmet":"1.0.0"}'],
  ])('앱 폴더 기본 검사: 라이브러리·결과물·테스트(%s)는 보지 않는다', (f, t) => {
    const { dist, namesFile } = makeDist({ names, bundle: 'var b="quemmet";' });
    expect(() => verifyDemoDist(dist, { namesFile, appDir: appWith({ [f]: t }) })).not.toThrow();
  }, T);
});
