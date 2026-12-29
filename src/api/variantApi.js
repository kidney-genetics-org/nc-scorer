// src/api/variantApi.js
import { toValue } from 'vue';
import { retryWithBackoff } from '@/utils/retry.js';
import { useNotifications } from '@/composables/useNotifications';
import { coordinateCache } from '@/services/coordinateCache.js';
import { fetchGeneDetails } from '@/api/geneApi.js';
import { getPrioritizedGeneSymbol } from '@/utils/geneSymbolUtils.js';
import {
  getEnsemblBaseUrl,
  normalizeAssembly,
  UNSUPPORTED_ASSEMBLY_MESSAGE,
} from '@/utils/assemblyUtils.js';

import variableAssignmentConfig from '@/config/scoring/nephro_variant_score/variable_assignment_config.json';
import formulaConfig from '@/config/scoring/nephro_variant_score/formula_config.json';

/** @type {Promise<typeof import('variant-linker')> | null} */
let variantLinkerModule = null;

/**
 * Read variant-linker's transcript version fallback notice, or null.
 * @param {any} result
 * @returns {import('variant-linker').TranscriptFallback | null}
 */
function getTranscriptVersionFallback(result) {
  const item = Array.isArray(result) ? result[0] : result;
  return (
    item?.meta?.transcriptVersionFallback ??
    item?.transcriptVersionFallback ??
    null
  );
}

/**
 * Extract the prioritized gene symbol for an annotation item.
 * VEP reports every overlapping gene; persist the same symbol the UI
 * shows (MANE Select, then impact severity) instead of the first entry
 * of an alphabetically sorted list.
 *
 * @param {any} anno
 * @param {any} [topItem=null]
 * @returns {string|null}
 */
function extractPrioritizedGeneSymbol(anno, topItem = null) {
  let rawGene = getPrioritizedGeneSymbol(anno) || null;
  if (!rawGene) {
    rawGene =
      anno?.gene_symbol || topItem?.geneSymbol || topItem?.gene_symbol || null;
    if (Array.isArray(rawGene)) {
      rawGene = rawGene[0];
    }
  }
  return typeof rawGene === 'string' ? rawGene.trim() || null : null;
}

/**
 * Collect mutable annotation arrays from a JSON batch response envelope.
 *
 * @param {any} result
 * @returns {Array<any[]>}
 */
function getBatchAnnotationLists(result) {
  if (!result || typeof result !== 'object') return [];
  if (Array.isArray(result.annotationData)) return [result.annotationData];
  if (Array.isArray(result)) {
    const nested = result
      .map((item) => item?.annotationData)
      .filter(Array.isArray);
    if (nested.length > 0) return nested;
    return [result];
  }
  return [];
}

/**
 * Restore original caller notations onto batch annotations accelerated via
 * coordinateCache. When multiple distinct inputs share one cached VCF
 * coordinate and the engine returns a deduplicated entry, clone it per
 * distinct original input so row alignment stays intact.
 *
 * @param {any[]} annotations
 * @param {Map<string, string[]>} sentToOriginals
 * @returns {void}
 */
function restoreBatchOriginalInputs(annotations, sentToOriginals) {
  if (sentToOriginals.size === 0 || annotations.length === 0) return;

  /** @type {Map<string, number>} */
  const nextIndex = new Map();
  /** @type {Map<string, Set<string>>} */
  const assignedOriginals = new Map();
  /** @type {Map<string, any>} */
  const templates = new Map();

  for (const anno of annotations) {
    if (!anno || typeof anno !== 'object') continue;
    const candidateKeys = [
      anno.originalInput,
      anno.input,
      anno.variantKey,
      anno.vcfString,
    ].filter(Boolean);
    const sentKey = candidateKeys.find((key) => sentToOriginals.has(key));
    if (!sentKey) continue;

    if (!templates.has(sentKey)) {
      templates.set(sentKey, { ...anno });
    }
    const originals = sentToOriginals.get(sentKey);
    const idx = nextIndex.get(sentKey) ?? 0;
    const orig = originals[Math.min(idx, originals.length - 1)];
    nextIndex.set(sentKey, idx + 1);

    if (!assignedOriginals.has(sentKey)) {
      assignedOriginals.set(sentKey, new Set());
    }
    assignedOriginals.get(sentKey).add(orig);

    anno.originalInput = orig;
    anno.vcfString = sentKey;
  }

  for (const [sentKey, originals] of sentToOriginals.entries()) {
    const template = templates.get(sentKey);
    if (!template) continue;
    const assigned = assignedOriginals.get(sentKey) ?? new Set();
    for (const orig of originals) {
      if (!assigned.has(orig)) {
        annotations.push({
          ...template,
          originalInput: orig,
          vcfString: sentKey,
        });
      }
    }
  }
}

