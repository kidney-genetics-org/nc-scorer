# Architecture

NC-Scorer is built with Vue 3, Vuetify 4, and Vite, following modern web development best practices.

## Technology Stack

- **Frontend Framework**: Vue 3 with Composition API
- **UI Library**: Vuetify 4 (Material Design)
- **Build Tool**: Vite
- **State Management**: Pinia
- **HTTP Client**: Axios
- **Routing**: Vue Router

## Directory Structure

### `/src/api/`

API service modules with built-in caching:

- `geneApi.js` - Gene lookup and HGNC data
- `variantApi.js` - Variant annotation services
- `referenceApi.js` - Reference allele check against the chosen assembly

### `/src/components/`

Reusable Vue components:

- Layout: `AppBar`, `FooterBar`, `ContentContainer`
- Domain: `GeneCard`, `VariantCard`, `CombinedScoreCard`
- Search: `GeneSearch`, `VariantSearch`

### `/src/views/`

Page components mapped to routes:

- `SearchPage` - Main search interface
- `GeneView` - Gene details and variants
- `VariantView` - Single variant analysis
- `BatchView` - Batch processing

### `/src/composables/`

Shared composition functions:

- `useApiCache` - Caching with sessionStorage
- `useNotifications` - Toast notifications
- `useRetryState` - API retry tracking

### `/src/stores/`

Pinia state management:

- `settingsStore` - Persistent user preferences
- `uiStore` - Transient UI state

### `/src/config/`

JSON-based configuration:

- Scoring formulas
- UI configurations
- API endpoints

## Key Patterns

### API Integration

```javascript
// Retry with exponential backoff
const data = await retryWithBackoff(async () => {
  return await axios.get(url);
});

// Client-side caching
const { getCachedItem, setCachedItem } = useApiCache();
```

### State Management

```javascript
// Settings (persistent)
const settings = useSettingsStore();
settings.darkMode = true;

// UI state (transient)
const ui = useUIStore();
ui.notify('Success!');
```

### Configuration-Driven

- UI elements configured via JSON
- Scoring algorithms in configuration files
- Easy customization without code changes

## Performance

- **Code Splitting**: Dynamic imports for routes
- **Caching**: SessionStorage with TTL
- **Bundle Optimization**: Separate chunks for vendor libraries
- **Asset Optimization**: Content-hash naming

## Static Hosting and Pre-rendered Routes

The app ships to GitHub Pages as a static artifact. Pages performs no SPA
rewrite, so a URL only answers HTTP 200 when a matching file exists; everything
else falls back to `404.html`, which renders correctly but reports 404 and is
dropped by search indexes and link checkers.

Two Vite plugins in `vite.config.js` close that gap:

- **`spa-route-entries`** copies the built `index.html` to `genes.html`,
  `batch.html`, `about.html`, `methodology.html` and `404.html`.
- **`gene-route-entries`** (`scripts/gene-pages.js`) writes one
  `symbols/<SYMBOL>.html` per gene. `/symbols/:symbol` is parameterised but
  bounded: the upstream `gene_info_summary.json` names every symbol, so all of
  them can be emitted.

Each gene file is a minimal shim, not a copy of `index.html`: it carries the
per-gene `<title>`, description, canonical and Open Graph/Twitter tags rendered
by the same `generateMetaTags()` the running app uses
(`src/config/seo.config.js`), plus the hashed bundle tags lifted straight out of
the built `index.html`. The pre-rendered head therefore matches the hydrated
head, and a crawler that does not run JavaScript sees the gene's own title.

Gene symbols are case-sensitive on Pages (`C9orf72` is not `C9ORF72`), so the
committed list preserves upstream case exactly.

### The gene symbol list

`scripts/data/gene-symbols.txt` holds the symbols, one per line, and is
committed. The build reads it from disk and **never** makes a network request,
so an upstream GitHub outage cannot break a release. Refresh it with:

```sh
npm run update:gene-symbols
```

If the list is missing, unreadable or empty, pre-rendering is skipped with a
warning and the build still succeeds - the gene pages simply fall back to
`404.html` again until the list is restored.

### What stays a 404

`/variant/:variantInput/:assembly?` and `/scoring/:variantInput/...` accept
arbitrary user input (any HGVS string or VCF-style coordinate). That set is
unbounded, so those routes cannot be pre-rendered. They keep rendering through
`404.html` and are deliberately excluded from `sitemap.xml`, along with `/stats`
and the per-route entry files themselves.
