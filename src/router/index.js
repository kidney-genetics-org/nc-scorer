// src/router/index.js
import { createRouter, createWebHistory } from 'vue-router';

// Performance-optimized lazy loading with named chunks for better caching
// This pattern helps Vite correctly bundle and cache route components

const SearchPage = () =>
  import(/* webpackChunkName: "search" */ '@/views/SearchPage.vue');
const GeneView = () =>
  import(/* webpackChunkName: "gene" */ '@/views/GeneView.vue');
const PageNotFound = () =>
  import(/* webpackChunkName: "404" */ '@/views/PageNotFound.vue');
const VariantView = () =>
  import(/* webpackChunkName: "variant" */ '@/views/VariantView.vue');
const ScoringView = () =>
  import(/* webpackChunkName: "scoring" */ '@/views/ScoringView.vue');
const GeneScoresTableView = () =>
  import(
    /* webpackChunkName: "gene-scores" */ '@/views/GeneScoresTableView.vue'
  );
const BatchView = () =>
  import(/* webpackChunkName: "batch" */ '@/views/BatchView.vue');

/** Download the pages linked from the app bar before they are opened. */
export const prefetchMainRoutes = () =>
  Promise.all([SearchPage(), GeneScoresTableView(), BatchView()]);

const routes = [
  {
    path: '/',
    name: 'SearchPage',
    component: SearchPage,
    meta: { seo: 'home' },
  },
  {
    path: '/symbols/:symbol',
    name: 'GeneView',
    component: GeneView,
    props: true,
    meta: { seo: 'gene' },
  },
  {
    path: '/variant/:variantInput/:assembly?',
    name: 'VariantView',
    component: VariantView,
    props: true,
    meta: { seo: 'variant' },
  },
  {
    path: '/scoring/:variantInput/:inheritance?/:segregation?/:variantInput2?/:assembly?',
    alias:
      '/score/:variantInput/:inheritance?/:segregation?/:variantInput2?/:assembly?',
    name: 'ScoringView',
    component: ScoringView,
    props: true,
    meta: { seo: 'scoring' },
  },
  {
    path: '/genes',
    name: 'GeneScoresTableView',
    component: GeneScoresTableView,
    meta: { seo: 'genes' },
  },
  {
    path: '/batch',
    name: 'BatchView',
    component: BatchView,
    meta: { seo: 'batch' },
  },
  {
    path: '/about',
    name: 'AboutPage',
    component: () => import('@/views/AboutPage.vue'),
    meta: { seo: 'about' },
  },
  {
    path: '/methodology',
    name: 'MethodologyPage',
    component: () => import('@/views/MethodologyPage.vue'),
    meta: { seo: 'methodology' },
  },
  {
    path: '/:catchAll(.*)',
    name: 'PageNotFound',
    component: PageNotFound,
    meta: { seo: 'notFound' },
  },
];

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  // Add performance monitoring and scroll behavior
  scrollBehavior(to, from, savedPosition) {
    // If there's a saved position, use it
    if (savedPosition) {
      return savedPosition;
    }
    // If there's a hash, scroll to it
    if (to.hash) {
      return { el: to.hash, behavior: 'smooth' };
    }
    // Start at the top at once: an animated scroll moves the new page
    return { top: 0 };
  },
});

export default router;