/**
 * Warm coordinateCache from unambiguous, error-free entries in a batch response.
 *
 * @param {any[]} annotations
 * @param {string} assembly
 * @param {import('variant-linker').TranscriptFallback | null} transcriptVersionFallback
 * @returns {void}
 */
function warmBatchCoordinateCache(
  annotations,
  assembly,
  transcriptVersionFallback,
) {
  /** @type {Map<string, any[]>} */
  const byInput = new Map();
  for (const anno of annotations) {
    if (!anno || typeof anno !== 'object') continue;
    const inputKey =
      typeof anno.originalInput === 'string' && anno.originalInput.trim()
        ? anno.originalInput.trim()
        : typeof anno.input === 'string' && anno.input.trim()
          ? anno.input.trim()
          : null;
    if (!inputKey) continue;
    if (!byInput.has(inputKey)) byInput.set(inputKey, []);
    byInput.get(inputKey).push(anno);
  }

  for (const [inputKey, group] of byInput.entries()) {
    if (
      group.some((anno) => anno?.error || anno?.transcriptVersionFallback) ||
      transcriptVersionFallback?.originalVariant === inputKey
    ) {
      continue;
    }
    const resolvedKeys = new Set(
      group.map((anno) => anno?.variantKey || anno?.vcfString).filter(Boolean),
    );
    if (resolvedKeys.size !== 1) continue;
    const [vcfKey] = resolvedKeys;
    const geneSymbol = extractPrioritizedGeneSymbol(group[0]);
    coordinateCache.set(inputKey, vcfKey, geneSymbol, assembly);
  }
}

/**
 * Query variant-linker to analyze a genetic variant.
 * Implements client-side caching to improve performance and reduce API load.
 *
 * @param {string|string[]} variantInput - The variant to analyze (in VCF or HGVS format).
 *                                        Can be a single string or an array of variants.
 * @param {Object} [options={}] - Optional parameters to control analysis.
 * @param {Record<string, string | number | boolean>} [options.recoderOptions={ vcf_string: '1', fields: 'vcf_string' }] - Options for Variant Recoder.
 * @param {Record<string, string | number | boolean>} [options.vepOptions={ CADD: '1', hgvs: '1', merged: '1', mane: '1' }] - Options for VEP annotation.
 * @param {boolean} [options.skipCache=false] - If true, always bypasses client-side cache.
 * @param {boolean} [options.enableVariantLinkerCache=false] - If true, enables variant-linker's internal cache.
 * @param {number} [options.cacheTTL=1800000] - Cache time to live in ms (default 30min).
 * @param {string} [options.output='JSON'] - Desired output format ('JSON', 'CSV', 'TSV', 'VCF').
 * @param {string} [options.filter=''] - Filtering criteria as a string.
 * @param {string} [options.assembly='GRCh38'] - Genome assembly to use ('GRCh37' or 'GRCh38').
 * @param {Object} [options.apiCache=null] - Optional API cache instance from useApiCache composable.
 * @param {AbortSignal|null} [options.signal=null] - Optional signal; aborting cancels the request and the retry loop.
 * @param {((error: import('@/types.js').ApiError, attempt: number) => void)|null} [options.onRetry=null] - Called before each retry.
 * @param {((attempts: number) => void)|null} [options.onSuccess=null] - Called when the analysis succeeds after retries.
 * @param {import('@/types.js').RetryState} [options.retryState] - External state object to track retries.
 * @param {number} [options.maxRetries=2] - Retry budget owned by this module; variant-linker itself performs a single attempt.
 * @param {import('variant-linker').RequestOptions & { postConcurrency?: number }} [options.requestOptions] - Extra request options forwarded to variant-linker.
 * @returns {Promise<Object>} `{ data, source, transcriptVersionFallback }`. `data` is an object/array for JSON or a string
 *   for other formats. `transcriptVersionFallback` is `{ originalVariant, fallbackVariant, reason }` when the submitted
 *   transcript version was replaced, otherwise null.
 * @throws {Error} If analyzeVariant is not a function on the variant-linker module.
 */
