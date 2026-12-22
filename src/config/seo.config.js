export const seoConfig = {
  baseUrl: 'https://nc-scorer.kidney-genetics.org',
  siteName: 'NC-Scorer',
  siteDescription:
    'Automated assessment tool for candidate variants in Exome Sequencing for patients with Chronic Kidney Disease of unknown etiology (CKDu)',
  siteKeywords: [
    'nephrology',
    'genetics',
    'variant analysis',
    'kidney disease',
    'CKD',
    'exome sequencing',
    'genetic testing',
    'nephro candidate score',
  ],
  defaultImage: '/og-image.png',
  twitterHandle: '@kidney_genetics',
  locale: 'en_US',

  // Keys match `meta.seo` on the router records in src/router/index.js.
  routes: {
    home: {
      title:
        'NC-Scorer - Nephro Candidate Score for Genetic Variant Assessment',
      description:
        'Free online tool for automated assessment of genetic variants in kidney disease using the Nephro Candidate Score (NCS) algorithm.',
      keywords: [
        'nephro candidate score',
        'kidney disease genetics',
        'variant scoring',
        'CKD genetics',
      ],
    },
    genes: {
      title: 'Kidney Gene Scores | NC-Scorer',
      description:
        'Browse Nephro Gene Scores for genes implicated in kidney disease. Sort, filter, and export the curated gene score table.',
      keywords: [
        'kidney gene scores',
        'nephro gene score',
        'kidney gene database',
      ],
    },
    batch: {
      title: 'Batch Variant Processing | NC-Scorer',
      description:
        'Process up to 200 genetic variants simultaneously and export the scored results as CSV, TSV, JSON, or Excel.',
      keywords: ['batch processing', 'variant analysis', 'bulk scoring'],
    },
    methodology: {
      title: 'Methodology - Nephro Candidate Score | NC-Scorer',
      description:
        'Learn about the Nephro Candidate Score (NCS) algorithm and scoring methodology for genetic variant assessment in kidney disease.',
      keywords: [
        'scoring methodology',
        'NCS algorithm',
        'variant prioritization',
      ],
    },
    about: {
      title: 'About NC-Scorer | Kidney Genetics Tool',
      description:
        'NC-Scorer is developed by the Halbritter Lab for automated genetic variant assessment in chronic kidney disease research.',
      keywords: ['about', 'Halbritter Lab', 'kidney genetics research'],
    },
    gene: {
      // Subject comes from the :symbol route parameter.
      subjectParams: ['symbol'],
      subjectCase: 'upper',
      title: 'Gene Analysis | NC-Scorer',
      description:
        'Analysis of gene-level evidence for kidney disease, including inheritance patterns, associated phenotypes, and Nephro Gene Scores.',
      titleTemplate: '%s Gene Analysis | NC-Scorer',
      descriptionTemplate:
        'Comprehensive analysis of %s gene variants in kidney disease. View inheritance patterns, associated phenotypes, and variant scores.',
      keywords: ['gene analysis', 'kidney disease', 'genetic variants'],
    },
    variant: {
      // Subject comes from the :variantInput route parameter.
      subjectParams: ['variantInput'],
      title: 'Variant Analysis | NC-Scorer',
      description:
        'Detailed analysis of a genetic variant including Nephro Candidate Score, population frequency, and clinical significance.',
      titleTemplate: '%s Variant Analysis | NC-Scorer',
      descriptionTemplate:
        'Detailed analysis of genetic variant %s including Nephro Candidate Score, population frequency, and clinical significance.',
      keywords: [
        'variant analysis',
        'clinical significance',
        'population frequency',
      ],
    },
    scoring: {
      // Subject comes from the :variantInput route parameter.
      subjectParams: ['variantInput'],
      title: 'Nephro Candidate Score | NC-Scorer',
      description:
        'Combined Nephro Candidate Score for a candidate variant, built from gene, variant, and inheritance evidence.',
      titleTemplate: '%s Nephro Candidate Score | NC-Scorer',
      descriptionTemplate:
        'Nephro Candidate Score for %s, combining the Nephro Gene Score, Nephro Variant Score, and inheritance evidence.',
      keywords: [
        'nephro candidate score',
        'variant prioritization',
        'inheritance score',
      ],
    },
    notFound: {
      title: 'Page Not Found | NC-Scorer',
      description:
        'This NC-Scorer page does not exist. Use the navigation to search for a gene or score a candidate variant.',
      keywords: ['not found'],
      noindex: true,
    },
  },

  openGraph: {
    type: 'website',
    site_name: 'NC-Scorer',
    image: {
      width: 1200,
      height: 630,
      alt: 'NC-Scorer - Nephro Candidate Score Tool',
    },
  },

  twitter: {
    card: 'summary_large_image',
    creator: '@kidney_genetics',
    site: '@kidney_genetics',
  },

  jsonLd: {
    organization: {
      '@type': 'Organization',
      name: 'Halbritter Lab',
      url: 'https://halbritter-lab.com',
      logo: 'https://nc-scorer.kidney-genetics.org/img/logo.png',
      sameAs: [
        'https://github.com/halbritter-lab',
        'https://twitter.com/kidney_genetics',
      ],
    },
    webApplication: {
      '@type': 'WebApplication',
      name: 'NC-Scorer',
      applicationCategory: 'HealthApplication',
      operatingSystem: 'Any',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      featureList: [
        'Genetic variant scoring',
        'Batch processing',
        'Export functionality',
        'Gene search',
        'Variant annotation',
      ],
    },
  },
};

