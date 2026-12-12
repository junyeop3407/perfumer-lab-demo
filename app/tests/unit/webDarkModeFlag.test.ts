import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 2026-11-17 웹 첫 진입 오류 고침의 짝 맞춤(QA 리뷰 재확인 낮음): public/index.html의 --css-interop-darkMode 값은
 * tailwind.config.js의 darkMode와 같아야 한다. 다르면 라이트·다크가 어긋나거나 개발 서버 오류가 다시 난다.
 */
const root = path.resolve(__dirname, '../..');

describe('웹 다크 모드 표시 값', () => {
  it('public/index.html과 tailwind darkMode가 같다(media)', async () => {
    const html = readFileSync(path.join(root, 'public/index.html'), 'utf-8');
    const flag = html.match(/--css-interop-darkMode:\s*([a-z]+)/)?.[1];
    const tw = (await import(path.join(root, 'tailwind.config.js'))).default as { darkMode: string };
    expect(flag).toBe(tw.darkMode);
    expect(flag).toBe('media');
  });
});
