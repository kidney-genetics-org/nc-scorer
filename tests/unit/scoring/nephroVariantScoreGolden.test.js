// tests/unit/scoring/nephroVariantScoreGolden.test.js
// Golden values for the Nephro Variant Score (N-VS) logistic regression.
//
// The inequality tests elsewhere in this directory only compare scores against
// each other, so the fitted constants were unpinned: changing the intercept
// from -36.30796 to -34.30796 moved a missense example from 0.43 to 0.85 while
// the whole suite still passed. The constants below were refitted from the
// public training data (kidney-genetics-org/nephro_candidate_score, test AUC
// 0.99422) and every expected output was recomputed from the committed
// formula. Treat a failure here as an unreviewed model change, not as a test
// to update.
import { describe, expect, it } from 'vitest';
import formulaConfig from '@/config/scoring/nephro_variant_score/formula_config.json';

const formula = formulaConfig.formulas.annotationLevel[0].nephro_variant_score;

const evaluate = (variables, expression = formula) =>
  new Function(...Object.keys(variables), `return ${expression}`)(
    ...Object.values(variables),
  );

const score = (
  { consequence, cadd, impact, gnomade = 0, gnomadg = 0 },
  expression = formula,
) =>
  evaluate(
    {
      gnomade_variant: gnomade,
      gnomadg_variant: gnomadg,
      consequence_terms_variant: [consequence],
      cadd_phred_variant: cadd,
      impact_variant: [impact],
    },
    expression,
  );

describe('N-VS fitted constants', () => {
  it('pins every fitted constant, in order, in the committed formula', () => {
    expect(formula.match(/-?\d+\.\d+/g)).toEqual([
      '-36.30796', // intercept
      '0.00658', // gnomADe mean
      '0.05959', // gnomADe standard deviation
      '-309.33539', // gnomADe coefficient
      '0.02425', // gnomADg mean
      '0.11003', // gnomADg standard deviation
      '-2.54581', // gnomADg coefficient
      '0.24333', // missense mean
      '0.42909', // missense standard deviation
      '-1.14313', // missense coefficient
      '0.22931', // synonymous mean
      '0.42039', // synonymous standard deviation
      '-0.96418', // synonymous coefficient
      '0.06932', // stop_gained mean
      '0.25400', // stop_gained standard deviation
      '-0.40553', // stop_gained coefficient
      '0.13615', // frameshift mean
      '0.34295', // frameshift standard deviation
      '0.90216', // frameshift coefficient
      '12.47608', // CADD PHRED mean
      '11.78359', // CADD PHRED standard deviation
      '2.68520', // CADD PHRED coefficient
      '2.49999', // IMPACT mean
      '1.11804', // IMPACT standard deviation
      '3.14822', // IMPACT coefficient
    ]);
  });

  it('keeps each constant in its own standardized term', () => {
    for (const term of [
      '(-36.30796)',
      '((gnomade_variant - 0.00658) / 0.05959) * (-309.33539)',
      '((gnomadg_variant - 0.02425) / 0.11003) * (-2.54581)',
      '- 0.24333) / 0.42909 * (-1.14313)',
      '- 0.22931) / 0.42039 * (-0.96418)',
      '- 0.06932) / 0.25400 * (-0.40553)',
      '- 0.13615) / 0.34295 * (0.90216)',
      '((cadd_phred_variant - 12.47608) / 11.78359) * 2.68520',
      '- 2.49999) / 1.11804) * 3.14822',
    ]) {
      expect(formula).toContain(term);
    }
  });

  it('pins the ordinal IMPACT encoding', () => {
    expect(formula).toContain(
      "{ 'HIGH': 4, 'MODERATE': 3, 'LOW': 2, 'MODIFIER': 1 }",
    );
  });
});

describe('N-VS golden outputs', () => {
  // Recomputed from the committed formula; gnomADe = gnomADg = 0 unless stated.
  it.each([
    [
      'missense, CADD 25, MODERATE',
      { consequence: 'missense_variant', cadd: 25, impact: 'MODERATE' },
      0.71804478,
    ],
    [
      'synonymous, CADD 8, LOW',
      { consequence: 'synonymous_variant', cadd: 8, impact: 'LOW' },
      0.00456661,
    ],
    [
      'stop_gained, CADD 35, HIGH',
      { consequence: 'stop_gained', cadd: 35, impact: 'HIGH' },
      0.99917301,
    ],
    [
      'frameshift, CADD 30, HIGH',
      { consequence: 'frameshift_variant', cadd: 30, impact: 'HIGH' },
      0.99996226,
    ],
    [
      'missense, CADD 25, MODERATE, both gnomAD 0.001',
      {
        consequence: 'missense_variant',
        cadd: 25,
        impact: 'MODERATE',
        gnomade: 0.001,
        gnomadg: 0.001,
      },
      0.01366153,
    ],
    [
      'missense, CADD 7.226 (default), MODERATE',
      { consequence: 'missense_variant', cadd: 7.226, impact: 'MODERATE' },
      0.04247288,
    ],
    [
      'missense, CADD 7.226, LOW (all configured defaults)',
      { consequence: 'missense_variant', cadd: 7.226, impact: 'LOW' },
      0.00264793,
    ],
    [
      'intron, CADD 20, MODIFIER',
      { consequence: 'intron_variant', cadd: 20, impact: 'MODIFIER' },
      0.04022561,
    ],
  ])('scores %s', (_label, input, expected) => {
    expect(score(input)).toBeCloseTo(expected, 6);
  });

  it('treats a scalar consequence and impact exactly like one-element arrays', () => {
    expect(
      evaluate({
        gnomade_variant: 0,
        gnomadg_variant: 0,
        consequence_terms_variant: 'missense_variant',
        cadd_phred_variant: 25,
        impact_variant: 'MODERATE',
      }),
    ).toBeCloseTo(0.71804478, 6);
  });

  it('leaves the score unavailable without a consequence term', () => {
    expect(
      evaluate({
        gnomade_variant: 0,
        gnomadg_variant: 0,
        consequence_terms_variant: [],
        cadd_phred_variant: 25,
        impact_variant: ['MODERATE'],
      }),
    ).toBe(null);
  });

  it('fails on a shifted intercept, which comparison-only tests do not', () => {
    const shifted = formula.replace('(-36.30796)', '(-34.30796)');
    expect(shifted).not.toBe(formula);
    const moved = score(
      { consequence: 'missense_variant', cadd: 25, impact: 'MODERATE' },
      shifted,
    );
    expect(moved).toBeGreaterThan(0.85);
    expect(Math.abs(moved - 0.71804478)).toBeGreaterThan(0.1);
  });
});