/**
 * Router record names mapped to SEO keys. `meta.seo` is the primary source;
 * this map keeps metadata correct for callers that only have a route name.
 */
export const ROUTE_NAME_SEO_KEYS = {
  SearchPage: 'home',
  GeneScoresTableView: 'genes',
  BatchView: 'batch',
  MethodologyPage: 'methodology',
  AboutPage: 'about',
  GeneView: 'gene',
  VariantView: 'variant',
  ScoringView: 'scoring',
  PageNotFound: 'notFound',
};

/** Route params can arrive as arrays for repeated/optional segments. */
function firstParamValue(value) {
  const candidate = Array.isArray(value) ? value[0] : value;
  return typeof candidate === 'string' && candidate.trim() !== ''
    ? candidate.trim()
    : '';
}

function resolveSubject(entry, params = {}) {
  for (const name of entry.subjectParams || []) {
    const value = firstParamValue(params[name]);
    if (value) {
      return entry.subjectCase === 'upper' ? value.toUpperCase() : value;
    }
  }
  return '';
}

/**
 * Resolve the SEO entry for a resolved route location.
 * @param {{name?: string|symbol, meta?: object, params?: object}} route Resolved route location.
 * @returns {{title: string, description: string, keywords: string[], noindex: boolean}} SEO entry.
 */
export function getRouteConfig(route = {}) {
  const key =
    route?.meta?.seo ||
    ROUTE_NAME_SEO_KEYS[route?.name] ||
    (route?.name ? 'notFound' : 'home');
  const entry = seoConfig.routes[key] || seoConfig.routes.home;
  const config = {
    title: entry.title,
    description: entry.description,
    keywords: entry.keywords || seoConfig.siteKeywords,
    noindex: Boolean(entry.noindex),
  };

  const subject = resolveSubject(entry, route?.params);
  if (subject) {
    if (entry.titleTemplate) {
      config.title = entry.titleTemplate.replaceAll('%s', subject);
    }
    if (entry.descriptionTemplate) {
      config.description = entry.descriptionTemplate.replaceAll('%s', subject);
    }
    config.keywords = [
      ...config.keywords,
      subject.toLowerCase(),
      `${subject.toLowerCase()} kidney disease`,
    ];
  }

  return config;
}

/**
 * Build the head payload for a resolved route.
 *
 * The canonical URL is built from `route.path`, not `route.fullPath`: query
 * strings and the in-page skip-link hash must not create duplicate canonicals.
 * @param {object} route Resolved route location.
 * @param {object} customMeta Per-page overrides (title/description/keywords/image).
 * @returns {{title: string, meta: object[], link: object[]}} Head payload for Unhead.
 */
export function generateMetaTags(route, customMeta = {}) {
  const config = getRouteConfig(route);
  const baseUrl = seoConfig.baseUrl;
  const canonicalPath = (route?.path || '/').split(/[?#]/)[0] || '/';
  const canonicalUrl = `${baseUrl}${canonicalPath}`;

  const title = customMeta.title || config.title;
  const description = customMeta.description || config.description;
  const keywords = customMeta.keywords || config.keywords || [];
  const image = `${baseUrl}${customMeta.image || seoConfig.defaultImage}`;
  const robots = config.noindex ? 'noindex, follow' : 'index, follow';

  return {
    title,
    meta: [
      // Basic meta tags
      { name: 'description', content: description },
      { name: 'keywords', content: keywords.join(', ') },
      { name: 'author', content: 'Halbritter Lab' },

      // Open Graph
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:type', content: seoConfig.openGraph.type },
      { property: 'og:url', content: canonicalUrl },
      { property: 'og:site_name', content: seoConfig.openGraph.site_name },
      { property: 'og:image', content: image },
      { property: 'og:image:width', content: seoConfig.openGraph.image.width },
      {
        property: 'og:image:height',
        content: seoConfig.openGraph.image.height,
      },
      { property: 'og:image:alt', content: seoConfig.openGraph.image.alt },
      { property: 'og:locale', content: seoConfig.locale },

      // Twitter Card
      { name: 'twitter:card', content: seoConfig.twitter.card },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: image },
      { name: 'twitter:site', content: seoConfig.twitter.site },
      { name: 'twitter:creator', content: seoConfig.twitter.creator },

      // Other
      { name: 'robots', content: robots },
      { name: 'googlebot', content: robots },
    ],
    link: [{ rel: 'canonical', href: canonicalUrl }],
  };
}
