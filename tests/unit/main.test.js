import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';

const bootstrap = vi.hoisted(() => ({
  readiness: null,
  resolveReady: null,
  rejectReady: null,
  app: null,
}));

vi.mock('@/router', async () => {
  const { createMemoryHistory, createRouter } = await import('vue-router');
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      {
        path: '/symbols/:symbol',
        name: 'GeneView',
        component: { template: '<div />' },
      },
      {
        // Stands in for a route whose content-hashed chunk was replaced by a
        // deploy while this tab stayed open.
        path: '/stale-chunk',
        name: 'StaleChunk',
        component: () =>
          Promise.reject(
            new Error(
              'Failed to fetch dynamically imported module: /assets/BatchView.OLDHASH.js',
            ),
          ),
      },
      {
        // Vite reports the failed import before the router sees it.
        path: '/stale-preload',
        component: () => {
          const event = new window.Event('vite:preloadError', {
            cancelable: true,
          });
          event.payload = new Error(
            'Failed to fetch dynamically imported module: /assets/Batch.OLD.js',
          );
          window.dispatchEvent(event);
          return Promise.reject(event.payload);
        },
      },
    ],
  });
  router.isReady = () => bootstrap.readiness;
  return {
    default: router,
    prefetchMainRoutes: () => bootstrap.prefetch(),
  };
});

vi.mock('@/App.vue', async () => {
  const { getCurrentInstance, h } = await import('vue');
  const { defineStore } = await import('pinia');
  const { useTheme } = await import('vuetify');
  const { useRouter } = await import('vue-router');
  const { useHead } = await import('@unhead/vue');
  const { useUiStore } = await import('@/stores/uiStore');
  const useCounter = defineStore('bootstrap-counter', {
    state: () => ({ count: 0 }),
  });
  return {
    default: {
      setup() {
        bootstrap.app = getCurrentInstance().appContext.app;
        const counter = useCounter();
        const theme = useTheme();
        const router = useRouter();
        const uiStore = useUiStore();
        useHead({ title: 'Bootstrapped NC-Scorer' });
        return () =>
          h('main', { 'data-primary': theme.current.value.colors.primary }, [
            uiStore.notification.visible
              ? h('p', { role: 'alert' }, uiStore.notification.message)
              : null,
            h(
              'a',
              {
                href: router.resolve({
                  name: 'GeneView',
                  params: { symbol: 'PKD1' },
                }).href,
              },
              'Gene details',
            ),
            h(
              'button',
              {
                onClick: () => {
                  counter.count += 1;
                },
              },
              `Count ${counter.count}`,
            ),
          ]);
      },
    },
  };
});

let observers;

beforeEach(() => {
  vi.resetModules();
  bootstrap.app = null;
  bootstrap.prefetch = async () => {};
  bootstrap.readiness = new Promise((resolve, reject) => {
    bootstrap.resolveReady = resolve;
    bootstrap.rejectReady = reject;
  });
  document.body.innerHTML = '<div id="app"></div>';
  document.title = '';
  window.sessionStorage.clear();
  observers = [];
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      constructor(callback) {
        this.callback = callback;
        observers.push(this);
      }
      observe(options) {
        this.options = options;
      }
    },
  );
});

