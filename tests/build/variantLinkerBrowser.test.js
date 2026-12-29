import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import {
  transformVariantLinkerApi,
  transformVariantLinkerRequestContext,
  transformVariantLinkerGunzip,
  variantLinkerBrowserPlugin,
  variantLinkerBrowserOptimizer,
} from '../../scripts/variant-linker-browser.js';

const require = createRequire(import.meta.url);
const apiFilename = require.resolve('variant-linker/src/apiHelper.js');
const requestContextFilename =
  require.resolve('variant-linker/src/api/requestContext.js');
const gunzipFilename =
  require.resolve('variant-linker/src/utils/gunzipStream.js');
const upstreamApi = readFileSync(apiFilename, 'utf8');
const upstreamRequestContext = readFileSync(requestContextFilename, 'utf8');
const upstreamGunzip = readFileSync(gunzipFilename, 'utf8');

function loadRequestContext(code) {
  const context = {
    module: { exports: {} },
    URL,
    setTimeout,
    clearTimeout,
    Date,
    Object,
    Number,
    Boolean,
    String,
    JSON,
    require(name) {
      if (name === '../configHelper')
        return require('variant-linker/src/configHelper.js');
      if (name === '../../config/apiConfig.json')
        return require('variant-linker/config/apiConfig.json');
      if (name === '../cache') return { createRunCacheManager: () => null };
      throw new Error(`Unexpected dependency: ${name}`);
    },
  };
  runInNewContext(code, context);
  return context.module.exports;
}

function loadApi(apiCode, requestContextCode) {
  const requests = [];
  const axiosClient = {
    async get(url) {
      requests.push(url);
      return { status: 200, data: { url } };
    },
    async post(url) {
      requests.push(url);
      return { status: 200, data: { url } };
    },
    isCancel: () => false,
  };
  const requestContextExports = loadRequestContext(requestContextCode);
  const context = {
    module: { exports: {} },
    URLSearchParams,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    Set,
    Map,
    Math,
    JSON,
    require(name) {
      if (name === 'axios')
        return {
          default: axiosClient,
          ...axiosClient,
        };
      if (name === 'debug') return () => () => {};
      if (name === './cache')
        return {
          getCache() {},
          setCache() {},
          getCacheAsync: async () => null,
        };
      if (name === '../config/apiConfig.json')
        return require('variant-linker/config/apiConfig.json');
      if (name === './api/requestContext') return requestContextExports;
      if (name === './api/originScheduler')
        return require('variant-linker/src/api/originScheduler.js');
      throw new Error(`Unexpected dependency: ${name}`);
    },
  };
  runInNewContext(apiCode, context);
  return { fetchApi: context.module.exports.fetchApi, requests };
}

