// tests/build/genePageEntries.test.js
//
// /symbols/:symbol is parameterised but bounded, so every gene gets its own
// HTML entry point and its own sitemap URL. These two lists are produced by
// different plugins from one symbol list; this suite pins them together so a
// future route change cannot silently drop the gene pages from either one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GENE_SYMBOLS_FILE,
  SYMBOL_PATTERN,
  extractAssetTags,
  geneEntryFile,
  geneRouteEntriesPlugin,
  geneRoutePath,
  loadGeneSymbols,
  parseGeneSymbols,
  renderGeneEntry,
  serializeGeneSymbols,
} from '../../scripts/gene-pages.js';

// Capture the options vite-plugin-sitemap is constructed with, so the test can
// compare the sitemap's URL list against the emitted files instead of guessing.
vi.mock('vite-plugin-sitemap', () => ({
  default: (options) => ({ name: 'vite-plugin-sitemap', __options: options }),
}));

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

const STATIC_ROUTES = ['/', '/genes', '/batch', '/about', '/methodology'];

async function resolvePlugins() {
  const { default: viteConfig } = await import('../../vite.config.js');
  const config = await viteConfig({ mode: 'production', command: 'build' });
  return config.plugins.flat().filter(Boolean);
}

function findPlugin(plugins, name) {
  return plugins.find((plugin) => plugin && plugin.name === name);
}

const INDEX_HTML = [
  '<!doctype html><html><head>',
  '<script type="module" crossorigin src="/assets/index.abc123.js"></script>',
  '<link rel="modulepreload" crossorigin href="/assets/vue-core.def456.js">',
  '<link rel="stylesheet" crossorigin href="/assets/index.ghi789.css">',
  '<link rel="icon" href="/favicon.ico">',
  '</head><body><div id="app"></div></body></html>',
].join('\n');

describe('committed gene symbol list', () => {
  const symbols = loadGeneSymbols({ repoRoot });

  it('is committed, non-empty and built from safe symbols only', () => {
    expect(fs.existsSync(path.join(repoRoot, GENE_SYMBOLS_FILE))).toBe(true);
    expect(symbols.length).toBeGreaterThan(10000);
    expect(new Set(symbols).size).toBe(symbols.length);
    for (const symbol of symbols) {
      expect(SYMBOL_PATTERN.test(symbol), `unsafe symbol ${symbol}`).toBe(true);
    }
  });

  it('keeps symbol case exactly as upstream publishes it', () => {
    // GitHub Pages is case-sensitive, so C9orf72.html and C9ORF72.html are
    // different files: lowercasing the list would 404 every mixed-case gene.
    expect(symbols).toContain('PKD1');
    expect(symbols).toContain('C9orf72');
    const mixedCase = symbols.filter(
      (symbol) => symbol !== symbol.toUpperCase(),
    );
    expect(mixedCase.length).toBeGreaterThan(0);
  });

  it('round-trips through the serializer and skips comments and junk', () => {
    const text = serializeGeneSymbols(
      ['PKD1', 'C9orf72'],
      'https://example.org/x.json',
    );
    expect(parseGeneSymbols(text).symbols).toEqual(['PKD1', 'C9orf72']);
    expect(text).toContain('# Source: https://example.org/x.json');

    const dirty = parseGeneSymbols(
      '# note\n\nPKD1\n../escape\nwith space\nPKD1\n',
    );
    expect(dirty.symbols).toEqual(['PKD1']);
    expect(dirty.rejected).toEqual(['../escape', 'with space']);
  });

  it('skips pre-rendering with a warning instead of failing when the list is gone', () => {
    const warn = vi.fn();
    const missing = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-scorer-empty-'));
    try {
      expect(loadGeneSymbols({ repoRoot: missing, warn })).toEqual([]);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('skipping gene page pre-rendering'),
      );
    } finally {
      fs.rmSync(missing, { recursive: true, force: true });
    }
  });
});

describe('gene-route-entries plugin', () => {
  let outDir;

  beforeEach(() => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-scorer-genes-'));
    fs.writeFileSync(path.join(outDir, 'index.html'), INDEX_HTML);
  });

  afterEach(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('emits one flat HTML file per symbol, preserving case', () => {
    const plugin = geneRouteEntriesPlugin({ symbols: ['PKD1', 'C9orf72'] });
    plugin.writeBundle({ dir: outDir });

    expect(fs.readdirSync(path.join(outDir, 'symbols')).sort()).toEqual([
      'C9orf72.html',
      'PKD1.html',
    ]);
    expect(geneEntryFile('PKD1')).toBe('symbols/PKD1.html');
  });

  it('reuses the hashed bundles from the built index.html', () => {
    const plugin = geneRouteEntriesPlugin({ symbols: ['PKD1'] });
    plugin.writeBundle({ dir: outDir });
    const html = fs.readFileSync(
      path.join(outDir, 'symbols/PKD1.html'),
      'utf8',
    );

    expect(extractAssetTags(INDEX_HTML)).toHaveLength(3);
    for (const tag of extractAssetTags(INDEX_HTML)) {
      expect(html).toContain(tag);
    }
    expect(html).toContain('<div id="app"></div>');
  });

  it('does nothing when there are no symbols or no index.html', () => {
    geneRouteEntriesPlugin({ symbols: [] }).writeBundle({ dir: outDir });
    expect(fs.existsSync(path.join(outDir, 'symbols'))).toBe(false);

    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-scorer-bare-'));
    try {
      expect(() =>
        geneRouteEntriesPlugin({ symbols: ['PKD1'] }).writeBundle({
          dir: bare,
        }),
      ).not.toThrow();
      expect(fs.readdirSync(bare)).toEqual([]);
    } finally {
      fs.rmSync(bare, { recursive: true, force: true });
    }
  });
});

