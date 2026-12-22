// src/api/geneApi.js
import axios from 'axios';
import { logService } from '@/services/logService';
import geneApiConfig from '@/config/geneApiConfig.json';
import { retryWithBackoff } from '@/utils/retry.js';

const pendingGeneRequests = new Map();

/**
 * Build the error a cancelled gene request rejects with.
 *
 * `determineRetryBehavior()` in `retry.js` classifies this as non-retryable -
 * it carries no response, no network error code and no network wording - so a
 * cancelled request ends the retry loop instead of starting another attempt.
 *
 * @param {string} url - The request that was cancelled.
 * @returns {import('@/types.js').ApiError} An abort error carrying the
 *   conventional axios code.
 */
function geneAbortError(url) {
  /** @type {import('@/types.js').ApiError} */
  const error = new Error(`Gene request cancelled: ${url}`);
  error.name = 'AbortError';
  error.code = 'ERR_CANCELED';
  return error;
}

/**
 * Fetch a gene file, sharing one HTTP request between identical callers.
 *
 * Several rows of a batch ask for the same gene, so identical in-flight
 * requests are shared by URL. Cancellation therefore cannot simply abort the
 * shared request: one caller's signal must not cancel a request another caller
 * is still waiting on. Each caller instead gets its own promise, which rejects
 * as soon as that caller's signal aborts, and the entry counts its waiters.
 * The transport is aborted - and the entry dropped, so a later call starts a
 * fresh request - only once every waiter has abandoned it. Callers that pass no
 * signal count as waiters that never abandon, which keeps the shared request
 * running for them.
 *
 * @param {string} url - The gene file to fetch.
 * @param {AbortSignal|null} [signal=null] - Optional per-caller cancellation.
 * @returns {Promise<Object>} The axios response for this caller.
 */
function requestGene(url, signal = null) {
  if (signal?.aborted) return Promise.reject(geneAbortError(url));

  let entry = pendingGeneRequests.get(url);
  if (!entry) {
    const controller = new AbortController();
    entry = { controller, waiters: 0, abandoned: 0, promise: null };
    entry.promise = axios
      .get(url, { timeout: 15000, signal: controller.signal })
      .finally(() => {
        if (pendingGeneRequests.get(url) === entry) {
          pendingGeneRequests.delete(url);
        }
      });
    pendingGeneRequests.set(url, entry);
  }

  const shared = entry.promise;
  entry.waiters += 1;
  if (!signal) return shared;

  return new Promise((resolve, reject) => {
    let settled = false;
    const release = () => {
      settled = true;
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      release();
      entry.abandoned += 1;
      if (entry.abandoned >= entry.waiters) {
        if (pendingGeneRequests.get(url) === entry) {
          pendingGeneRequests.delete(url);
        }
        entry.controller.abort();
      }
      reject(geneAbortError(url));
    };
    signal.addEventListener('abort', onAbort);
    shared.then(
      (response) => {
        if (settled) return;
        release();
        resolve(response);
      },
      (error) => {
        if (settled) return;
        release();
        reject(error);
      },
    );
  });
}

/**
 * Restore the canonical spelling of an open reading frame symbol.
 *
 * The published gene files are case-sensitive: `symbols/C9orf72.json` exists
 * while `symbols/C9ORF72.json` is a 404. Every mixed-case symbol in the index
 * (231 of 19,255) is an uncharacterised open reading frame, spelled
 * `C<chromosome>orf<number>` with an optional trailing suffix letter (C9orf72,
 * CXorf51A). No all-uppercase symbol in the index matches that shape and no two
 * symbols differ only by case, so uppercasing and then restoring the single
 * lowercase run is unambiguous while still accepting lowercase user input.
 */
const OPEN_READING_FRAME_PATTERN = /^C(\d+|X|Y)ORF(\d+[A-Z]*)$/;

/**
 * Normalize a gene symbol to the canonical case used by the published files.
 * @param {*} symbol - The gene symbol as typed, selected or routed.
 * @returns {string} The trimmed symbol in its canonical case.
 */
export function normalizeGeneSymbol(symbol) {
  const upperCased = String(symbol ?? '')
    .trim()
    .toUpperCase();
  return upperCased.replace(
    OPEN_READING_FRAME_PATTERN,
    (_match, chromosome, suffix) => `C${chromosome}orf${suffix}`,
  );
}

/**
 * Normalize an HGNC identifier to its canonical string form.
 * @param {*} value - Raw identifier from the published data.
 * @returns {string|null} The identifier as a string, or null when unusable.
 */
function normalizeHgncId(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? String(numeric) : null;
}

