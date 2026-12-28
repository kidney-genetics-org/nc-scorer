// src/api/referenceApi.js
import axios from 'axios';
import { logService } from '@/services/logService';
import { getEnsemblBaseUrl, normalizeAssembly } from '@/utils/assemblyUtils.js';
import { retryWithBackoff } from '@/utils/retry.js';
import { normalizeVariant } from '@/utils/validationUtils.js';

// Ensembl rejects larger POST /sequence/region bodies.
const MAX_REGIONS_PER_REQUEST = 50;

/**
 * Read the submitted reference allele and its Ensembl region.
 * @param {*} variant - Variant as submitted.
 * @returns {{given: string, region: string}|null} Null for non-coordinate input.
 */
function parseCoordinates(variant) {
  if (typeof variant !== 'string') return null;
  const match = normalizeVariant(variant)?.match(
    /^(\d+|X|Y|MT?)-(\d+)-([ACGT]+)-[ACGT]+$/i,
  );
  if (!match) return null;
  const chromosome = match[1].toUpperCase().replace(/^M$/, 'MT');
  const start = Number(match[2]);
  const given = match[3].toUpperCase();
  return {
    given,
    region: `${chromosome}:${start}..${start + given.length - 1}:1`,
  };
}

/**
 * Compare a submitted reference allele with the genome sequence.
 * @param {string} given - Submitted reference allele.
 * @param {string} [sequence] - Ensembl sequence; absent when unresolved.
 * @returns {{given: string, expected: string}|null} Null unless they differ.
 */
function findMismatch(given, sequence) {
  const expected = sequence?.toUpperCase();
  return expected && expected !== given ? { given, expected } : null;
}

const retryOptions = (signal) => ({ maxRetries: 2, initialDelay: 500, signal });

/**
 * Check the reference allele of a coordinate variant against the genome.
 *
 * VEP does not report a mismatch for intergenic or intronic positions, so
 * coordinates from the wrong assembly are scored without any sign of trouble.
 * The result is a warning only: failed or aborted lookups resolve to null.
 *
 * @param {string} variant - Variant as submitted, e.g. '16-2140953-G-A'.
 * @param {string} assembly - Genome assembly the variant is scored on.
 * @param {Object} [options={}] - Optional parameters.
 * @param {AbortSignal|null} [options.signal=null] - Cancels the lookup.
 * @param {Object|null} [options.apiCache=null] - Cache from useApiCache().
 * @returns {Promise<{given: string, expected: string}|null>} The mismatch, or null.
 */
export async function checkReferenceAllele(variant, assembly, options = {}) {
  const { signal = null, apiCache = null } = options;
  const canonicalAssembly = normalizeAssembly(assembly);
  const coordinates = parseCoordinates(variant);
  if (!canonicalAssembly || !coordinates) return null;
  const { given, region } = coordinates;

  const cacheKey = apiCache?.generateCacheKey('reference', region, {
    assembly: canonicalAssembly,
  });
  const cached = apiCache?.getCachedItem(cacheKey);
  if (cached) return findMismatch(given, cached.data);

  try {
    const { data } = await retryWithBackoff(
      () =>
        axios.get(
          `${getEnsemblBaseUrl(canonicalAssembly)}/sequence/region/human/${region}`,
          {
            params: { 'content-type': 'application/json' },
            timeout: 15000,
            signal,
          },
        ),
      retryOptions(signal),
    );
    if (data?.seq) apiCache?.setCachedItem(cacheKey, data.seq);
    return findMismatch(given, data?.seq);
  } catch (error) {
    if (!signal?.aborted)
      logService.warn('Reference allele check failed', error);
    return null;
  }
}

/**
 * Batch form of {@link checkReferenceAllele}.
 *
 * @param {string[]} variants - Variants as submitted.
 * @param {string} assembly - Genome assembly the variants are scored on.
 * @param {Object} [options={}] - Optional parameters.
 * @param {AbortSignal|null} [options.signal=null] - Cancels the lookups.
 * @returns {Promise<Map<string, {given: string, expected: string}>>} Mismatches
 *   by input variant; matching and unchecked variants are absent.
 */
export async function checkReferenceAlleles(variants, assembly, options = {}) {
  const { signal = null } = options;
  const mismatches = new Map();
  const canonicalAssembly = normalizeAssembly(assembly);
  if (!canonicalAssembly) return mismatches;

  const inputs = variants
    .map((variant) => ({ variant, ...parseCoordinates(variant) }))
    .filter(({ region }) => region);
  const regions = [...new Set(inputs.map(({ region }) => region))];
  const sequences = new Map();

  for (let i = 0; i < regions.length; i += MAX_REGIONS_PER_REQUEST) {
    if (signal?.aborted) break;
    try {
      const { data } = await retryWithBackoff(
        () =>
          axios.post(
            `${getEnsemblBaseUrl(canonicalAssembly)}/sequence/region/human`,
            { regions: regions.slice(i, i + MAX_REGIONS_PER_REQUEST) },
            { timeout: 15000, signal },
          ),
        retryOptions(signal),
      );
      // Unresolved regions are omitted, so match by the echoed query.
      for (const { query, seq } of data) sequences.set(query, seq);
    } catch (error) {
      if (!signal?.aborted)
        logService.warn('Batch reference allele check failed', error);
    }
  }

  for (const { variant, given, region } of inputs) {
    const mismatch = findMismatch(given, sequences.get(region));
    if (mismatch) mismatches.set(variant, mismatch);
  }
  return mismatches;
}
