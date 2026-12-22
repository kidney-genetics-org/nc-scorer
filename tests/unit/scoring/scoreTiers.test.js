// tests/unit/scoring/scoreTiers.test.js
import { describe, expect, it } from 'vitest';
import {
  calculateNCS,
  formatScoreForTier,
  resolveScoreTier,
  snapScore,
} from '@/utils/scoringUtils.js';
import { scoreInterpretationConfig } from '@/config/scoreInterpretationConfig.js';

const [low, moderate, high] = scoreInterpretationConfig.ranges;

describe('priority tier resolution', () => {
  it('absorbs IEEE-754 drift in the weighted 4/4/2 sum', () => {
    // 0.59 x 4 + 1 x 4 + 0.32 x 2 is exactly 7, but evaluates to
    // 6.999999999999999 in binary floating point.
    const drifted = calculateNCS(0.59, 1, 0.32);
    expect(drifted).toBeLessThan(7);
    expect(snapScore(drifted)).toBe(7);
    expect(resolveScoreTier(drifted)).toBe(high);
  });

  it.each([
    [0, low],
    [1.5, low],
    [2.999, low],
    [3, moderate],
    [6.9966, moderate],
    [6.999999999999999, high],
    [7, high],
    [9.999, high],
    [10, high],
  ])('places %s in its configured tier', (score, tier) => {
    expect(resolveScoreTier(score)).toBe(tier);
  });

  it('keeps the configured boundaries unchanged', () => {
    expect([low.min, low.max]).toEqual([0, 3]);
    expect([moderate.min, moderate.max]).toEqual([3, 7]);
    expect([high.min, high.max]).toEqual([7, 10]);
  });
});

describe('displayed score agreement', () => {
  it.each([
    [6.9966, '6.99'],
    [2.9999, '2.99'],
    [6.999999999999999, '7.00'],
    [7, '7.00'],
    [3, '3.00'],
    [0, '0.00'],
    [9.999, '10.00'],
    [10, '10.00'],
    [4.567, '4.57'],
  ])('formats %s as %s', (score, expected) => {
    expect(formatScoreForTier(score)).toBe(expected);
  });

  it('never shows a number that belongs to another tier', () => {
    for (let hundredths = 0; hundredths <= 1000; hundredths += 1) {
      for (const offset of [-0.004, -0.0001, 0, 0.0001, 0.004]) {
        const score = Math.min(10, Math.max(0, hundredths / 100 + offset));
        const tier = resolveScoreTier(score);
        const shown = Number(formatScoreForTier(score));
        expect(shown).toBeGreaterThanOrEqual(tier.min);
        if (tier !== high) {
          expect(shown).toBeLessThan(tier.max);
        }
      }
    }
  });
});
