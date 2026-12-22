import { describe, it, expect } from 'vitest';
import {
  extractMaxFrequencies,
  formatFrequencyMap,
  formatFrequencyValue,
  gnomadDefaultUsed,
} from '@/utils/frequencyUtils.js';

describe('extractMaxFrequencies', () => {
  it('reads past a leading record that carries no frequencies', () => {
    expect(
      extractMaxFrequencies({
        colocated_variants: [
          { id: 'CM1613', somatic: 1 },
          { id: 'rs73885319', frequencies: { G: { gnomadg: 0.0624 } } },
        ],
      }),
    ).toEqual({ gnomadg: 0.0624 });
  });

  it('takes the maximum across records and alleles', () => {
    expect(
      extractMaxFrequencies({
        colocated_variants: [
          { frequencies: { T: { gnomade: 0.0001, gnomadg: 0.002 } } },
          { frequencies: { T: { gnomade: 0.0048 }, A: { gnomade: 0.0002 } } },
        ],
      }),
    ).toEqual({ gnomade: 0.0048, gnomadg: 0.002 });
  });

  it('preserves a measured zero frequency', () => {
    expect(
      extractMaxFrequencies({
        colocated_variants: [{ frequencies: { T: { gnomade: 0 } } }],
      }),
    ).toEqual({ gnomade: 0 });
  });

  it.each([
    undefined,
    null,
    {},
    { colocated_variants: [] },
    { colocated_variants: [{ id: 'rs1' }] },
    { colocated_variants: [{ frequencies: { T: { gnomade: 'NA' } } }] },
  ])('returns null when no frequency evidence exists: %j', (annotation) => {
    expect(extractMaxFrequencies(annotation)).toBeNull();
  });
});

describe('formatFrequencyValue', () => {
  it.each([
    [0, '0'],
    [0.0624, '0.0624'],
    [0.0048, '0.0048'],
    [0.0011, '0.0011'],
    [0.0004, '4.00e-4'],
    [0.0006, '6.00e-4'],
    [1.626e-5, '1.63e-5'],
    [0.123456, '0.123'],
    [1, '1'],
  ])('keeps %s legible as %s', (value, expected) => {
    expect(formatFrequencyValue(value)).toBe(expected);
  });

  it.each([null, undefined, '', 'NA', NaN])(
    'returns null for missing or invalid input %s',
    (value) => {
      expect(formatFrequencyValue(value)).toBeNull();
    },
  );
});

describe('formatFrequencyMap', () => {
  it('formats every field and leaves missing maps null', () => {
    expect(formatFrequencyMap({ gnomade: 0.0004, gnomadg: 0 })).toEqual({
      gnomade: '4.00e-4',
      gnomadg: '0',
    });
    expect(formatFrequencyMap(null)).toBeNull();
  });
});

describe('gnomadDefaultUsed', () => {
  it.each([
    [{ gnomade: 0.001, gnomadg: 0.002 }, 'No'],
    [{ gnomade: 0, gnomadg: 0 }, 'No'],
    [{ gnomadg: 0.0624 }, 'gnomADe'],
    [{ gnomade: 0.0624 }, 'gnomADg'],
    [{ af: 0.1 }, 'gnomADe, gnomADg'],
    [null, 'gnomADe, gnomADg'],
    [{ gnomade: 'n/a' }, 'gnomADe, gnomADg'],
  ])('reports %j as %s', (frequencies, expected) => {
    expect(gnomadDefaultUsed(frequencies)).toBe(expected);
  });
});