/**
 * Fetch the symbol/HGNC pairings used by gene search.
 *
 * `symbols_index.json` and `hgnc_index.json` are sorted independently (symbols
 * alphabetically, HGNC IDs numerically), so their positions cannot be paired -
 * doing so mislabels almost every gene. `gene_info_summary.json` carries
 * `symbol` and `hgncIdInt` on the same row, which is the only authoritative
 * pairing, and `fetchAllGeneScores()` already downloads it, so the summary is
 * requested through that function to share its cache entry instead of adding a
 * second multi-megabyte download.
 *
 * @param {Object} [options={}] - Options for fetching indices.
 * @param {boolean} [options.skipCache=false] - If true, bypasses cache.
 * @param {Object} [options.apiCache=null] - Optional API cache instance from useApiCache composable.
 * @param {AbortSignal} [options.signal] - Optional signal cancelling the shared download.
 * @returns {Promise<{combinedItems: Array<{symbol: string, hgncId: string|null,
 *   display: string}>, hgncToSymbolMap: Object<string, string>}>} Alphabetical
 *   suggestions and the HGNC-to-symbol lookup.
 */
export async function fetchGeneSearchIndices(options = {}) {
  const { skipCache = false, apiCache = null, signal = null } = options;

  // Create cache variables
  let cacheKey = null;
  let cachedResult = null;

  // Only attempt to use cache if not explicitly skipping and we have an apiCache instance
  if (!skipCache && apiCache) {
    // Create cache key
    cacheKey = apiCache.generateCacheKey('gene-search-indices');

    cachedResult = apiCache.getCachedItem(cacheKey);
    if (cachedResult) {
      return cachedResult.data;
    }
  }

  try {
    // Reuse the gene score summary download (and its cache entry)
    const { data } = await fetchAllGeneScores({ skipCache, apiCache, signal });
    const rows = Array.isArray(data) ? data : [];

    /** @type {Object<string, string>} */
    const hgncToSymbolMap = {};
    /** @type {Array<{symbol: string, hgncId: string|null, display: string}>} */
    const combinedItems = [];

    for (const row of rows) {
      const symbol = typeof row?.symbol === 'string' ? row.symbol.trim() : '';
      if (!symbol) continue;

      const hgncId = normalizeHgncId(row?.hgncIdInt);
      combinedItems.push({
        symbol,
        hgncId,
        display: hgncId ? `${symbol} (HGNC:${hgncId})` : symbol,
      });
      if (hgncId !== null && !Object.hasOwn(hgncToSymbolMap, hgncId)) {
        hgncToSymbolMap[hgncId] = symbol;
      }
    }

    // The summary is not ordered; sort once so suggestions stay alphabetical.
    combinedItems.sort((a, b) =>
      a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0,
    );
    const result = {
      hgncToSymbolMap,
      combinedItems,
    };

    // Cache the result. It is derived from the gene summary, which has its own
    // persisted entry, so this copy stays in memory.
    if (!skipCache && cacheKey && apiCache) {
      apiCache.setCachedItem(cacheKey, result, 24 * 60 * 60 * 1000, {
        persist: false,
      }); // 24 hours
    }

    return result;
  } catch (error) {
    logService.error('Error fetching gene search indices:', error);
    throw error;
  }
}

/**
 * Fetch all gene scores from the summary JSON file.
 * @param {Object} [options={}] - Options for fetching gene scores.
 * @param {Object} [options.retryState] - State for tracking retries.
 * @param {Function} [options.onRetry] - Callback on retry.
 * @param {Function} [options.onSuccess] - Callback on success.
 * @param {boolean} [options.skipCache=false] - If true, bypasses cache.
 * @param {number} [options.cacheTTL] - Cache time to live in ms.
 * @param {Object} [options.apiCache=null] - Optional API cache instance from useApiCache composable.
 * @param {AbortSignal} [options.signal] - Optional signal aborting the download and ending the retry loop.
 * @returns {Promise<Object>} The gene scores data with source information.
 */
