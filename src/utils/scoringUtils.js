// src/utils/scoringUtils.js
// Centralized scoring logic for batch processing and component reuse

import {
  baseScores,
  scoringParameters,
  noSegregationPatterns,
  missingSegregationPenalty,
} from '@/config/inheritanceConfig.js';
import { scoreInterpretationConfig } from '@/config/scoreInterpretationConfig.js';

/**
 * Smallest score difference treated as real evidence. The weighted 4/4/2 sum is
 * exact in decimal but not in binary floating point: gene 0.59, variant 1 and
 * inheritance 0.32 produce 6.999999999999999 instead of 7, which would read as
 * Moderate Priority.
 */
const SCORE_SNAP_DECIMALS = 9; // a tolerance of 1e-9

/**
 * Computes the final genetic variant score based on a base inheritance score and a segregation p-value.
 *
 * The function uses a negative-log transformation of the p-value to boost
 * the base score toward 1.0 for very low p-values (i.e. strong segregation evidence).
 *
 * @param {number} baseScore - Base inheritance pattern score (must be between 0 and 1).
 * @param {number} [pValue=1] - Segregation p-value (must be between 0 and 1). Defaults to 1 (i.e. no added evidence).
 * @param {number} [gamma=0.001] - Threshold p-value for maximal evidence.
 * @param {number} [epsilon=1e-10] - Small floor to avoid logarithm of zero.
 * @returns {number} - Final inheritance score, scaled between baseScore and 1.0.
 * @throws {Error} - If baseScore or pValue are out of the [0,1] range.
 */
function computeVariantScore(
  baseScore,
  pValue = 1,
  gamma = 0.001,
  epsilon = 1e-10,
) {
  if (
    typeof baseScore !== 'number' ||
    !Number.isFinite(baseScore) ||
    baseScore < 0 ||
    baseScore > 1
  ) {
    throw new Error('baseScore must be between 0 and 1');
  }
  if (
    typeof pValue !== 'number' ||
    !Number.isFinite(pValue) ||
    pValue < 0 ||
    pValue > 1
  ) {
    throw new Error('pValue must be between 0 and 1');
  }
  if (
    typeof gamma !== 'number' ||
    !Number.isFinite(gamma) ||
    gamma <= 0 ||
    gamma >= 1
  ) {
    throw new Error('gamma must be between 0 and 1 (exclusive)');
  }
  const adjustedP = Math.max(pValue, epsilon);
  const numerator = -Math.log(adjustedP);
  const denominator = -Math.log(gamma);
  let rawFactor = numerator / denominator;
  if (rawFactor > 1) {
    rawFactor = 1;
  }
  return baseScore + (1 - baseScore) * rawFactor;
}

/** Collapse case, hyphens, underscores and repeated whitespace for matching. */
const inheritanceLookupKey = (label) =>
  String(label)
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Map of accepted spellings to their canonical inheritance key. Built from the
 * documented labels so a configuration change cannot leave this list stale.
 *
 * The former labels "X-linked" and "Compound heterozygous" are absent on
 * purpose: each was split into two patterns with different scores.
 */
const INHERITANCE_ALIASES = new Map(
  Object.keys(baseScores).map((label) => [inheritanceLookupKey(label), label]),
);
INHERITANCE_ALIASES.set('de novo', 'Denovo');

/**
 * Resolve user-supplied inheritance text to a canonical key.
 *
 * @param {string} text - Raw inheritance text from a form, link or batch line.
 * @param {string[]} [labels] - Labels to suggest when the text is unrecognised.
 * @returns {{ inheritance: string|null, error: string }} Canonical key, or an
 *   error without a final period, so callers can add how to correct it.
 */
export function resolveInheritance(text, labels = Object.keys(baseScores)) {
  const inheritance = INHERITANCE_ALIASES.get(inheritanceLookupKey(text));
  if (inheritance) return { inheritance, error: '' };
  return {
    inheritance: null,
    error: `Unrecognised inheritance pattern "${String(text).trim()}". Use one of: ${labels.join(', ')} (case-insensitive; "de novo" is accepted for Denovo)`,
  };
}

/**
 * Calculates the final inheritance score from a pattern and segregation p-value.
 * This is extracted from InheritanceCard.vue for reuse in batch processing.
 *
 * Implements penalty for missing segregation data when it's expected:
 * - If segregation is null/missing and the inheritance pattern requires segregation data,
 *   the final score is penalized by multiplying with missingSegregationPenalty
 * - This reflects increased uncertainty when expected evidence is not provided
 *
 * Patterns listed in `noSegregationPatterns` carry no segregation information,
 * so any supplied p-value is ignored and no missing-data penalty applies.
 *
 * @param {string} inheritance - Canonical inheritance pattern (e.g., 'Denovo', 'Inherited dominant')
 * @param {string|number|null} segregation - Segregation p-value, or null if missing
 * @returns {number} - Final inheritance score (0-1 range)
 * @throws {Error} - If the pattern is not a canonical label or the p-value is invalid.
 */
