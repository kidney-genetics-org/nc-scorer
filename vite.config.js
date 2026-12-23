// vite.config.js - Modernized ESM configuration
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import { visualizer } from 'rollup-plugin-visualizer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  variantLinkerBrowserPlugin,
  variantLinkerBrowserOptimizer,
} from './scripts/variant-linker-browser.js';
import {
  geneRouteEntriesPlugin,
  geneRoutePath,
  loadGeneSymbols,
} from './scripts/gene-pages.js';
import { docsDevServer } from './scripts/docs-dev-server.js';
import { vuetifyMotionPlugin } from './scripts/vuetify-motion.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Public, indexable application routes with a static path.
 *
 * GitHub Pages performs no SPA rewrite, so each one needs its own HTML entry
 * point (see the `spa-route-entries` plugin) and the sitemap must list exactly
 * these URLs.
 *
 * /symbols/:symbol is parameterised but bounded: every symbol is known ahead of
 * time, so `gene-route-entries` pre-renders one shim per gene and the sitemap
 * lists them too. /variant/:variantInput and /scoring/... take arbitrary user
 * input (any HGVS string or VCF-style coordinate), cannot be enumerated, and
 * stay out of both lists - they render through the 404.html fallback.
 */
const STATIC_ROUTES = ['/', '/genes', '/batch', '/about', '/methodology'];