describe('per-gene metadata', () => {
  it('renders the gene\u2019s own title, description, canonical and Open Graph tags', () => {
    const html = renderGeneEntry({ symbol: 'PKD1' });

    expect(html).toContain('<title>PKD1 Gene Analysis | NC-Scorer</title>');
    // A crawler that does not run JS must not see the generic home-page title.
    expect(html).not.toContain(
      'NC-Scorer - Nephro Candidate Score for Genetic Variant Assessment',
    );
    expect(html).toContain(
      '<meta name="description" content="Comprehensive analysis of PKD1 gene variants',
    );
    expect(html).toContain(
      '<link rel="canonical" href="https://nc-scorer.kidney-genetics.org/symbols/PKD1" />',
    );
    expect(html).toContain(
      '<meta property="og:url" content="https://nc-scorer.kidney-genetics.org/symbols/PKD1" />',
    );
    expect(html).toContain(
      '<meta property="og:title" content="PKD1 Gene Analysis | NC-Scorer" />',
    );
    expect(html).toContain(
      '<meta name="twitter:card" content="summary_large_image" />',
    );
    expect(html).toContain('<meta name="robots" content="index, follow" />');
  });

  it('builds the canonical from the real symbol case', () => {
    const html = renderGeneEntry({ symbol: 'C9orf72' });
    expect(html).toContain(
      '<link rel="canonical" href="https://nc-scorer.kidney-genetics.org/symbols/C9orf72" />',
    );
    expect(html).toContain('<title>C9ORF72 Gene Analysis | NC-Scorer</title>');
  });

  it('escapes markup rather than injecting it', () => {
    const html = renderGeneEntry({ symbol: 'PCDHB@' });
    expect(html).toContain('<title>PCDHB@ Gene Analysis | NC-Scorer</title>');
    expect(html).not.toMatch(/content="[^"]*<[^"]*"/);
  });
});

describe('entry points and sitemap agree', () => {
  let outDir;

  beforeEach(() => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-scorer-agree-'));
    fs.writeFileSync(path.join(outDir, 'index.html'), INDEX_HTML);
  });

  afterEach(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('lists exactly the pre-rendered gene routes in the sitemap, and nothing unbounded', async () => {
    const plugins = await resolvePlugins();
    const sitemap = findPlugin(plugins, 'vite-plugin-sitemap');
    const genePlugin = findPlugin(plugins, 'gene-route-entries');
    expect(sitemap).toBeDefined();
    expect(genePlugin).toBeDefined();

    const routes = sitemap.__options.dynamicRoutes;
    genePlugin.writeBundle({ dir: outDir });
    const emitted = fs
      .readdirSync(path.join(outDir, 'symbols'))
      .map((file) => geneRoutePath(file.replace(/\.html$/, '')));

    const sitemapGeneRoutes = routes.filter((route) =>
      route.startsWith('/symbols/'),
    );
    expect(emitted.length).toBeGreaterThan(10000);
    expect([...sitemapGeneRoutes].sort()).toEqual([...emitted].sort());

    // The fixed routes keep their own entry points and sitemap URLs.
    for (const route of STATIC_ROUTES) {
      expect(routes).toContain(route);
    }
    // Unbounded routes take arbitrary user input and cannot be pre-rendered,
    // so they must never appear in the sitemap.
    expect(routes.some((route) => route.startsWith('/variant/'))).toBe(false);
    expect(routes.some((route) => route.startsWith('/scoring/'))).toBe(false);
    expect(routes).not.toContain('/stats');
  });

  it('stays inside the sitemap protocol limits', async () => {
    const sitemap = findPlugin(await resolvePlugins(), 'vite-plugin-sitemap');
    const routes = sitemap.__options.dynamicRoutes;
    expect(new Set(routes).size).toBe(routes.length);
    // 50,000 URLs and 50 MB uncompressed per sitemap file.
    expect(routes.length).toBeLessThan(50000);
    const upperBoundBytes = routes.length * 400;
    expect(upperBoundBytes).toBeLessThan(50 * 1024 * 1024);
  });

  it('keeps the deploy workflow checking a gene entry point', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/gh-pages.yml'),
      'utf8',
    );
    expect(workflow).toContain('dist/symbols/PKD1.html');
  });
});
