// tests/unit/scoring/segregationHandling.test.js
import { describe, expect, it } from 'vitest';
import {
  calculateInheritanceScore,
  calculateNCS,
} from '@/utils/scoringUtils.js';
import {
  baseScores,
  noSegregationPatterns,
} from '@/config/inheritanceConfig.js';

// Denovo, Unknown and unphased compound heterozygous cases carry no segregation
// information: a trio or a single proband produces no informative meioses, so a
// supplied p-value must not move the inheritance score. The form hides the
// field for these patterns, but batch input and hand-edited URLs still reach
// calculateInheritanceScore.
describe('patterns without segregation evidence', () => {
  it('exempts exactly the three documented patterns', () => {
    expect(noSegregationPatterns).toEqual([
      'Denovo',
      'Unknown',
      'Compound heterozygous (suspected)',
    ]);
  });

  it.each([
    ['Denovo', 0.95],
    ['Unknown', 0.1],
    ['Compound heterozygous (suspected)', 0.4],
  ])('ignores any supplied p-value for %s', (pattern, expected) => {
    expect(baseScores[pattern]).toBe(expected);
    for (const supplied of [0, 0.0005, 0.001, 0.01, 0.5, 0.95, 1]) {
      expect(calculateInheritanceScore(pattern, supplied)).toBeCloseTo(
        expected,
        10,
      );
      expect(calculateInheritanceScore(pattern, String(supplied))).toBeCloseTo(
        expected,
        10,
      );
    }
  });

  it.each([
    ['Denovo', 0.95],
    ['Unknown', 0.1],
    ['Compound heterozygous (suspected)', 0.4],
  ])('still applies no missing-data penalty for %s', (pattern, expected) => {
    for (const missing of [null, undefined, '', '   ']) {
      expect(calculateInheritanceScore(pattern, missing)).toBeCloseTo(
        expected,
        10,
      );
    }
  });

  it('ignores out-of-range input for exempt patterns instead of throwing', () => {
    expect(calculateInheritanceScore('Denovo', 1.5)).toBeCloseTo(0.95, 10);
    expect(calculateInheritanceScore('Unknown', -0.1)).toBeCloseTo(0.1, 10);
    expect(
      calculateInheritanceScore('Compound heterozygous (suspected)', 'abc'),
    ).toBeCloseTo(0.4, 10);
  });

  it('keeps validating segregation for patterns that use it', () => {
    expect(() =>
      calculateInheritanceScore('Inherited dominant', 1.5),
    ).toThrow();
    expect(() =>
      calculateInheritanceScore('Homozygous recessive', -0.1),
    ).toThrow();
    expect(calculateInheritanceScore('Inherited dominant', 0.001)).toBeCloseTo(
      1,
      10,
    );
  });

  it('does not inflate the NCS of an unknown-inheritance case', () => {
    // Gene 0.95 and variant 0.93 contribute 7.52; the inheritance component
    // must stay at 0.1 x 2 = 0.2 instead of being boosted to 1.0 x 2 = 2.0.
    const inheritance = calculateInheritanceScore('Unknown', 0.001);
    expect(calculateNCS(0.95, 0.93, inheritance)).toBeCloseTo(7.72, 10);
  });
});
