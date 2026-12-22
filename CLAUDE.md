# CLAUDE.md

Operational guidance for Claude Code working on `nc-scorer`.

Read [AGENTS.md](AGENTS.md) first: it holds the shared invariants, the skill
index and the verification gates that apply to every agent working here.

## Quick Commands

- `npm run dev` - Start Vite development server with Ensembl API proxies
- `npm run validate` - Run all verification checks (`lint` + `typecheck` + `test:run` + `build`)
- `npm run test` - Run Vitest in watch mode
- `npm run test:run` - Execute complete Vitest suite once
- `npm run test:coverage` - Generate v8 coverage report
- `npm run typecheck` - Run `vue-tsc --noEmit`
- `npm run lint` - Run ESLint over `src/`, `scripts/`, `tests/` and root config (`npm run lint:fix` to auto-fix)
- `npm run format:check` - Check Prettier formatting (`npm run format` to rewrite)
- `npm run build` - Build production app (`build:app`) and docs (`build:docs`)
- `npm run commit` - Create conventional commit with Commitizen

## Key Architectural Invariants

- **Vue 3.5 Composition API**: Use `<script setup>` or standard composition API. Do not mutate `window` globals directly.
- **Ensembl API Proxies**: Development server proxies `/ensembl/` and `/ensembl_grch37/` to Ensembl REST. Keep proxies active to prevent CORS issues.
- **Vuetify Auto-Import**: Component auto-import is handled by `vite-plugin-vuetify` in build and registered in `tests/utils/testUtils.js` for testing.
- **Nephro Candidate Score (NCS)**: Formula is `(Gene × 4) + (Variant × 4) + (Inheritance × 2)` on range `[0, 10]`. When segregation is expected but omitted, multiply **only the inheritance component** by $0.8$ before applying its weight of 2; the gene and variant components are untouched. Segregation is entered as a p-value, so a lower value means stronger evidence.
- **API Caching**: Use `useApiCache()` for API responses; it is backed by `sessionStorage` and respects user preferences. `coordinateCache` (`src/services/coordinateCache.js`) is a separate cache backed by `localStorage`, so it survives across sessions - caching is not sessionStorage-only.

## Commit Format

Enforce Conventional Commits (`type(scope): description`):

- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`.
- Do not mention Claude as author in commits.
