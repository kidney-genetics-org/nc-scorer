import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import router from '@/router';

describe('layout stability between pages', () => {
  it('always reserves the scrollbar', () => {
    expect(readFileSync('src/assets/css/app.css', 'utf8')).toMatch(
      /html \{\s*overflow-y: scroll;/,
    );
  });

  it('starts a new page at the top without an animated scroll', () => {
    const [to, from] = ['/genes', '/'].map((path) => router.resolve(path));
    expect(router.options.scrollBehavior(to, from, null)).toEqual({ top: 0 });
  });

  it('paints the app background colours before the app starts', () => {
    const html = readFileSync('index.html', 'utf8');
    const colours = readFileSync('src/main.js', 'utf8').matchAll(
      /background: '(#\w+)'/g,
    );
    for (const [, colour] of colours) expect(html).toContain(colour);
  });
});
