// src/utils/format.js

/**
 * Maps semantic color names to Vuetify theme colors
 */
const colorMap = {
  negative: 'error',
  warning: 'warning',
  positive: 'success',
  neutral: 'grey',

  // Legacy color mappings for backward compatibility
  red: 'error',
  yellow: 'warning',
  green: 'success',
};

/**
 * Compare a numeric value against a threshold.
 *
 * A threshold is configured as a number for numeric fields and as a string for
 * text fields, and may be omitted entirely. `Number()` reproduces the coercion
 * the relational operators already performed: an absent or non-numeric
 * threshold yields `NaN`, and every comparison with `NaN` is false.
 *
 * @param {number} value - The numeric value being coloured
 * @param {number|string|undefined} threshold - The configured bound
 * @returns {boolean} - True when the value is below the threshold
 */
const isBelow = (value, threshold) => value < Number(threshold);

/**
 * Compare a numeric value against a threshold it has to reach.
 *
 * @param {number} value - The numeric value being coloured
 * @param {number|string|undefined} threshold - The configured bound
 * @returns {boolean} - True when the value reaches the threshold
 */
const isAtLeast = (value, threshold) => value >= Number(threshold);

/**
 * Get the appropriate color for a value based on configuration thresholds
 *
 * @param {any} value - The value to evaluate
 * @param {import('@/types.js').DisplayFieldConfig} [config={}] - Configuration object containing color thresholds
 * @returns {string} - The color to use, mapped to Vuetify theme
 */
export const getColor = (value, config = {}) => {
  // If value is null/undefined/empty string, return neutral or default color
  if (value === null || value === undefined || value === '') {
    return colorMap.neutral || '';
  }

  if (config.colorThresholds) {
    let result = '';

    if (typeof value === 'number') {
      if (isBelow(value, config.colorThresholds.low)) {
        result = 'negative';
      } else if (isBelow(value, config.colorThresholds.medium)) {
        result = 'warning';
      } else if (isAtLeast(value, config.colorThresholds.high)) {
        result = 'positive';
      }
    } else if (typeof value === 'string') {
      if (value === config.colorThresholds.low) {
        result = 'negative';
      } else if (value === config.colorThresholds.medium) {
        result = 'warning';
      } else if (value === config.colorThresholds.high) {
        result = 'positive';
      }
    }

    // Map the semantic color to theme color
    return result ? colorMap[result] || result : config.defaultColor || '';
  }

  return config.defaultColor || '';
};

/**
 * Format a value according to configuration
 *
 * @param {any} value - The value to format
 * @param {import('@/types.js').DisplayFieldConfig} [config={}] - Configuration object
 * @returns {string|number} - The formatted value
 */
export const formatValue = (value, config = {}) => {
  // Handle null/undefined/empty values
  if (value === null || value === undefined || value === '') {
    return config.defaultValue !== undefined ? config.defaultValue : '';
  }

  // Format numbers
  if (config.format === 'number' && typeof value === 'number') {
    return value.toFixed(config.round || 0);
  }

  // Format percentages
  if (config.format === 'percent' && typeof value === 'number') {
    return `${(value * 100).toFixed(config.round || 0)}%`;
  }

  // Format arrays
  if (Array.isArray(value)) {
    return value.join(config.arraySeparator || ', ');
  }

  return value;
};