export function calculateInheritanceScore(inheritance, segregation) {
  if (!Object.hasOwn(baseScores, inheritance)) {
    throw new Error(`Unrecognised inheritance pattern "${inheritance}"`);
  }
  const baseScore = baseScores[inheritance];

  // De novo, unknown and unphased compound heterozygous cases produce no
  // informative meioses, so segregation analysis is not available for them.
  // The pattern alone determines the score: a supplied p-value is ignored and
  // the missing-evidence penalty does not apply.
  if (noSegregationPatterns.includes(inheritance)) {
    return baseScore;
  }

  // Determine if segregation data was missing (null) or provided
  const isSegregationMissing =
    segregation === null ||
    segregation === undefined ||
    (typeof segregation === 'string' && segregation.trim() === '');

  // If data is missing, use a neutral p-value of 1 for the core calculation.
  // If provided, convert to a number.
  const pValueForCalculation = isSegregationMissing ? 1.0 : Number(segregation);

  // Check if a penalty should be applied for this inheritance type
  const penaltyShouldApply = isSegregationMissing;

  // Calculate the raw score
  const rawScore = computeVariantScore(
    baseScore,
    pValueForCalculation,
    scoringParameters.gamma,
    scoringParameters.epsilon,
  );

  // Apply the penalty only if the conditions are met
  return penaltyShouldApply ? rawScore * missingSegregationPenalty : rawScore;
}

/**
 * Calculates the final Nephro Candidate Score (NCS).
 * This is extracted from CombinedScoreCard.vue for reuse in batch processing.
 *
 * Formula: (Gene × 4 + Variant × 4 + Inheritance × 2)
 * Maximum possible score: 10 (when all component scores are 1.0)
 *
 * @param {number} geneScore - Gene score (0-1 range)
 * @param {number} variantScore - Variant score (0-1 range)
 * @param {number} inheritanceScore - Inheritance score (0-1 range)
 * @returns {number} - Final NCS score (0-10 range)
 */
export function calculateNCS(geneScore, variantScore, inheritanceScore) {
  if (
    ![geneScore, variantScore, inheritanceScore].every(
      (score) => Number.isFinite(score) && score >= 0 && score <= 1,
    )
  ) {
    return 0;
  }
  // Formula: (Gene × 4 + Variant × 4 + Inheritance × 2)
  return geneScore * 4 + variantScore * 4 + inheritanceScore * 2;
}

/**
 * Removes floating-point drift from a combined score before it is compared with
 * a tier boundary or rounded for display.
 *
 * @param {number} score - Combined score (0-10 range)
 * @returns {number} - The score snapped to SCORE_SNAP_DECIMALS decimals
 */
export function snapScore(score) {
  if (!Number.isFinite(score)) return score;
  const factor = 10 ** SCORE_SNAP_DECIMALS;
  return Math.round(score * factor) / factor;
}

/**
 * Resolves the configured priority tier for a combined score.
 * Boundaries stay as configured: [0, 3) Low, [3, 7) Moderate, [7, 10] High.
 *
 * @param {number} score - Combined score (0-10 range)
 * @returns {{min: number, max: number, label: string, color: string}} - Tier
 */
export function resolveScoreTier(score) {
  const { ranges } = scoreInterpretationConfig;
  const snapped = snapScore(score);
  const lastIndex = ranges.length - 1;
  return (
    ranges.find(
      (range, index) =>
        snapped >= range.min && (snapped < range.max || index === lastIndex),
    ) ?? ranges[0]
  );
}

/**
 * Formats a combined score so the number shown cannot contradict the tier label
 * shown beside it. Rounding to two decimals alone reports 6.9966 as "7.00"
 * next to "Moderate Priority"; the value is truncated towards its own tier
 * instead of rounded across the boundary.
 *
 * @param {number} score - Combined score (0-10 range)
 * @param {number} [round] - Decimal places, defaulting to the configured value
 * @returns {string} - Formatted score, or '' when no score is available
 */
export function formatScoreForTier(
  score,
  round = scoreInterpretationConfig.standardRounding,
) {
  if (!Number.isFinite(score)) return '';
  const snapped = snapScore(score);
  const tier = resolveScoreTier(snapped);
  const factor = 10 ** round;
  let shown = Math.round(snapped * factor) / factor;
  if (shown >= tier.max && snapped < tier.max) {
    shown = Math.floor(snapped * factor) / factor;
  }
  if (shown < tier.min) {
    shown = Math.ceil(snapped * factor) / factor;
  }
  return shown.toFixed(round);
}

/**
 * Validates that a score is within the expected 0-1 range
 * @param {number} score - Score to validate
 * @param {string} scoreName - Name of the score for error messages
 * @returns {number} - The validated score, or 0 if invalid
 */
export function validateScore(score, scoreName = 'score') {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    console.warn(`Invalid ${scoreName}: ${score}. Using 0 instead.`);
    return 0;
  }
  if (score < 0 || score > 1) {
    console.warn(
      `${scoreName} out of range [0,1]: ${score}. Clamping to valid range.`,
    );
    return Math.max(0, Math.min(1, score));
  }
  return score;
}

/**
 * Helper function to safely extract numeric scores from API responses
 * @param {any} value - Value to convert to number
 * @param {number} defaultValue - Default value if conversion fails
 * @returns {number} - Numeric score
 */
export function safeParseScore(value, defaultValue = 0) {
  if (value === null || value === undefined || value === '') {
    return defaultValue;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

/** Parse measured sub-scores without treating missing evidence as numeric zero. */
export function parseUnitScore(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
}
