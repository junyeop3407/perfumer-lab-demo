import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { prepareCatalog, verifyPublicDist } from '../../scripts/prepare-catalog.mjs';
import { catalogStarter, type CatalogCache, type CatalogMeta } from '../../src/catalog/catalogUpdate';
import { EngineParams } from '../../src/engine/params';
import { fixtureCatalog } from './testCatalogs';

/** 5-6d 데모 모드(2026-12-12): 데모(공개) 빌드는 폰에서도 서버를 부르지 않고, 공개 빌드는 데모 모드를 끌 수 없다 */
const bytesOf = (c: unknown) => new Uint8Array(gzipSync(Buffer.from(JSON.stringify(c))));
const current = () => ({ ...fixtureCatalog(), version: '2026.11.05', engineVersion: EngineParams.ENGINE_VERSION });

class MemoryCache implements CatalogCache {
  entry: { meta: CatalogMeta; bytes: Uint8Array } | null = null;
  async read() {
    return this.entry;
  }
  async save(bytes: Uint8Array, meta: CatalogMeta) {
    this.entry = { bytes, meta };
  }
  async clear() {
    this.entry = null;
  }
}

describe('데모 모드: 카탈로그 새 버전을 서버에 묻지 않는다', () => {
  it('폰(받아 둘 곳 있음)·와이파이여도 serverUpdates가 꺼져 있으면 fetch를 한 번도 부르지 않는다', async () => {
    let calls = 0;
    const start = catalogStarter({
      bundled: async () => bytesOf(current()),
      cache: new MemoryCache(),
      network: async () => 'wifi',
      wifiOnly: true,
      appVersion: '1.0.0',
      apiBaseUrl: 'https://api.test/api/v1',
      fetch: (async () => {
        calls++;
        return new Response('{}');
      }) as typeof fetch,
      serverUpdates: false,
    });
    const updates: string[] = [];
    const opened = await start({ installId: 'x', onUpdate: (r) => updates.push(r.status) });
    await new Promise((r) => setTimeout(r, 20));
    expect(opened.origin).toBe('bundled');
    expect(calls).toBe(0);
    expect(updates).toEqual([]);
  });

  it('앱 연결(startCatalog)은 데모 모드면 serverUpdates를 끈다', () => {
    const src = readFileSync(path.resolve(__dirname, '../../src/catalog/startCatalog.ts'), 'utf-8');
    expect(src).toMatch(/serverUpdates:\s*!AppConfig\.demoMode/);
  });
});

describe('공개(데모) 빌드는 데모 모드를 끌 수 없다', () => {
  it('EXPO_PUBLIC_DEMO_MODE=0으로 공개 빌드를 하면 카탈로그를 만들기 전에 실패', () => {
    expect(() => prepareCatalog({ source: 'sample', publicBuild: true, env: { EXPO_PUBLIC_DEMO_MODE: '0' } as unknown as NodeJS.ProcessEnv, dir: '/nonexistent', publicDir: '/nonexistent' })).toThrow(
      /데모 모드/,
    );
  });
});

describe('공개 빌드 결과물 확인(--verify-dist)은 번들도 본다: 개발용 도구·진단 로그·테스트 서버 주소가 있으면 실패', () => {
  const tmp = () => mkdtempSync(path.join(tmpdir(), 'pubdist-'));
  const make = (bundleText: string) => {
    const root = tmp();
    const catDir = path.join(root, 'catalog');
    const dist = path.join(root, 'dist');
    mkdirSync(catDir, { recursive: true });
    mkdirSync(path.join(dist, '_expo', 'static', 'js', 'web'), { recursive: true });
    writeFileSync(path.join(catDir, 'catalog.sample.json.gz'), 'sample');
    writeFileSync(path.join(dist, 'catalog.json.gz'), 'sample');
    writeFileSync(path.join(dist, '_expo', 'static', 'js', 'web', 'entry-abc.js'), bundleText);
    return { dist, catDir };
  };
  // 압축 도구가 한글을 \uXXXX로 쓰므로 그 형태로 넣어 본다
  const esc = (s: string) => s.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

  it('깨끗한 번들(앱 글자만)은 통과', () => {
    const { dist, catDir } = make(`var a="${esc('아직 저장한 조합이 없어요')}";`);
    expect(() => verifyPublicDist(dist, catDir)).not.toThrow();
  });

  it.each([
    ['개발용 찜 채우기 글자', esc('가짜 찜 채우기(300개까지)')],
    ['개발용 버튼 id', 'library:devFavFill'],
    ['임시 진단 로그', '[save-check] same'],
    ['테스트용 가짜 서버 주소', 'https://fake.scent.test/api/v1'],
  ])('%s → 실패', (_, text) => {
    const { dist, catDir } = make(`var a="${text}";`);
    expect(() => verifyPublicDist(dist, catDir)).toThrow(/번들/);
  });

  it('번들 폴더가 없으면 실패(검사를 건너뛰지 않음)', () => {
    const { dist, catDir } = make('');
    rmSync(path.join(dist, '_expo'), { recursive: true });
    expect(() => verifyPublicDist(dist, catDir)).toThrow(/번들/);
  });
});
