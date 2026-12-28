import { seoConfig } from '@/config/seo.config';

export function generateOrganizationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${seoConfig.baseUrl}/#organization`,
    name: 'Halbritter Lab',
    url: 'https://halbritter-lab.com',
    logo: {
      '@type': 'ImageObject',
      url: `${seoConfig.baseUrl}/img/logo.png`,
      width: 192,
      height: 192,
    },
    sameAs: seoConfig.jsonLd.organization.sameAs,
    memberOf: {
      '@type': 'Organization',
      name: 'Leipzig University Medical Center',
    },
  };
}

export function generateWebApplicationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': `${seoConfig.baseUrl}/#webapp`,
    name: seoConfig.siteName,
    url: seoConfig.baseUrl,
    description: seoConfig.siteDescription,
    applicationCategory: 'HealthApplication',
    applicationSubCategory: 'MedicalCalculator',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript enabled',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
    featureList: seoConfig.jsonLd.webApplication.featureList,
    image: `${seoConfig.baseUrl}${seoConfig.defaultImage}`,
    creator: {
      '@id': `${seoConfig.baseUrl}/#organization`,
    },
    maintainer: {
      '@id': `${seoConfig.baseUrl}/#organization`,
    },
  };
}

export function generateSearchActionSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${seoConfig.baseUrl}/#website`,
    url: seoConfig.baseUrl,
    name: seoConfig.siteName,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${seoConfig.baseUrl}/symbols/{search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function combineSchemas(...schemas) {
  return schemas.filter(Boolean);
}
