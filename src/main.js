// src/main.js
import { createApp } from 'vue';
import App from './App.vue';
import router, { prefetchMainRoutes } from './router';
import { createPinia } from 'pinia';
import { createHead } from '@unhead/vue/client';
import { useUiStore } from '@/stores/uiStore';

// Vuetify - Manual style imports to avoid sass-embedded dependency issues
import 'vuetify/styles';

// Shared touch target sizing
import '@/assets/css/font-optimization.css';
import { createVuetify } from 'vuetify';
import { iconConfig } from '@/config/iconConfig';

// Import the theme configuration
import themeConfig from '@/config/themeConfig.json';

// Custom styles for the guided tour are loaded only when needed via the useTour composable

// Configurable performance settings
const ENABLE_PERFORMANCE_HINTS = true;

// Create Vuetify instance with tree-shaking enabled via vite-plugin-vuetify
const vuetify = createVuetify({
  icons: iconConfig,
  theme: {
    defaultTheme: themeConfig.defaultTheme,
    themes: {
      dark: {
        colors: {
          background: '#101b1a',
          surface: '#192725',
          primary: '#a0ddd0',
          'primary-darken-1': '#6daf9f',
          'on-surface': '#e2efeb',
          'on-surface-variant': '#afc5bf',
          secondary: '#00695C',
        },
      },
      light: {
        colors: {
          background: '#f5f8f7',
          surface: '#ffffff',
          primary: '#006b5e',
          'primary-darken-1': '#005247',
          'on-surface': '#193b36',
          'on-surface-variant': '#526963',
          secondary: '#00695C',
        },
      },
    },
  },
});

// Create Pinia instance
const pinia = createPinia();

// Create head instance for SEO
const head = createHead();

// Create and mount the app
const app = createApp(App);

// Register plugins
app.use(vuetify);
app.use(router);
app.use(pinia);
app.use(head);

// A deploy replaces the content-hashed chunks, so a tab that was opened before
// it asks for a chunk that now 404s. Vue Router swallows the rejection, which
// left navigation dead with nothing but a console error.
const CHUNK_RELOAD_KEY = 'nc-scorer:chunk-reload';
const LOAD_FAILURE_MESSAGE =
  'This page could not load. Refresh the page or choose another page from the navigation.';

/**
 * Narrow a thrown value to something whose `message`/`name` can be read.
 *
 * Rejections reach this module as `unknown`: the router rejects with an Error,
 * while a preload handler can reject with a plain object or a string.
 * @param {unknown} value Thrown value.
 * @returns {value is {message?: unknown, name?: unknown}} True for any object.
 */
function isErrorLike(value) {
  return typeof value === 'object' && value !== null;
}

/**
 * Identify a failed dynamic import of an application chunk.
 * @param {unknown} error Error thrown by the router or by a module preload.
 * @returns {boolean} True when the failure is a missing/stale chunk.
 */
function isChunkLoadError(error) {
  const detail = isErrorLike(error) ? error : null;
  const message = String(detail?.message ?? error ?? '');
  return (
    /dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /ChunkLoadError/i.test(String(detail?.name ?? ''))
  );
}

function readReloadGuard() {
  try {
    return window.sessionStorage.getItem(CHUNK_RELOAD_KEY);
  } catch {
    // Storage can be denied; treat it as "already tried" so we never loop.
    return 'storage-unavailable';
  }
}

function writeReloadGuard(value) {
  try {
    if (value === null) window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    else window.sessionStorage.setItem(CHUNK_RELOAD_KEY, value);
  } catch {
    // Nothing to do: the guard above already fails closed.
  }
}

let reloading = false;

function notifyLoadFailure() {
  useUiStore(pinia).notifyError(LOAD_FAILURE_MESSAGE);
}

/**
 * Reload once onto the requested path so the browser fetches the new manifest.
 * A second failure for the same path shows a message instead of looping.
 * @param {unknown} error The load failure.
 * @param {string} targetPath Path the user was trying to reach.
 * @returns {boolean} True when a reload was triggered.
 */
