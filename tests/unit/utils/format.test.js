import { describe, it, expect } from 'vitest';
import { getColor, formatValue } from '@/utils/format.js';
import { geneDetailsConfig } from '@/config/geneDetailsConfig.js';

describe('getColor', () => {
  const numericThresholds = {
    colorThresholds: { low: 0.2, medium: 0.5, high: 0.8 },
  };

  it.each([
    [0.1, 'error'],
    [0.2, 'warning'],
    [0.49, 'warning'],
    [0.8, 'success'],
    [1, 'success'],
  ])('maps the measured score %s to %s', (value, expected) => {
    expect(getColor(value, numericThresholds)).toBe(expected);
  });

  it('leaves a score between the medium and high bounds uncoloured', () => {
    expect(getColor(0.6, numericThresholds)).toBe('');
  });

  it('matches a text value against text thresholds', () => {
    expect(getColor('train', geneDetailsConfig.geneSet)).toBe('error');
    expect(getColor('none', geneDetailsConfig.geneSet)).toBe('success');
    expect(getColor('curated', geneDetailsConfig.geneSet)).toBe('');
  });

  it('ignores a threshold the configuration omits', () => {
    // evidenceCount configures no medium bound, so a count at or above the low
    // bound but below the high one stays uncoloured rather than warning.
    expect(getColor(3, geneDetailsConfig.evidenceCount)).toBe('');
    expect(getColor(1, geneDetailsConfig.evidenceCount)).toBe('error');
    expect(getColor(4, geneDetailsConfig.evidenceCount)).toBe('success');
  });

  it('reports an unavailable value as neutral', () => {
    expect(getColor(null, numericThresholds)).toBe('grey');
    expect(getColor('', numericThresholds)).toBe('grey');
  });

  it('falls back to the configured default colour without thresholds', () => {
    expect(getColor(0.5, { defaultColor: 'primary' })).toBe('primary');
    expect(getColor(0.5, {})).toBe('');
  });
});

describe('formatValue', () => {
  it('rounds a number to the configured precision', () => {
    expect(formatValue(0.8512, { format: 'number', round: 2 })).toBe('0.85');
    expect(formatValue(0.8512, { format: 'percent', round: 1 })).toBe('85.1%');
  });

  it('joins an array with the configured separator', () => {
    expect(formatValue(['a', 'b'], {})).toBe('a, b');
    expect(formatValue(['a', 'b'], { arraySeparator: ' | ' })).toBe('a | b');
  });

  it('returns the configured placeholder for an empty value', () => {
    expect(formatValue(null, { defaultValue: 'NA' })).toBe('NA');
    expect(formatValue(undefined, {})).toBe('');
  });
});
