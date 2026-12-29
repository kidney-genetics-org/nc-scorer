const apiHelperPattern = /[\\/]variant-linker[\\/]src[\\/]apiHelper\.js$/;
const requestContextPattern =
  /[\\/]variant-linker[\\/]src[\\/]api[\\/]requestContext\.js$/;
const fsHelperPattern =
  /[\\/]variant-linker[\\/]src[\\/](pedReader|featureParser)\.js$/;
const gunzipHelperPattern =
  /[\\/]variant-linker[\\/]src[\\/]utils[\\/]gunzipStream\.js$/;

const baseOriginSnippet =
  "const baseOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://localhost';";

// variant-linker 4.3+ natively honors requestOptions.baseUrl and requestOptions.assembly.
// The browser adapter ensures that:
// 1. Relative development proxy URLs (e.g. /ensembl or /ensembl_grch37) are resolved
//    safely against window.location.origin (or fallback http://localhost) when constructing new URL.
// 2. When baseUrl is relative, the relative path and search are dispatched to Axios, preserving Vite dev proxy routing.
export function transformVariantLinkerApi(code) {
  const urlAnchor =
    "const url = new URL(`${context.baseUrl.replace(/\\/$/, '')}/${endpointPath.replace(/^\\//, '')}`);";
  const callAnchor =
    "verb === 'POST' ? axios.post(url.href, body, config) : axios.get(url.href, config)";

  if (!code.includes(urlAnchor) || !code.includes(callAnchor)) {
    throw new Error(
      'variant-linker HTTP helper changed; review the browser assembly adapter.',
    );
  }

  const targetExpr =
    "(context.baseUrl.startsWith('http://') || context.baseUrl.startsWith('https://') ? url.href : `${url.pathname}${url.search}`)";

  return code
    .replace(
      urlAnchor,
      [
        baseOriginSnippet,
        "const url = new URL(`${context.baseUrl.replace(/\\/$/, '')}/${endpointPath.replace(/^\\//, '')}`, baseOrigin);",
      ].join('\n    '),
    )
    .replace(
      callAnchor,
      `verb === 'POST' ? axios.post(${targetExpr}, body, config) : axios.get(${targetExpr}, config)`,
    );
}

// Allow same-origin relative Vite dev-proxy paths (e.g. /ensembl, /ensembl_grch37)
// in requestContext.resolveRequestOptions while preserving protocol, query, and hash checks.
export function transformVariantLinkerRequestContext(code) {
  const parseAnchor = 'parsedBaseUrl = new URL(resolved.baseUrl);';
  if (!code.includes(parseAnchor)) {
    throw new Error(
      'variant-linker requestContext helper changed; review the browser assembly adapter.',
    );
  }

  return code.replace(
    parseAnchor,
    [
      baseOriginSnippet,
      "const isRelativeProxyPath = typeof resolved.baseUrl === 'string' && resolved.baseUrl.startsWith('/') && !resolved.baseUrl.startsWith('//');",
      'parsedBaseUrl = isRelativeProxyPath ? new URL(resolved.baseUrl, baseOrigin) : new URL(resolved.baseUrl);',
    ].join('\n    '),
  );
}

// Guard eager require('fs').promises in unused Node-only helpers to prevent Vite externalization warnings in browser
export function transformVariantLinkerFs(code) {
  const fsAnchor = "const fs = require('fs').promises;";
  if (!code.includes(fsAnchor)) {
    throw new Error(
      'variant-linker filesystem helper changed; review the browser fs adapter.',
    );
  }
  return code.replace(
    fsAnchor,
    "const fs = typeof window === 'undefined' ? require('fs').promises : null;",
  );
}

// Replace Node-only gunzipStream.js (which eagerly requires fs, stream, zlib) with a
// browser-safe stub so Vite 8 (Rolldown) does not externalize Node builtins or warn.
export function transformVariantLinkerGunzip(code) {
  const fsAnchor = "const fs = require('fs');";
  const streamAnchor = "require('stream')";
  const zlibAnchor = "const zlib = require('zlib');";
  if (
    !code.includes(fsAnchor) ||
    !code.includes(streamAnchor) ||
    !code.includes(zlibAnchor)
  ) {
    throw new Error(
      'variant-linker gunzipStream helper changed; review the browser gunzip adapter.',
    );
  }

  return [
    "'use strict';",
    '',
    'function unsupportedInBrowser() {',
    "  throw new Error('File-system gzip/BGZF helpers are only available in Node.js.');",
    '}',
    '',
    'async function openInputStream() {',
    '  unsupportedInBrowser();',
    '}',
    '',
    'async function readTextMaybeGzip() {',
    '  unsupportedInBrowser();',
    '}',
    '',
    'function readTextMaybeGzipSync() {',
    '  unsupportedInBrowser();',
    '}',
    '',
    'function decodeBufferMaybeGzip() {',
    '  unsupportedInBrowser();',
    '}',
    '',
    'function isGzipBuffer(buf) {',
    '  return Boolean(buf && buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b);',
    '}',
    '',
    'function isBgzfHeader() {',
    '  return false;',
    '}',
    '',
    'module.exports = {',
    '  openInputStream,',
    '  readTextMaybeGzip,',
    '  readTextMaybeGzipSync,',
    '  decodeBufferMaybeGzip,',
    '  isGzipBuffer,',
    '  isBgzfHeader,',
    '};',
    '',
  ].join('\n');
}

function applyBrowserTransform(code, id) {
  const cleanId = id.split('?')[0];
  if (apiHelperPattern.test(cleanId)) {
    return { code: transformVariantLinkerApi(code), map: null };
  }
  if (requestContextPattern.test(cleanId)) {
    return { code: transformVariantLinkerRequestContext(code), map: null };
  }
  if (fsHelperPattern.test(cleanId)) {
    return { code: transformVariantLinkerFs(code), map: null };
  }
  if (gunzipHelperPattern.test(cleanId)) {
    return { code: transformVariantLinkerGunzip(code), map: null };
  }
  return undefined;
}

export function variantLinkerBrowserPlugin() {
  return {
    name: 'variant-linker-browser-assembly',
    enforce: 'pre',
    transform(code, id) {
      return applyBrowserTransform(code, id);
    },
  };
}

// Vite's development dependency optimizer runs before ordinary Vite transforms,
// so the same adapter is applied there and development and production use the
// same URLs.
//
// Vite 8 optimizes dependencies with Rolldown rather than esbuild, and ignores
// the esbuild plugin shape this used to return, which silently dropped the
// adapter in development. Rolldown takes Rollup-style hooks, so this is the
// same transform behind a `transform(code, id)` hook.
export function variantLinkerBrowserOptimizer() {
  return {
    name: 'variant-linker-browser-assembly',
    transform(code, id) {
      return applyBrowserTransform(code, id) ?? null;
    },
  };
}