function recoverFromChunkError(error, targetPath) {
  // A reload is already in flight; a failed navigation can report more than
  // once, and the user should not be interrupted on the way out.
  if (reloading) return true;
  if (!isChunkLoadError(error)) return false;
  // A second failure for the same path means the chunk is really gone, not
  // stale: stop here rather than reloading forever.
  if (readReloadGuard() === targetPath) return false;
  writeReloadGuard(targetPath);
  try {
    window.location.assign(targetPath);
    reloading = true;
    return true;
  } catch {
    return false;
  }
}

// Reloading before the shell is mounted cannot help: the document was just
// fetched, so its chunk map is already current and a missing chunk stays
// missing. Only in-tab navigations after boot can be hitting a stale manifest.
let mounted = false;
let prefetching = false;

// Vite reports a stale chunk before the router does, and its event does not
// say which route was being opened.
let pendingTarget = null;
router.beforeEach((to) => {
  pendingTarget = to.fullPath;
});

router.onError((error, to) => {
  if (pendingTarget === to?.fullPath) pendingTarget = null;
  const target = to?.fullPath || window.location.pathname;
  if (mounted && recoverFromChunkError(error, target)) return;
  notifyLoadFailure();
});

// A completed navigation proves the chunks for this deploy are reachable.
router.afterEach((to) => {
  writeReloadGuard(null);
  // A superseded navigation also ends here; keep the newer one's target.
  if (pendingTarget === to.fullPath) pendingTarget = null;
});

// Vite raises this when a <link rel="modulepreload"> for a replaced chunk 404s.
window.addEventListener('vite:preloadError', (event) => {
  // A failed background prefetch is not the user's problem; their click retries it.
  if (prefetching) return;
  event.preventDefault?.();
  if (!mounted) return;
  const target =
    pendingTarget ?? window.location.pathname + window.location.search;
  if (!recoverFromChunkError(event.payload, target)) notifyLoadFailure();
});

// Anything that escapes a component still has to reach the user instead of
// leaving the page silently stuck.
app.config.errorHandler = (error) => {
  console.error('[nc-scorer] Unhandled application error', error);
  if (mounted && recoverFromChunkError(error, window.location.pathname)) return;
  notifyLoadFailure();
};

// Resolve the initial route before showing the shell so the footer does not
// jump out of the viewport when the first lazy page arrives.
router
  .isReady()
  .catch(() => {
    notifyLoadFailure();
  })
  .then(() => {
    app.mount('#app');
    mounted = true;
    // Load the other app bar pages while idle, so a first click shows them at once.
    const idle = window.requestIdleCallback ?? window.setTimeout;
    idle(async () => {
      prefetching = true;
      await prefetchMainRoutes().catch(() => {});
      prefetching = false;
    });
  });

// Performance monitoring (only in development)
if (import.meta.env.DEV && ENABLE_PERFORMANCE_HINTS) {
  // Import logService directly to avoid circular import issues
  const { logService } = await import('./services/logService');

  // Monitor for Largest Contentful Paint
  new PerformanceObserver((entryList) => {
    for (const entry of entryList.getEntries()) {
      // The observer is filtered to this entry type, which carries `element`.
      const lcp = /** @type {LargestContentfulPaint} */ (entry);
      logService.debug(
        `LCP: ${lcp.startTime}ms - ${lcp.element?.tagName || 'unknown element'}`,
      );
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true });

  // Monitor for First Input Delay
  new PerformanceObserver((entryList) => {
    for (const entry of entryList.getEntries()) {
      // The observer is filtered to first-input entries, which carry timings.
      const timing = /** @type {PerformanceEventTiming} */ (entry);
      const delay = timing.processingStart - timing.startTime;
      logService.debug(`FID: ${Math.round(delay)}ms`);
    }
  }).observe({ type: 'first-input', buffered: true });
}
