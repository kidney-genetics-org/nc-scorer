// eslint.config.js
import globals from 'globals';
import pluginJs from '@eslint/js';
import pluginVue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';
import eslintConfigPrettier from 'eslint-config-prettier';

/**
 * Globals Vitest injects when `test.globals` is enabled (see vitest.config.js).
 * The `globals` package does not ship a Vitest set.
 */
const vitestGlobals = {
  suite: 'readonly',
  test: 'readonly',
  describe: 'readonly',
  it: 'readonly',
  expect: 'readonly',
  assert: 'readonly',
  vi: 'readonly',
  beforeAll: 'readonly',
  afterAll: 'readonly',
  beforeEach: 'readonly',
  afterEach: 'readonly',
  onTestFinished: 'readonly',
  onTestFailed: 'readonly',
};

export default [
  // Global ignores
  {
    ignores: [
      'dist/',
      '**/node_modules/',
      // Local tooling state: gitignored, but flat config does not read
      // .gitignore, so `eslint .` would otherwise lint agent worktrees.
      '.claude/',
      '.worktrees/',
      '.husky/',
      'coverage/',
      'docs/.vitepress/cache/',
      'docs/.vitepress/dist/',
    ],
  },

  // Base ESLint Recommended Rules applied globally initially
  pluginJs.configs.recommended,

  // Application, build scripts and root-level configuration
  {
    files: ['src/**/*.js', 'src/**/*.vue', 'scripts/**/*.js', '*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2022,
      },
    },
  },

  // Tests run in happy-dom with Node APIs and Vitest globals available.
  {
    files: ['tests/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2022,
        ...vitestGlobals,
      },
    },
  },

  // CommonJS tooling configuration (commitlint).
  {
    files: ['**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
        ...globals.commonjs,
      },
    },
  },

  // Vue Specific Configurations
  // This spread applies Vue's recommended rules object(s)
  ...pluginVue.configs['flat/essential'],

  // This object applies Vue specific parser settings and rule overrides
  {
    files: ['src/**/*.vue'],
    languageOptions: {
      parser: vueParser, // MUST use vue-eslint-parser for .vue files
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      vue: pluginVue,
    },
    rules: {
      'vue/multi-word-component-names': 'off',
    },
  },

  // Prettier Config (Disables conflicting rules) - Final Object
  eslintConfigPrettier,
];
