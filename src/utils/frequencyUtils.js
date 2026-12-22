/**
 * Utilities for reading population frequencies out of variant annotations.
 *
 * VEP reports frequencies per co-located variant and per allele. Scoring takes
 * the maximum across every record (see the `max:` aggregators in the variant
 * score configuration), so display and export must read the same way: taking
 * only the first record hides the frequencies of a variant whose first
 * co-located entry is an HGMD or COSMIC record without any.
 */

/**
 * Collect the maximum frequency per population field across all co-located
 * variants and alleles of one annotation.
 *
 * @param {Object|null} annotation - A single VEP annotation object.
 * @returns {Object|null} Map of frequency field to maximum value, or null when
 *   the annotation carries no frequency data at all.
 */
export function extractMaxFrequencies(annotation) {
  const colocated = annotation?.colocated_variants;
  if (!Array.isArray(colocated)) return null;

  const maxima = {};
  let found = false;

  for (const record of colocated) {
    const frequencies = record?.frequencies;
    if (!frequencies || typeof frequencies !== 'object') continue;
    for (const perAllele of Object.values(frequencies)) {
      if (!perAllele || typeof perAllele !== 'object') continue;
      for (const [field, rawValue] of Object.entries(perAllele)) {
        const value = Number(rawValue);
        if (!Number.isFinite(value)) continue;
        found = true;
        if (!(field in maxima) || value > maxima[field]) {
          maxima[field] = value;
        }
      }
    }
  }

  return found ? maxima : null;
}

/**
 * Format a frequency for display without collapsing rare alleles to "0.00".
 * Values at or above 0.001 keep three significant digits; smaller non-zero
 * values are shown in scientific notation.
 *
 * @param {number|string|null|undefined} value - Frequency value.
 * @returns {string|null} Display string, or null when there is no value.
 */
export function formatFrequencyValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  if (numeric === 0) return '0';
  if (Math.abs(numeric) < 0.001) return numeric.toExponential(2);
  return String(Number(numeric.toPrecision(3)));
}

/**
 * Format every field of a frequency map for display.
 *
 * @param {Object|null} frequencies - Map of frequency field to value.
 * @returns {Object|null} Map of frequency field to display string.
 */
export function formatFrequencyMap(frequencies) {
  if (!frequencies || typeof frequencies !== 'object') return null;
  const formatted = {};
  for (const [field, value] of Object.entries(frequencies)) {
    formatted[field] = formatFrequencyValue(value);
  }
  return formatted;
}

/**
 * Report which gnomAD frequency features the variant score had to impute.
 *
 * Absent gnomAD frequencies default to 0 in the scoring config, matching the
 * published model's zero fill. gnomADe is the most influential feature in that
 * model, so an export that flags an imputed CADD score and stays silent about
 * an imputed frequency misrepresents how the score was reached.
 *
 * @param {Object|null} frequencies - Maximum frequencies per field.
 * @returns {string} 'No', or the names of the fields that were defaulted.
 */
export function gnomadDefaultUsed(frequencies) {
  const labels = { gnomade: 'gnomADe', gnomadg: 'gnomADg' };
  const defaulted = Object.entries(labels)
    .filter(([field]) => !Number.isFinite(Number(frequencies?.[field])))
    .map(([, label]) => label);
  return defaulted.length === 0 ? 'No' : defaulted.join(', ');
}