describe('variant-linker browser adapter', () => {
  it('routes production-transformed upstream requests via requestOptions.baseUrl without legacy __ncEnsemblBaseUrl shim', async () => {
    const plugin = variantLinkerBrowserPlugin();
    expect(
      plugin.transform('unrelated source', '/src/apiHelper.js'),
    ).toBeUndefined();
    const transformedApi = plugin.transform(
      upstreamApi,
      `${apiFilename}?browser`,
    );
    const transformedContext = plugin.transform(
      upstreamRequestContext,
      `${requestContextFilename}?browser`,
    );
    expect(transformedApi.code).not.toContain('__ncEnsemblBaseUrl');
    expect(transformedContext).toBeDefined();

    const { fetchApi, requests } = loadApi(
      transformedApi.code,
      transformedContext.code,
    );
    await fetchApi(
      '/vep/homo_sapiens/id/rs123',
      { CADD: '1' },
      false,
      'GET',
      null,
      null,
      { baseUrl: '/ensembl_grch37', assembly: 'GRCh37' },
    );
    expect(requests).toEqual([
      '/ensembl_grch37/vep/homo_sapiens/id/rs123?CADD=1',
    ]);
  });

  it('keeps concurrent GRCh37 and GRCh38 requests separate using requestOptions.baseUrl', async () => {
    const { fetchApi, requests } = loadApi(
      transformVariantLinkerApi(upstreamApi),
      transformVariantLinkerRequestContext(upstreamRequestContext),
    );
    await Promise.all([
      fetchApi(
        '/variant_recoder/homo_sapiens/rs123',
        { vcf_string: '1' },
        false,
        'GET',
        null,
        null,
        { baseUrl: '/ensembl_grch37', assembly: 'GRCh37' },
      ),
      fetchApi(
        '/vep/homo_sapiens/region',
        { CADD: '1' },
        false,
        'POST',
        { variants: ['1 100 . A T . . .'] },
        null,
        { baseUrl: '/ensembl', assembly: 'GRCh38' },
      ),
      fetchApi('/vep/homo_sapiens/id/rs123', {}, false, 'GET', null, null, {
        baseUrl: 'https://grch37.rest.ensembl.org',
        assembly: 'GRCh37',
      }),
    ]);
    expect(requests).toEqual([
      '/ensembl_grch37/variant_recoder/homo_sapiens/rs123?vcf_string=1',
      '/ensembl/vep/homo_sapiens/region?CADD=1',
      'https://grch37.rest.ensembl.org/vep/homo_sapiens/id/rs123',
    ]);
  });

  it('preserves baseUrl security validation in requestContext while allowing same-origin relative proxy paths', () => {
    const { resolveRequestOptions } = loadRequestContext(
      transformVariantLinkerRequestContext(upstreamRequestContext),
    );
    expect(
      resolveRequestOptions({ baseUrl: '/ensembl', assembly: 'GRCh38' })
        .baseUrl,
    ).toBe('/ensembl');
    expect(
      resolveRequestOptions({ baseUrl: '/ensembl_grch37', assembly: 'GRCh37' })
        .baseUrl,
    ).toBe('/ensembl_grch37');
    expect(() =>
      resolveRequestOptions({ baseUrl: '//evil.example.com/ensembl' }),
    ).toThrow(/Invalid baseUrl/);
    expect(() =>
      resolveRequestOptions({ baseUrl: 'ftp://example.com' }),
    ).toThrow(/Unsupported baseUrl protocol/);
    expect(() => resolveRequestOptions({ baseUrl: '/ensembl?foo=1' })).toThrow(
      /query parameters/,
    );
    expect(() => resolveRequestOptions({ baseUrl: '/ensembl#frag' })).toThrow(
      /fragment/,
    );
  });

  it('fails explicitly when a dependency update changes the adapter contract', () => {
    expect(() => transformVariantLinkerApi('upstream changed')).toThrow(
      /variant-linker/,
    );
    expect(() =>
      transformVariantLinkerRequestContext('upstream changed'),
    ).toThrow(/variant-linker/);
    expect(() => transformVariantLinkerGunzip('upstream changed')).toThrow(
      /variant-linker/,
    );
  });

  it('applies the same assembly routing during development dependency optimization', async () => {
    // Vite 8 optimizes dependencies with Rolldown, which ignores the esbuild
    // plugin shape, so the optimizer exposes a Rollup-style transform hook.
    // The hook is driven directly here and its output is then bundled, so this
    // still exercises the real request routing of the development path.
    const optimizer = variantLinkerBrowserOptimizer();
    const optimizedApi = optimizer.transform(upstreamApi, apiFilename);
    const optimizedContext = optimizer.transform(
      upstreamRequestContext,
      requestContextFilename,
    );
    expect(optimizedApi?.code).toBe(transformVariantLinkerApi(upstreamApi));
    expect(optimizedContext?.code).toBe(
      transformVariantLinkerRequestContext(upstreamRequestContext),
    );
    const result = await build({
      stdin: {
        contents: optimizedApi.code,
        resolveDir: path.dirname(apiFilename),
        sourcefile: apiFilename,
        loader: 'js',
      },
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'browser',
      external: [
        'axios',
        'debug',
        './cache',
        '../config/apiConfig.json',
        './api/requestContext',
        './api/originScheduler',
      ],
    });
    const { fetchApi, requests } = loadApi(
      result.outputFiles[0].text,
      optimizedContext.code,
    );
    await fetchApi(
      '/vep/homo_sapiens/id/rs123',
      { CADD: '1' },
      false,
      'GET',
      null,
      null,
      { baseUrl: '/ensembl_grch37', assembly: 'GRCh37' },
    );
    expect(requests).toEqual([
      '/ensembl_grch37/vep/homo_sapiens/id/rs123?CADD=1',
    ]);
  });

  it('leaves modules outside variant-linker untouched during optimization', () => {
    expect(
      variantLinkerBrowserOptimizer().transform('const a = 1;', '/app/main.js'),
    ).toBeNull();
  });

  it('guards fs.promises in filesystem helpers to eliminate browser warnings', () => {
    const pedFilename = require.resolve('variant-linker/src/pedReader.js');
    const featureFilename =
      require.resolve('variant-linker/src/featureParser.js');
    const plugin = variantLinkerBrowserPlugin();

    for (const file of [pedFilename, featureFilename]) {
      const code = readFileSync(file, 'utf8');
      const transformed = plugin.transform(code, file);
      expect(transformed).toBeDefined();
      expect(transformed.code).not.toContain("require('fs').promises;");
      expect(transformed.code).toContain(
        "const fs = typeof window === 'undefined' ? require('fs').promises : null;",
      );
    }
  });

  it('guards gunzipStream.js in browser plugin and optimizer without Node builtin imports', async () => {
    const plugin = variantLinkerBrowserPlugin();
    const optimizer = variantLinkerBrowserOptimizer();

    const pluginTransformed = plugin.transform(
      upstreamGunzip,
      `${gunzipFilename}?browser`,
    );
    const optimizerTransformed = optimizer.transform(
      upstreamGunzip,
      gunzipFilename,
    );

    expect(pluginTransformed).toBeDefined();
    expect(optimizerTransformed?.code).toBe(pluginTransformed.code);
    expect(pluginTransformed.code).not.toMatch(
      /require\(['"](?:fs|stream|zlib)['"]\)/,
    );

    const sandbox = {
      module: { exports: {} },
      require(name) {
        throw new Error(`Unexpected browser require: ${name}`);
      },
    };
    runInNewContext(pluginTransformed.code, sandbox);
    const exports = sandbox.module.exports;

    expect(exports.isGzipBuffer(new Uint8Array([0x1f, 0x8b, 0x08]))).toBe(true);
    expect(exports.isGzipBuffer(new Uint8Array([0x50, 0x4b]))).toBe(false);
    expect(exports.isBgzfHeader(new Uint8Array([0x1f, 0x8b]))).toBe(false);
    await expect(exports.openInputStream('test.vcf.gz')).rejects.toThrow(
      /Node\.js/,
    );
    await expect(exports.readTextMaybeGzip('test.ped.gz')).rejects.toThrow(
      /Node\.js/,
    );
    expect(() => exports.readTextMaybeGzipSync('test.ped.gz')).toThrow(
      /Node\.js/,
    );
    expect(() =>
      exports.decodeBufferMaybeGzip(new Uint8Array([0x1f, 0x8b])),
    ).toThrow(/Node\.js/);
  });
});