// https://vitejs.dev/config/
export default defineConfig(async ({ mode }) => {
  // Dynamic import for the sitemap plugin (ESM module)
  const { default: VitePluginSitemap } = await import('vite-plugin-sitemap');

  // Read from the committed list only: the build makes no network request, so
  // an upstream outage cannot break a release. A missing or unusable list skips
  // pre-rendering with a warning instead of failing the build.
  const geneSymbols = loadGeneSymbols({ repoRoot: __dirname });
  const geneRoutes = geneSymbols.map(geneRoutePath);

  return {
    plugins: [
      vue(),
      docsDevServer(),
      variantLinkerBrowserPlugin(),
      vuetifyMotionPlugin(),
      vuetify({
        autoImport: true,
        // Disable Vuetify's built-in sass handling to avoid sass-embedded issues
        styles: false,
      }), // Enable Vuetify component auto-import
      // Bundle visualizer. Opt-in only: the 577 kB report used to be written
      // to dist/stats.html and was published to the live site.
      ...(process.env.BUNDLE_REPORT
        ? [
            visualizer({
              open: false,
              gzipSize: true,
              brotliSize: true,
              filename: 'dist/stats.html',
            }),
          ]
        : []),
      VitePluginSitemap({
        hostname: 'https://nc-scorer.kidney-genetics.org',
        lastmod: new Date(),
        changefreq: {
          '/': 'weekly',
          '/genes': 'weekly',
          '/batch': 'weekly',
          '*': 'monthly',
        },
        priority: {
          '/': 1.0,
          '/genes': 0.8,
          '/batch': 0.8,
          '*': 0.7,
        },
        // vite-plugin-sitemap has no `urls` option: the previous callback was
        // ignored and the plugin globbed dist/**/*.html instead, which produced
        // a sitemap of exactly "/" and "/stats".
        dynamicRoutes: [...STATIC_ROUTES, ...geneRoutes],
        // Routes come from dynamicRoutes alone. Globbing HTML files would also
        // pick up the per-route and per-gene entry points below and emit
        // duplicate URLs.
        extensions: [],
        exclude: ['/404', '/stats'],
        // public/robots.txt is the source of truth. The plugin's default
        // overwrote it in dist with an 82-byte stub.
        generateRobotsTxt: false,
      }),
      {
        name: 'copy-cname',
        writeBundle() {
          if (fs.existsSync('CNAME')) {
            fs.copyFileSync('CNAME', path.join('dist', 'CNAME'));
          }
        },
      },
      {
        name: 'spa-route-entries',
        // GitHub Pages serves /genes from genes.html and has no SPA rewrite,
        // so every static route needs its own copy of the built index.html.
        // Without them the deep links render (via 404.html) but answer HTTP 404.
        writeBundle(outputOptions) {
          const outDir = outputOptions.dir
            ? path.resolve(outputOptions.dir)
            : path.resolve(__dirname, 'dist');
          const indexPath = path.join(outDir, 'index.html');
          if (!fs.existsSync(indexPath)) return;
          const html = fs.readFileSync(indexPath);
          const entries = [
            ...STATIC_ROUTES.filter((route) => route !== '/').map((route) =>
              route.replace(/^\//, ''),
            ),
            // SPA fallback for parameterised routes and unknown URLs.
            '404',
          ];
          for (const entry of entries) {
            fs.writeFileSync(path.join(outDir, `${entry}.html`), html);
          }
        },
      },
      // One shim per gene symbol so /symbols/PKD1 answers HTTP 200 with its own
      // title and Open Graph tags. Must run after `spa-route-entries` only in
      // the sense that both read the built index.html; order is otherwise free.
      geneRouteEntriesPlugin({ symbols: geneSymbols }),
    ],
    css: {
      preprocessorOptions: {
        scss: {
          api: 'modern-compiler',
        },
      },
    },
    optimizeDeps: {
      rolldownOptions: {
        plugins: [variantLinkerBrowserOptimizer()],
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'), // Setup '@' alias to point to src directory
      },
    },
    base: '/', // Custom domain doesn't need subdirectory

    // Optimize build output for better caching
    build: {
      cssCodeSplit: true, // Split CSS by chunk for better caching
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('vuetify')) {
                return 'vuetify';
              }
              if (id.includes('variant-linker')) {
                return 'variant-linker';
              }
              if (
                id.includes('vue') ||
                id.includes('pinia') ||
                id.includes('@unhead')
              ) {
                return 'vue-core';
              }
            }
          },
          // Ensure asset names include content hash for better caching
          entryFileNames: 'assets/[name].[hash].js',
          chunkFileNames: 'assets/[name].[hash].js',
          assetFileNames: 'assets/[name].[hash].[ext]',
        },
      },
      // Configure chunk size warnings
      chunkSizeWarningLimit: 700, // KB
    },
    preview: {
      port: 4173,
      host: 'localhost',
      proxy: {
        '/ensembl/': {
          target: 'https://rest.ensembl.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ensembl/, ''),
        },
        '/ensembl_grch37/': {
          target: 'https://grch37.rest.ensembl.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ensembl_grch37/, ''),
        },
      },
    },
    server: {
      watch: {
        ignored: [
          '**/.impeccable/**',
          `${__dirname.replaceAll('\\', '/')}/.worktrees/**`,
          '**/docs/.vitepress/{dist,cache,temp}/**',
        ],
      },
      proxy: {
        '/ensembl/': {
          target: 'https://rest.ensembl.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ensembl/, ''),
          configure: (proxy) => {
            proxy.on('error', (err) => {
              console.log('proxy error', err);
            });
            proxy.on('proxyReq', (_proxyReq, req) => {
              console.log(
                'Sending Request to the Target:',
                req.method,
                req.url,
              );
            });
            proxy.on('proxyRes', (proxyRes, req) => {
              console.log(
                'Received Response from the Target:',
                proxyRes.statusCode,
                req.url,
              );
            });
          },
        },
        '/ensembl_grch37/': {
          target: 'https://grch37.rest.ensembl.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ensembl_grch37/, ''),
          configure: (proxy) => {
            proxy.on('error', (err) => {
              console.log('GRCh37 proxy error', err);
            });
            proxy.on('proxyReq', (_proxyReq, req) => {
              console.log(
                'Sending GRCh37 Request to the Target:',
                req.method,
                req.url,
              );
            });
            proxy.on('proxyRes', (proxyRes, req) => {
              console.log(
                'Received GRCh37 Response from the Target:',
                proxyRes.statusCode,
                req.url,
              );
            });
          },
        },
      },
    },
    define: {
      // Make process.env properties specifically available without clobbering third-party libraries
      'process.env.NODE_ENV': JSON.stringify(mode),
      'process.env.BASE_URL': JSON.stringify('/'),
    },
  };
});