export async function queryVariant(variantInput, options = {}) {
  let {
    recoderOptions = { vcf_string: '1', fields: 'vcf_string' },
    vepOptions = { CADD: '1', hgvs: '1', merged: '1', mane: '1' },
    skipCache = false, // New option to explicitly skip cache if needed
    enableVariantLinkerCache = false,
    cacheTTL = 30 * 60 * 1000, // 30 minutes in milliseconds
    output = 'JSON',
    filter = '',
    assembly = 'GRCh38', // Default to GRCh38
    signal = null, // Optional AbortSignal for network cancellation
    onRetry = null, // Add callback for retry events
    onSuccess = null, // Add callback for success after retries
    retryState,
    apiCache = null, // Optional API cache instance
  } = options;

  assembly = normalizeAssembly(assembly);
  if (!assembly) throw new Error(UNSUPPORTED_ASSEMBLY_MESSAGE);

  // Initialize notifications system (with fallback for non-component context)
  let notifyRetry, notifySuccess;
  try {
    const notifications = useNotifications();
    notifyRetry = notifications.notifyRetry;
    notifySuccess = notifications.notifySuccess;
  } catch (error) {
    // If we're not in a component context, use console logging instead
    console.debug(
      'variantApi: Running outside component context, notifications disabled',
      error.message,
    );
    notifyRetry = (text, attempt, errorMsg, limit) =>
      console.debug(`Retry ${attempt}/${limit} for ${text}: ${errorMsg}`);
    notifySuccess = (message) => console.debug(`Success: ${message}`);
  }

  const baseUrl = getEnsemblBaseUrl(assembly);

  // Determine if this is a batch request
  const isBatchRequest = Array.isArray(variantInput);
  const isCacheEnabled = toValue(apiCache?.cacheEnabled) !== false;

  // For batch requests, disable full-response apiCache; coordinateCache still
  // accelerates HGVS->VCF resolution unless the user disabled caching.
  if (isBatchRequest || !isCacheEnabled) {
    skipCache = true;
  }

  // Normalize variant ID to use as cache key (only for single variant requests)
  const normalizedInput = isBatchRequest ? null : variantInput.trim();

  // Check coordinate cache for accelerated HGVS-to-VCF translation
  let queryInput = normalizedInput;
  let isAccelerated = false;
  /** @type {string[] | null} */
  let batchQueryInputs = null;
  /** @type {Map<string, string[]>} */
  const sentToOriginals = new Map();
  const useBatchCoordCache = isBatchRequest && isCacheEnabled;

  if (isBatchRequest) {
    batchQueryInputs = variantInput.map((rawVariant) => {
      if (!useBatchCoordCache || typeof rawVariant !== 'string') {
        return rawVariant;
      }
      const trimmed = rawVariant.trim();
      if (!trimmed) return rawVariant;
      const cachedVcf = coordinateCache.getVcf(trimmed, assembly);
      if (cachedVcf && cachedVcf !== trimmed) {
        isAccelerated = true;
        if (!sentToOriginals.has(cachedVcf)) {
          sentToOriginals.set(cachedVcf, []);
        }
        const originals = sentToOriginals.get(cachedVcf);
        if (!originals.includes(trimmed)) {
          originals.push(trimmed);
        }
        return cachedVcf;
      }
      return rawVariant;
    });
  } else if (!skipCache && normalizedInput) {
    const cachedVcf = coordinateCache.getVcf(normalizedInput, assembly);
    if (cachedVcf) {
      queryInput = cachedVcf;
      isAccelerated = true;
    }
  }

  // Create cache parameters object with options that affect the response
  const cacheParams = {
    recoderOptions,
    vepOptions,
    output,
    filter,
    assembly, // Include assembly in cache key to avoid cross-contamination
  };

  // Initialize cache key and cached result (only for single variant requests)
  let cacheKey = null;

  // Only attempt to use cache if not explicitly skipping and not a batch request
  // Check cache first if we have a valid apiCache instance
  if (!skipCache && !isBatchRequest && apiCache) {
    // Generate cache key and check for cached result
    cacheKey = apiCache.generateCacheKey(
      'variant',
      normalizedInput,
      cacheParams,
    );
    const cachedResult = apiCache.getCachedItem(cacheKey);

    if (cachedResult) {
      return {
        ...cachedResult,
        transcriptVersionFallback: getTranscriptVersionFallback(
          cachedResult.data,
        ),
      };
    }
  }

  // Prefetch only on an annotation cache miss and when caching is enabled.
  if (!skipCache && isAccelerated && apiCache) {
    const prefetchGene = coordinateCache.getGeneSymbol(
      normalizedInput,
      assembly,
    );
    if (prefetchGene)
      fetchGeneDetails(prefetchGene, { apiCache }).catch(() => {});
  }

  // Load the analysis engine only when an uncached variant is analyzed.
  variantLinkerModule ||= import('variant-linker').catch((error) => {
    variantLinkerModule = null;
    throw error;
  });
  const variantLinker = await variantLinkerModule;
  const analyzeVariant =
    variantLinker.analyzeVariant ?? variantLinker.default?.analyzeVariant;
  const scoring = variantLinker.scoring ?? variantLinker.default?.scoring;
  if (typeof analyzeVariant !== 'function') {
    throw new Error(
      'analyzeVariant is not a function. Check the variant-linker module exports.',
    );
  }

  // Parse the scoring configuration using the provided scoring config JSON files.
  const scoringConfig = scoring.parseScoringConfig(
    variableAssignmentConfig,
    formulaConfig,
  );

  // variant-linker retries each HTTP call internally (5 attempts by default).
  // Nesting that inside retryWithBackoff multiplied a terminal failure into 20
  // requests over ~67s, so the engine performs a single attempt and this
  // module owns the one retry budget the user is told about.
  /** @type {import('variant-linker').RequestOptions & { postConcurrency?: number }} */
  const combinedRequestOptions = {
    maxRetries: 0,
    ...options.requestOptions,
    baseUrl,
    assembly,
    ...(signal ? { signal } : {}),
  };

  // Keep the limit in one place so the retry notification stays truthful.
  // Three attempts: Ensembl returning 503 twice in a row under load is
  // ordinary, and one retry turned that into a user-visible failure. Worst
  // case is ~1.5 s of backoff, against 67.6 s for the old nested layers.
  const maxRetries = options.maxRetries ?? 2;
  const variantLinkerCache = Boolean(enableVariantLinkerCache);

  return retryWithBackoff(
    async () => {
      // Return the result of the variant analysis
      /** @type {any} */
      let result;
      if (isBatchRequest) {
        // For batch requests, use the variants parameter
        result = await analyzeVariant({
          variants: batchQueryInputs, // Pass pre-translated array of variants
          recoderOptions,
          vepOptions,
          requestOptions: combinedRequestOptions,
          scoringConfig,
          cache: variantLinkerCache,
          output,
          filter,
        });
      } else {
        // For single variant requests
        result = await analyzeVariant({
          variant: queryInput,
          recoderOptions,
          vepOptions,
          requestOptions: combinedRequestOptions,
          scoringConfig,
          cache: variantLinkerCache,
          output,
          filter,
        });
      }

      const transcriptVersionFallback = getTranscriptVersionFallback(result);

      // Restore original inputs and warm coordinateCache for batch JSON results
      if (result && isBatchRequest) {
        const annotationLists = getBatchAnnotationLists(result);
        for (const annotations of annotationLists) {
          if (isAccelerated) {
            restoreBatchOriginalInputs(annotations, sentToOriginals);
          }
          if (useBatchCoordCache) {
            warmBatchCoordinateCache(
              annotations,
              assembly,
              transcriptVersionFallback,
            );
          }
        }
      }

      // Store successful result in cache and get response with source info (only for single variants)
      if (result && !isBatchRequest) {
        // If accelerated from HGVS to VCF, attach original notation metadata
        if (isAccelerated) {
          if (Array.isArray(result)) {
            result.forEach((item) => {
              item.originalInput = normalizedInput;
              item.vcfString = queryInput;
            });
          } else if (typeof result === 'object') {
            result.originalInput = normalizedInput;
            result.vcfString = queryInput;
          }
        }

        // Extract resolved genomic coordinates and gene symbol to warm coordinate cache
        const topItem = Array.isArray(result) ? result[0] : result;
        const anno = topItem?.annotationData?.[0];
        const vcfKey =
          topItem?.variantKey ||
          anno?.variantKey ||
          (isAccelerated ? queryInput : null);
        const geneSymbol = extractPrioritizedGeneSymbol(anno, topItem);

        // A 200 response can still report a failed annotation. Caching it would
        // repeat that failure instead of letting the user try again.
        const items = Array.isArray(result) ? result : [result];
        const isCacheable =
          !skipCache &&
          items.length > 0 &&
          !items.some(
            (item) =>
              item?.error ||
              item?.annotationData?.length === 0 ||
              item?.annotationData?.some((annotation) => annotation?.error),
          );

        const resolvedKeys = new Set(
          items
            .flatMap((item) => item?.annotationData || [])
            .map((annotation) => annotation?.variantKey)
            .filter(Boolean),
        );
        const hasSingleResolution =
          (!Array.isArray(result) || result.length === 1) &&
          resolvedKeys.size <= 1;
        // A coordinate shortcut skips the recoder, so it would hide a
        // transcript version fallback on the next query.
        if (
          isCacheable &&
          isCacheEnabled &&
          !transcriptVersionFallback &&
          vcfKey &&
          hasSingleResolution
        ) {
          coordinateCache.set(normalizedInput, vcfKey, geneSymbol, assembly);
          if (normalizedInput !== queryInput) {
            coordinateCache.set(queryInput, vcfKey, geneSymbol, assembly);
          }
        }

        if (isCacheable && cacheKey) {
          apiCache.setCachedItem(cacheKey, result, cacheTTL);
        }
      }

      return {
        data: result,
        source: { fromCache: false, accelerated: isAccelerated },
        transcriptVersionFallback,
      };
    },
    {
      retryState,
      maxRetries,
      initialDelay: 500,
      maxDelay: 5000,
      ...(signal ? { signal } : {}),
      // Custom error configuration for variant-specific behavior
      errorConfig: {
        // Define non-retryable 4xx status codes specifically for variant API
        nonRetryableStatusCodes: [400, 401, 403, 404, 405, 422],
        // Define retryable status codes, particularly for rate-limiting
        retryableStatusCodes: [429, 500, 501, 502, 503, 504],
      },
      onRetry: (error, attempt) => {
        // Only show a snackbar notification about the retry
        const notificationText = isBatchRequest
          ? 'batch variant request'
          : normalizedInput;
        notifyRetry(notificationText, attempt, error.message, maxRetries);

        // Call the user-provided onRetry callback if supplied
        if (onRetry) onRetry(error, attempt);
      },
      onSuccess: (attempts) => {
        if (attempts > 0) {
          const notificationText = isBatchRequest
            ? 'batch variant request'
            : normalizedInput;
          notifySuccess(
            `Successfully analyzed ${notificationText} after ${attempts} retries`,
          );
        }

        // Call the user-provided onSuccess callback if supplied
        if (onSuccess) onSuccess(attempts);
      },
    },
  );
}
