import { describe, expect, it } from 'vitest';
import {
  findRefMismatch,
  formatTranscriptOptions,
  getAlleleNotice,
  prioritizeTranscript,
} from '@/utils/transcriptUtils.js';

const transcripts = [
  { transcript_id: 'PLUS', impact: 'HIGH', mane: ['MANE_Plus_Clinical'] },
  { transcript_id: 'SELECT', impact: 'LOW', mane: ['MANE_Select'] },
  { transcript_id: 'STRING', impact: 'MODIFIER', mane: 'MANE_Select' },
  { transcript_id: 'NONE', impact: 'MODERATE' },
];

describe('identifiers with several alleles', () => {
  const allele = (originalInput, variantKey) => ({ originalInput, variantKey });

  it('names the scored allele and the others', () => {
    const annotations = [
      allele('rs334', '11-5227002-T-A'),
      allele('rs334', '11-5227002-T-C'),
      allele('rs1', '1-1-A-C'),
    ];
    expect(getAlleleNotice(annotations, 'rs334')).toBe(
      'rs334 stands for several alleles: 11-5227002-T-A, 11-5227002-T-C. Only 11-5227002-T-A was scored; enter the coordinates of the allele you mean.',
    );
    expect(getAlleleNotice(annotations, 'rs1')).toBe('');
    expect(getAlleleNotice(undefined, 'rs1')).toBe('');
  });
});

describe('findRefMismatch', () => {
  it.each([
    ['T', 'C', { given: 'T', used: 'C' }],
    ['T', 'T', null],
    // CFTR c.1521_1523del: VEP shifts the deletion along its repeat.
    ['TCT', 'CTT', null],
    ['TCT', 'CTG', { given: 'TCT', used: 'CTG' }],
  ])(
    'compares submitted %s with reference %s',
    (given_ref, used_ref, result) => {
      expect(findRefMismatch([{}, { given_ref, used_ref }])).toEqual(result);
    },
  );
});

describe('MANE Select transcripts', () => {
  it('preselects MANE Select over a higher-impact MANE Plus Clinical', () => {
    expect(prioritizeTranscript(transcripts).transcript_id).toBe('SELECT');
  });

  it('falls back to impact when only MANE Plus Clinical is present', () => {
    const [plus, , , none] = transcripts;
    expect(
      prioritizeTranscript([{ ...plus, impact: 'LOW' }, none]).transcript_id,
    ).toBe('NONE');
  });

  it('stars only MANE Select', () => {
    expect(
      formatTranscriptOptions(transcripts).map(({ title, mane }) => [
        title,
        mane,
      ]),
    ).toEqual([
      ['PLUS', false],
      ['SELECT ★', true],
      ['STRING ★', true],
      ['NONE', false],
    ]);
  });
});
