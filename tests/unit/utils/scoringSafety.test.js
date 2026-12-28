import { describe, expect, it } from 'vitest';
import {
  calculateNCS,
  calculateInheritanceScore,
  resolveInheritance,
  safeParseScore,
} from '@/utils/scoringUtils.js';

describe('scoring input boundaries', () => {
  it.each([-0.1, 1.1, Infinity, NaN])(
    'rejects invalid NCS sub-score %s',
    (invalid) => {
      expect(calculateNCS(invalid, 1, 1)).toBe(0);
      expect(calculateNCS(1, invalid, 1)).toBe(0);
      expect(calculateNCS(1, 1, invalid)).toBe(0);
    },
  );

  it.each(['Infinity', Infinity, -Infinity])(
    'does not parse non-finite scores: %s',
    (input) => {
      expect(safeParseScore(input, 0.2)).toBe(0.2);
    },
  );

  it('treats whitespace segregation as missing instead of maximal evidence', () => {
    expect(calculateInheritanceScore('Inherited dominant', '  ')).toBeCloseTo(
      0.32,
    );
  });

  it.each(['constructor', 'X-linked', 'maternal', '', undefined])(
    'refuses to score the unrecognised inheritance pattern %s',
    (label) => {
      expect(() => calculateInheritanceScore(label, 1)).toThrow(
        'Unrecognised inheritance pattern',
      );
    },
  );

  it.each([
    [' inherited_DOMINANT ', 'Inherited dominant'],
    ['De novo', 'Denovo'],
    ['compound heterozygous (Confirmed)', 'Compound heterozygous (confirmed)'],
    // Split into two patterns with different scores, so no single successor.
    ['X-linked', null],
    ['Compound heterozygous', null],
    ['constructor', null],
    ['__proto__', null],
  ])('resolves the inheritance label %s to %s', (text, expected) => {
    const { inheritance, error } = resolveInheritance(text);
    expect(inheritance).toBe(expected);
    expect(Boolean(error)).toBe(expected === null);
  });
});
