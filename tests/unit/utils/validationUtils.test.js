import { describe, it, expect } from 'vitest';
import {
  normalizeVariant,
  validateSegregation,
  validateVariant,
} from '@/utils/validationUtils.js';

describe('validateVariant', () => {
  it.each([
    'ENST00000262304.9:c.11935C>T',
    'ENST00000262304:c.11935C>T',
    'ENST00000366667.8(PKD1):c.100A>G',
    'NM_001009944.3:c.11935C>T',
    'NM_001009944.3(PKD1):c.11935C>T',
    'NM_000059.4(BRCA2):c.5946del',
    'NM_001009944:c.11935C>T',
    'NC_000016.10:g.2090952G>A',
    '1-55051215-G-GA',
    'chr1:55051215:G:GA',
    'chr1:12345 A>G',
    '1:12345 A>G',
    '1:12345:A>G',
    'chrX:153296777:C>T',
    '1:12345:AT>GC',
    '1:12345 N>G',
  ])('accepts the resolvable variant format %s', (value) => {
    expect(validateVariant(value)).toBe(true);
  });

  it.each([
    'PKD1',
    '',
    'ENST:c.1A>T',
    'NM_001009944.3():c.11935C>T',
    '1-55051215-G',
    '1:12345 >G',
    '1:12345 A>',
    '1:12345 delA',
    '1:12345:delA',
  ])('rejects the unusable input %s', (value) => {
    expect(validateVariant(value)).not.toBe(true);
  });
});

describe('normalizeVariant', () => {
  it('keeps a versioned Ensembl transcript intact while stripping whitespace', () => {
    expect(normalizeVariant(' ENST00000262304.9:c.119 35C>T ')).toBe(
      'ENST00000262304.9:c.11935C>T',
    );
  });

  it('standardizes VCF delimiters and drops the chr prefix', () => {
    expect(normalizeVariant('chr1:55051215:G:GA')).toBe('1-55051215-G-GA');
  });

  it('keeps parenthesized gene symbols in HGVS intact while stripping whitespace', () => {
    expect(normalizeVariant(' NM_001009944.3(PKD1):c.119 35C>T ')).toBe(
      'NM_001009944.3(PKD1):c.11935C>T',
    );
    expect(normalizeVariant('ENST00000366667.8(PKD1):c.100A>G')).toBe(
      'ENST00000366667.8(PKD1):c.100A>G',
    );
  });

  it.each([
    ['chr1:12345 A>G', '1-12345-A-G'],
    ['1:12345 A>G', '1-12345-A-G'],
    ['1:12345:A>G', '1-12345-A-G'],
    ['chrX:153296777:C>T', 'X-153296777-C-T'],
    ['chr1:12345 AT>GC', '1-12345-AT-GC'],
    ['1:12345 N>G', '1-12345-N-G'],
  ])('normalizes clinical coordinate syntax %s to %s', (input, expected) => {
    const normalized = normalizeVariant(input);
    expect(normalized).toBe(expected);
    expect(validateVariant(normalized)).toBe(true);
  });
});

describe('validateSegregation', () => {
  it.each(['', null, undefined, 0, 1, '0.05'])(
    'accepts the empty or in-range p-value %s',
    (value) => {
      expect(validateSegregation(value)).toBe(true);
    },
  );

  it('names the field a p-value when it is not a number', () => {
    expect(validateSegregation('abc')).toBe(
      'Segregation p-value must be a number',
    );
  });

  it('names the field a p-value when it is out of range', () => {
    expect(validateSegregation(1.5)).toBe(
      'Segregation p-value must be between 0 and 1',
    );
  });
});
