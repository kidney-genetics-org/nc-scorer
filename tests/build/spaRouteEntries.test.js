// tests/build/spaRouteEntries.test.js
// Regressions for two build-output bugs:
//  1. vite-plugin-sitemap has no `urls` option (only `dynamicRoutes`), so the
//     callback in vite.config.js never ran and the plugin globbed
//     dist/**/*.html instead. The shipped sitemap held exactly two URLs,
//     "/" and "/stats" (the bundle report).
//  2. GitHub Pages performs no SPA rewrite, so /genes only answers HTTP 200
//     when genes.html exists in the published output.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import viteConfig from '../../vite.config.js';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

/** The static routes that must be reachable as plain URLs. */
const STATIC_ROUTES = ['/', '/genes', '/batch', '/about', '/methodology'];

async function resolvePlugins(env = { mode: 'production', command: 'build' }) {
  const config = await viteConfig(env);
  return config.plugins.flat().filter(Boolean);
}

function findPlugin(plugins, name) {
  return plugins.find((plugin) => plugin && plugin.name === name);
}

describe('sitemap configuration', () => {
  it('declares the real routes through dynamicRoutes, not the unsupported urls option', async () => {
    const sitemap = findPlugin(await resolvePlugins(), 'vite-plugin-sitemap');
    expect(sitemap).toBeDefined();

    // The plugin is created with its options closed over, so assert against the
    // module-level constant the config exports through the generated output
    // instead of poking at plugin internals: the build test below covers the
    // emitted files, and this test guards the option names.
    const source = fs.readFileSync(
      path.join(repoRoot, 'vite.config.js'),
      'utf8',
    );
    // Gene routes are appended to the static ones; see genePageEntries.test.js
    // for the check that the emitted entry points and the sitemap agree.
    expect(source).toContain(
      'dynamicRoutes: [...STATIC_ROUTES, ...geneRoutes]',
    );
    expect(source).not.toMatch(/^\s*urls:/m);
    expect(source).toContain('generateRobotsTxt: false');
    expect(source).toContain("exclude: ['/404', '/stats']");
    // Globbing dist/**/*.html would re-add the per-route entry points and the
    // bundle report as duplicate sitemap URLs.
    expect(source).toContain('extensions: []');
  });

  it('keeps the bundle visualizer out of the deployed output by default', async () => {
    const plugins = await resolvePlugins();
    expect(findPlugin(plugins, 'visualizer')).toBeUndefined();
  });

  it('enables the bundle visualizer only when BUNDLE_REPORT is set', async () => {
    const previous = process.env.BUNDLE_REPORT;
    process.env.BUNDLE_REPORT = '1';
    try {
      const plugins = await resolvePlugins();
      expect(findPlugin(plugins, 'visualizer')).toBeDefined();
    } finally {
      if (previous === undefined) delete process.env.BUNDLE_REPORT;
      else process.env.BUNDLE_REPORT = previous;
    }
  });
});

describe('spa-route-entries plugin', () => {
  let outDir;

  beforeEach(() => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-scorer-dist-'));
  });

  afterEach(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('writes one HTML entry point per static route plus the SPA fallback', async () => {
    const plugin = findPlugin(await resolvePlugins(), 'spa-route-entries');
    expect(plugin).toBeDefined();

    const markup = '<!doctype html><html><head></head><body></body></html>';
    fs.writeFileSync(path.join(outDir, 'index.html'), markup);
    plugin.writeBundle({ dir: outDir });

    const expected = [
      'index.html',
      '404.html',
      ...STATIC_ROUTES.filter((route) => route !== '/').map(
        (route) => `${route.slice(1)}.html`,
      ),
    ];
    expect(fs.readdirSync(outDir).sort()).toEqual([...expected].sort());
    for (const file of expected) {
      expect(fs.readFileSync(path.join(outDir, file), 'utf8')).toBe(markup);
    }
  });

  it('does nothing when the build produced no index.html', async () => {
    const plugin = findPlugin(await resolvePlugins(), 'spa-route-entries');
    expect(() => plugin.writeBundle({ dir: outDir })).not.toThrow();
    expect(fs.readdirSync(outDir)).toEqual([]);
  });
});

describe('published static assets', () => {
  it('ships robots.txt from public/ rather than a generated stub', () => {
    const robots = fs.readFileSync(
      path.join(repoRoot, 'public/robots.txt'),
      'utf8',
    );
    expect(robots).toContain('Sitemap: https://nc-scorer.kidney-genetics.org/');
    expect(robots.length).toBeGreaterThan(200);
    // A single group per user-agent: crawlers ignore every later "*" block.
    expect(robots.match(/^User-agent: \*$/gm)).toHaveLength(1);
  });

  it('does not ship the dead CLI-era template or the og-image placeholder', () => {
    expect(fs.existsSync(path.join(repoRoot, 'public/index.html'))).toBe(false);
    expect(
      fs.existsSync(path.join(repoRoot, 'public/og-image-placeholder.txt')),
    ).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'public/img/_raw'))).toBe(false);
  });

  it('ships every asset the manifest and the static metadata reference', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'public/manifest.json'), 'utf8'),
    );
    for (const icon of manifest.icons) {
      expect(
        fs.existsSync(path.join(repoRoot, 'public', icon.src)),
        `manifest icon ${icon.src} is missing`,
      ).toBe(true);
    }

    const indexHtml = fs.readFileSync(
      path.join(repoRoot, 'index.html'),
      'utf8',
    );
    expect(indexHtml).toContain('<link rel="manifest" href="/manifest.json"');
    expect(indexHtml).not.toContain('<%=');
    expect(fs.existsSync(path.join(repoRoot, 'public/og-image.png'))).toBe(
      true,
    );

    // Every same-origin asset named in the JSON-LD helpers must exist.
    const jsonLd = fs.readFileSync(
      path.join(repoRoot, 'src/utils/jsonLd.js'),
      'utf8',
    );
    for (const match of jsonLd.matchAll(
      /\$\{seoConfig\.baseUrl\}(\/[\w\-/.]+\.(?:png|jpg|webp|svg))/g,
    )) {
      expect(
        fs.existsSync(path.join(repoRoot, 'public', match[1])),
        `JSON-LD references missing asset ${match[1]}`,
      ).toBe(true);
    }
    expect(jsonLd).not.toContain('/search?q=');
  });

  it('publishes an unexpired security.txt', () => {
    const securityTxt = fs.readFileSync(
      path.join(repoRoot, 'public/.well-known/security.txt'),
      'utf8',
    );
    const expires = securityTxt.match(/^Expires:\s*(.+)$/m)?.[1];
    expect(expires).toBeTruthy();
    expect(new Date(expires).getTime()).toBeGreaterThan(Date.now());
  });

  it('keeps the hidden .well-known directory in the Pages artifact', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/gh-pages.yml'),
      'utf8',
    );
    expect(workflow).toContain('include-hidden-files: true');
  });
});
