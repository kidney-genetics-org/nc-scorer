// tests/unit/config/seoRoutes.test.js
// Regression: every real router route must resolve to its own SEO metadata.
// Before the fix, getRouteConfig() looked up invented keys ('home' / 'batch' /
// 'gene') while the router names routes 'SearchPage' / 'BatchView' / 'GeneView',
// so all nine routes fell back to the home page title and description.
import { describe, expect, it } from 'vitest';
import router from '@/router';
import { generateMetaTags, getRouteConfig } from '@/config/seo.config';

/** Public, indexable routes and the subject each one is about. */
const INDEXABLE_ROUTES = [
  { path: '/', name: 'SearchPage' },
  { path: '/genes', name: 'GeneScoresTableView' },
  { path: '/batch', name: 'BatchView' },
  { path: '/about', name: 'AboutPage' },
  { path: '/methodology', name: 'MethodologyPage' },
  { path: '/symbols/PKD1', name: 'GeneView' },
  { path: '/variant/1-55051215-G-GA', name: 'VariantView' },
  {
    path: '/scoring/1-55051215-G-GA/Autosomal%20dominant',
    name: 'ScoringView',
  },
];

function metaFor(path) {
  return generateMetaTags(router.resolve(path));
}

function metaValue(tags, key, value) {
  return tags.meta.find((tag) => tag[key] === value)?.content;
}

describe('per-route SEO metadata', () => {
  it('resolves each tested path to the router name the SEO config must key off', () => {
    for (const route of INDEXABLE_ROUTES) {
      expect(router.resolve(route.path).name).toBe(route.name);
    }
  });

  it('gives every indexable route a distinct title', () => {
    const titles = INDEXABLE_ROUTES.map((route) => metaFor(route.path).title);
    expect(new Set(titles).size).toBe(INDEXABLE_ROUTES.length);
    for (const title of titles) {
      expect(title).toBeTruthy();
    }
  });

  it('gives every indexable route a distinct description', () => {
    const descriptions = INDEXABLE_ROUTES.map((route) =>
      metaValue(metaFor(route.path), 'name', 'description'),
    );
    expect(new Set(descriptions).size).toBe(INDEXABLE_ROUTES.length);
    for (const description of descriptions) {
      expect(description).toBeTruthy();
    }
  });

  it('mirrors the title into og:title and twitter:title', () => {
    const tags = metaFor('/batch');
    expect(metaValue(tags, 'property', 'og:title')).toBe(tags.title);
    expect(metaValue(tags, 'name', 'twitter:title')).toBe(tags.title);
  });

  it('builds the gene title from the real :symbol route parameter', () => {
    const tags = metaFor('/symbols/pkd1');
    expect(tags.title).toContain('PKD1');
    expect(metaValue(tags, 'name', 'description')).toContain('PKD1');
    expect(metaValue(tags, 'name', 'keywords')).toContain('pkd1');
  });

  it('builds variant and scoring titles from the real :variantInput parameter', () => {
    const variant = metaFor('/variant/1-55051215-G-GA');
    expect(variant.title).toContain('1-55051215-G-GA');

    const scoring = metaFor('/scoring/1-55051215-G-GA/Autosomal%20dominant');
    expect(scoring.title).toContain('1-55051215-G-GA');
    expect(scoring.title).not.toBe(variant.title);
  });

  it('falls back to a generic title when a templated route has no subject', () => {
    const config = getRouteConfig({ name: 'GeneView', params: {} });
    expect(config.title).toBeTruthy();
    expect(config.title).not.toContain('%s');
    expect(config.description).not.toContain('%s');
  });

  it('marks the catch-all route noindex instead of index, follow', () => {
    const tags = metaFor('/definitely-not-a-page');
    expect(router.resolve('/definitely-not-a-page').name).toBe('PageNotFound');
    expect(metaValue(tags, 'name', 'robots')).toContain('noindex');
    expect(metaValue(tags, 'name', 'googlebot')).toContain('noindex');
  });

  it('keeps indexable routes indexable', () => {
    for (const route of INDEXABLE_ROUTES) {
      expect(metaValue(metaFor(route.path), 'name', 'robots')).toBe(
        'index, follow',
      );
    }
  });

  it('canonicalises to the route path without query or hash', () => {
    expect(metaFor('/?a=1').link[0].href).toBe(
      'https://nc-scorer.kidney-genetics.org/',
    );
    expect(metaFor('/genes?page=2#main-content').link[0].href).toBe(
      'https://nc-scorer.kidney-genetics.org/genes',
    );
    expect(metaFor('/batch').link[0].href).toBe(
      'https://nc-scorer.kidney-genetics.org/batch',
    );
  });

  it('exposes og:url matching the canonical URL', () => {
    const tags = metaFor('/methodology?utm_source=x');
    expect(metaValue(tags, 'property', 'og:url')).toBe(tags.link[0].href);
  });

  it('lets a page override the title and description', () => {
    const tags = generateMetaTags(router.resolve('/symbols/PKD1'), {
      title: 'Custom',
      description: 'Custom description',
    });
    expect(tags.title).toBe('Custom');
    expect(metaValue(tags, 'name', 'description')).toBe('Custom description');
    // Keywords still come from the route when the override omits them.
    expect(metaValue(tags, 'name', 'keywords')).toBeTruthy();
  });

  it('tolerates an override with no keywords and a route with none', () => {
    expect(() =>
      generateMetaTags({ name: 'PageNotFound', path: '/x', params: {} }, {}),
    ).not.toThrow();
  });

  it('declares a seo meta key on every router record', () => {
    for (const record of router.getRoutes()) {
      expect(
        record.meta.seo,
        `route ${String(record.name)} is missing meta.seo`,
      ).toBeTruthy();
    }
  });
});
