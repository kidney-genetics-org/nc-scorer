/**
 * Utility functions for form validation
 * Focuses on reusable validation rules for the application
 */

// VCF format (supporting multiple delimiter styles and optional chr prefix)
const VCF_REGEX =
  /^(chr)?(\d+|[XY]|MT?)([-:\s])(\d+)\3([ACGTN]+)\3([ACGTN]+)$/i;

// Clinical coordinate syntax: chr1:12345 A>G, 1:12345 A>G, 1:12345:A>G, chrX:153296777:C>T
// Accepts strict [ACGTN]+>[ACGTN]+ substitutions/MNVs and rejects anchorless indels.
const CLINICAL_COORD_REGEX =
  /^(?:chr)?(\d+|[XY]|MT?):(\d+)(?::|\s+)([ACGTN]+)>([ACGTN]+)$/i;

// HGVS format (RefSeq or Ensembl transcripts/proteins, with optional parenthesized gene symbol)
const HGVS_PREFIX_REGEX =
  /^(?:[A-Z]+_\d+(?:\.\d+)?|ENS[TP]\d+(?:\.\d+)?)(?:\([A-Za-z0-9_-]+\))?(?::|\.)(?:c|g|p|m|n|r)\./i;
const HGVS_REGEX =
  /^(?:[A-Z]+_\d+(?:\.\d+)?|ENS[TP]\d+(?:\.\d+)?)(?:\([A-Za-z0-9_-]+\))?(?::|\.)(?:c|g|p|m|n|r)\.[^:]+$/i;

/**
 * Normalize a variant input to the standard format for submission
 * Converts different VCF and clinical coordinate formats to hyphen-separated format
 * Strips whitespace from transcript (HGVS) inputs
 * @param {string} value - The variant string to normalize
 * @returns {string} - The normalized variant string
 */
export const normalizeVariant = (value) => {
  if (!value) return value;

  // Clean up any leading/trailing whitespace
  const normalized = value.trim();

  // Check if it's a VCF format (supporting multiple delimiter styles and optional chr prefix)
  const vcfMatch = normalized.match(VCF_REGEX);

  if (vcfMatch) {
    // Extract components and standardize to hyphen format
    // Remove 'chr' prefix if present
    const chrom = vcfMatch[2];
    const pos = vcfMatch[4];
    const ref = vcfMatch[5];
    const alt = vcfMatch[6];

    // Construct standardized hyphen-separated format
    return `${chrom}-${pos}-${ref}-${alt}`;
  }

  // Check if it's a clinical coordinate format (e.g., chr1:12345 A>G, 1:12345:A>G)
  const clinicalCoordMatch = normalized.match(CLINICAL_COORD_REGEX);

  if (clinicalCoordMatch) {
    const chrom = clinicalCoordMatch[1].toUpperCase();
    const pos = clinicalCoordMatch[2];
    const ref = clinicalCoordMatch[3].toUpperCase();
    const alt = clinicalCoordMatch[4].toUpperCase();

    return `${chrom}-${pos}-${ref}-${alt}`;
  }

  // If it's a transcript-based format (HGVS), just remove all whitespace
  if (HGVS_PREFIX_REGEX.test(normalized)) {
    // Remove all whitespace from HGVS notation
    return normalized.replace(/\s+/g, '');
  }

  // If it doesn't match any known format, return as is
  return normalized;
};

/**
 * Validate a variant input in VCF, clinical coordinate, or HGVS format
 * Supports multiple VCF formats: "1-55051215-G-GA", "1:55051215:G:GA", "1 55051215 G GA", "chr1-55051215-G-GA"
 * Supports clinical coordinates: "chr1:12345 A>G", "1:12345:A>G"
 * Supports HGVS with optional parenthesized gene symbol: "NM_001009944.3(PKD1):c.11935C>T"
 * @param {string} value - The variant string to validate
 * @returns {boolean|string} - True if valid, error message string if invalid
 */
export const validateVariant = (value) => {
  if (!value) return 'Variant is required';

  if (
    VCF_REGEX.test(value) ||
    CLINICAL_COORD_REGEX.test(value) ||
    HGVS_REGEX.test(value)
  ) {
    return true;
  }

  return 'Please enter a valid variant in VCF format (e.g., 1-55051215-G-GA, chr1:55051215:G:GA) or HGVS format (e.g., NM_001009944.3:c.11935C>T)';
};

/**
 * Validate a segregation p-value
 * @param {string|number} value - The segregation p-value to validate
 * @returns {boolean|string} - True if valid, error message string if invalid
 */
export const validateSegregation = (value) => {
  // Allow empty value (validation for required is handled separately)
  if (value === '' || value === null || value === undefined) return true;

  // Convert to number for validation
  const numValue = Number(value);

  // Check if it's a valid number
  if (isNaN(numValue)) {
    return 'Segregation p-value must be a number';
  }

  // Check range (0 to 1 inclusive)
  if (numValue < 0 || numValue > 1) {
    return 'Segregation p-value must be between 0 and 1';
  }

  return true;
};

/**
 * Validation rule to check if field is required
 * @param {*} value - The value to check
 * @returns {boolean|string} - True if valid, error message if invalid
 */
export const required = (value) => {
  return (
    (value !== null && value !== undefined && value !== '') ||
    'This field is required'
  );
};