afterEach(() => {
  bootstrap.app?.unmount();
  document.body.innerHTML = '';
  document.head
    .querySelectorAll('[id^="vuetify"]')
    .forEach((node) => node.remove());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// This suite loads the real application plugins after each module reset.
// Coverage instrumentation can exceed the default timeout on a busy CI worker.
describe('application bootstrap', { timeout: 20000 }, () => {
  it('mounts a usable shell and shows recovery guidance when the initial route fails', async () => {
    vi.stubEnv('DEV', false);
    await import('@/main.js');
    bootstrap.rejectReady(
      new Error('Failed to fetch dynamically imported module'),
    );
    await flushPromises();

    expect(document.querySelector('main')).not.toBeNull();
    expect(document.querySelector('[role="alert"]').textContent).toBe(
      'This page could not load. Refresh the page or choose another page from the navigation.',
    );
    expect(document.querySelector('a').getAttribute('href')).toBe(
      '/symbols/PKD1',
    );
    document.querySelector('button').click();
    await flushPromises();
    expect(document.querySelector('button').textContent).toBe('Count 1');
  });

  it('waits for the initial route before mounting and installs working application plugins', async () => {
    vi.stubEnv('DEV', false);
    await import('@/main.js');
    await flushPromises();
    expect(document.querySelector('#app').children).toHaveLength(0);
    expect(bootstrap.app).toBeNull();

    bootstrap.resolveReady();
    await flushPromises();
    expect(document.querySelector('main').dataset.primary).toBe('#a0ddd0');
    expect(document.querySelector('a').getAttribute('href')).toBe(
      '/symbols/PKD1',
    );
    document.querySelector('button').click();
    await flushPromises();
    expect(document.querySelector('button').textContent).toBe('Count 1');
    await vi.waitFor(() =>
      expect(document.title).toBe('Bootstrapped NC-Scorer'),
    );
    expect(observers).toEqual([]);
  });

  it('records development LCP and input-delay observations without requiring the route to mount', async () => {
    vi.stubEnv('DEV', true);
    await import('@/main.js');
    expect(document.querySelector('main')).toBeNull();
    const { logService } = await import('@/services/logService');
    logService.clear();
    const cleared = expect.stringMatching(/^Cleared \d+ log entries$/);
    const messages = () =>
      logService.entries.value.map((entry) => entry.displayMessage);

    const lcp = observers.find(
      (observer) => observer.options.type === 'largest-contentful-paint',
    );
    const fid = observers.find(
      (observer) => observer.options.type === 'first-input',
    );
    expect(lcp.options.buffered).toBe(true);
    expect(fid.options.buffered).toBe(true);
    lcp.callback({ getEntries: () => [] });
    fid.callback({ getEntries: () => [] });
    expect(messages()).toEqual([cleared]);

    lcp.callback({
      getEntries: () => [
        { startTime: 120, element: { tagName: 'H1' } },
        { startTime: 150 },
        { startTime: 180, element: {} },
      ],
    });
    fid.callback({
      getEntries: () => [{ startTime: 200, processingStart: 206.7 }],
    });
    expect(messages()).toEqual([
      cleared,
      'LCP: 120ms - H1',
      'LCP: 150ms - unknown element',
      'LCP: 180ms - unknown element',
      'FID: 7ms',
    ]);

    bootstrap.resolveReady();
    await flushPromises();
    expect(document.querySelector('main')).not.toBeNull();
  });
});

// Regression: a deploy replaces the hashed chunks, so a tab opened before it
// asks for a chunk that 404s. main.js caught only the initial route and had no
// router.onError, so clicking a nav link left the page unchanged with nothing
// but a console error.
describe('stale chunk recovery', { timeout: 20000 }, () => {
  // tests/setup.js installs a vi.fn()-backed Storage mock, and this file calls
  // vi.restoreAllMocks() between tests, which strips those implementations.
  // Use a plain in-memory Storage so the reload guard behaves like a browser's.
  beforeEach(() => {
    const store = new Map();
    window.sessionStorage = {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
      clear: () => store.clear(),
      get length() {
        return store.size;
      },
      key: (index) => [...store.keys()][index] ?? null,
    };
    expect(window.sessionStorage.getItem('nc-scorer:chunk-reload')).toBeNull();
  });

  async function bootApplication() {
    vi.stubEnv('DEV', false);
    await import('@/main.js');
    bootstrap.resolveReady();
    await flushPromises();
    const { default: router } = await import('@/router');
    return router;
  }

  it('reloads once onto the target route when a chunk fails to load', async () => {
    const router = await bootApplication();
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => {});

    await router.push('/stale-chunk').catch(() => {});
    await flushPromises();

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/stale-chunk');
    // The guard records the attempt so the reload cannot loop.
    expect(window.sessionStorage.getItem('nc-scorer:chunk-reload')).toBe(
      '/stale-chunk',
    );
  });

  it('reloads onto the clicked route when Vite reports the failure first', async () => {
    const router = await bootApplication();
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => {});

    await router.push('/stale-preload?tab=2').catch(() => {});
    await flushPromises();

    expect(assign.mock.calls).toEqual([['/stale-preload?tab=2']]);
  });

  it('does not reload again when Vite reports the same route after a reload', async () => {
    const router = await bootApplication();
    window.sessionStorage.setItem('nc-scorer:chunk-reload', '/stale-preload');
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => {});

    await router.push('/stale-preload').catch(() => {});
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('shows a notification instead of looping when the reload did not help', async () => {
    const router = await bootApplication();
    // Set after boot: the initial navigation clears the guard (see below).
    window.sessionStorage.setItem('nc-scorer:chunk-reload', '/stale-chunk');
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => {});

    await router.push('/stale-chunk').catch(() => {});
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]').textContent).toBe(
      'This page could not load. Refresh the page or choose another page from the navigation.',
    );
  });

  it('clears the reload guard once a navigation succeeds', async () => {
    const router = await bootApplication();
    window.sessionStorage.setItem('nc-scorer:chunk-reload', '/stale-chunk');

    await router.push('/symbols/PKD1');
    await flushPromises();

    expect(window.sessionStorage.getItem('nc-scorer:chunk-reload')).toBeNull();
  });

  it('notifies rather than reloading for an error that is not a missing chunk', async () => {
    const router = await bootApplication();
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => {});

    router.onError.length; // the handler registered by main.js is already active
    await router
      .push({
        path: '/symbols/PKD1',
        force: true,
      })
      .catch(() => {});
    // Drive the router's own error channel with a non-chunk failure.
    const guard = router.beforeEach(() => {
      throw new Error('boom');
    });
    await router.push('/stale-chunk').catch(() => {});
    await flushPromises();
    guard();

    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]').textContent).toBe(
      'This page could not load. Refresh the page or choose another page from the navigation.',
    );
  });

  it('recovers from a Vite module preload failure after boot', async () => {
    await bootApplication();
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => {});

    const event = new window.Event('vite:preloadError', { cancelable: true });
    event.payload = new Error('Unable to preload CSS for /assets/batch.OLD.js');
    window.dispatchEvent(event);
    await flushPromises();

    // Not a dynamic-import message, so no reload: the user is told instead.
    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('stays silent when a background prefetch fails', async () => {
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => {});
    const listen = vi.spyOn(window, 'addEventListener');
    let prefetched = false;
    bootstrap.prefetch = async () => {
      prefetched = true;
      const event = new window.Event('vite:preloadError', { cancelable: true });
      event.payload = new Error(
        'Failed to fetch dynamically imported module: /assets/Batch.OLD.js',
      );
      // Call this instance's handler: instances of earlier tests still listen.
      listen.mock.calls.findLast(([type]) => type === event.type)[1](event);
      throw event.payload;
    };
    await import('@/main.js');
    bootstrap.resolveReady();
    await vi.waitFor(() => expect(prefetched).toBe(true));
    await flushPromises();
    expect(assign).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
});