export async function fetchAllGeneScores(options = {}) {
  const {
    retryState,
    onRetry,
    onSuccess,
    skipCache = false,
    cacheTTL = 12 * 60 * 60 * 1000, // 12 hours default
    apiCache = null,
    signal = null,
  } = options;

  // Cache variables at the top function scope
  let cacheKey = null;

  // Only attempt to use cache if not skipping and we have an apiCache instance
  if (!skipCache && apiCache) {
    // Create cache key for all gene scores
    cacheKey = apiCache.generateCacheKey('gene-scores-all', 'summary');

    // Check cache first
    const cachedResult = apiCache.getCachedItem(cacheKey);
    if (cachedResult) {
      return cachedResult; // Returns {data, source} object
    }
  }

  return retryWithBackoff(
    async () => {
      // Fetch the gene info summary file
      const response = await axios.get(geneApiConfig.geneInfoSummaryUrl, {
        timeout: 15000,
        ...(signal ? { signal } : {}),
      });
      const result = response.data;

      // Store successful result in cache and get response with source info.
      // Held in memory only: this payload is several megabytes, so persisting
      // it exceeded the sessionStorage quota, which made every later cache
      // write fail and cost about 175 ms of re-serialization each time.
      if (result && !skipCache && cacheKey && apiCache) {
        return apiCache.setCachedItem(cacheKey, result, cacheTTL, {
          persist: false,
        }); // Returns {data, source} object
      }

      // If skipCache is true, still return with source info
      return {
        data: result,
        source: { fromCache: false },
      };
    },
    {
      maxRetries: 3,
      initialDelay: 500,
      maxDelay: 5000,
      ...(signal ? { signal } : {}),
      onRetry: (error, attempt) => {
        logService.warn(
          `Retry attempt ${attempt} for gene scores summary after error: ${error.message}`,
        );
        if (onRetry) onRetry(error, attempt);
      },
      onSuccess: (attempts) => {
        if (attempts > 0) {
          logService.info(
            `Successfully fetched gene scores summary after ${attempts} retries`,
          );
        }
        if (onSuccess) onSuccess(attempts);
      },
      retryState, // Pass through retry state if provided
    },
  );
}

/**
 * Fetch detailed gene data for a given symbol.
 * @param {string} symbol - The gene symbol.
 * @param {Object} [options={}] - Options for fetching gene details.
 * @param {Object} [options.retryState] - State for tracking retries.
 * @param {Function} [options.onRetry] - Callback on retry.
 * @param {Function} [options.onSuccess] - Callback on success.
 * @param {boolean} [options.skipCache=false] - If true, bypasses cache.
 * @param {number} [options.cacheTTL] - Cache time to live in ms.
 * @param {Object} [options.apiCache=null] - Optional API cache instance from useApiCache composable.
 * @param {AbortSignal} [options.signal] - Optional signal cancelling this caller's request.
 * @returns {Promise<Object>} The gene data with source information.
 */
export async function fetchGeneDetails(symbol, options = {}) {
  const normalizedSymbol = normalizeGeneSymbol(symbol);
  const {
    retryState,
    onRetry,
    onSuccess,
    skipCache = false,
    cacheTTL = 30 * 60 * 1000, // 30 minutes default
    apiCache = null,
    signal = null,
  } = options;

  // Cache variables at the top function scope
  let cacheKey = null;

  // Only attempt to use cache if not skipping and we have an apiCache instance
  if (!skipCache && apiCache) {
    // Normalize symbol and create cache key
    cacheKey = apiCache.generateCacheKey('gene', normalizedSymbol);

    // Check cache first
    const cachedResult = apiCache.getCachedItem(cacheKey);
    if (cachedResult) {
      return cachedResult; // Returns {data, source} object
    }
  }

  return retryWithBackoff(
    async () => {
      // Construct the URL using the base URL from config and the symbol.
      const url = `${geneApiConfig.geneDetailsBaseUrl}${encodeURIComponent(normalizedSymbol)}.json`;
      const response = await requestGene(url, signal);
      const result = response.data;

      // Store successful result in cache and get response with source info
      if (result && !skipCache && cacheKey && apiCache) {
        return apiCache.setCachedItem(cacheKey, result, cacheTTL); // Returns {data, source} object
      }

      // If skipCache is true, still return with source info
      return {
        data: result,
        source: { fromCache: false },
      };
    },
    {
      maxRetries: 3,
      initialDelay: 500,
      maxDelay: 5000,
      ...(signal ? { signal } : {}),
      // Use our refined shouldRetry logic from the utility
      // This will automatically handle network errors and specific HTTP status codes
      shouldRetry: (error) => {
        // Don't retry 404 errors for genes - likely the gene symbol doesn't exist
        if (error.response && error.response.status === 404) {
          logService.debug(`Gene symbol '${symbol}' not found (404)`);
          return false;
        }
        // Default retry logic will handle other error types
        return undefined; // Use the default logic from retry.js
      },
      onRetry: (error, attempt) => {
        logService.warn(
          `Retry attempt ${attempt} for gene ${symbol} after error: ${error.message}`,
        );
        if (onRetry) onRetry(error, attempt);
      },
      onSuccess: (attempts) => {
        if (attempts > 0) {
          logService.info(
            `Successfully fetched gene ${symbol} after ${attempts} retries`,
          );
        }
        if (onSuccess) onSuccess(attempts);
      },
      retryState, // Pass through retry state if provided
    },
  );
}
