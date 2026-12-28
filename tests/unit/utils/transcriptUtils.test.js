import { describe, expect, it } from 'vitest';
import {
  formatTranscriptOptions,
  prioritizeTranscript,
} from '@/utils/transcriptUtils.js';

const transcripts = [
  { transcript_id: 'PLUS', impact: 'HIGH', mane: ['MANE_Plus_Clinical'] },
  { transcript_id: 'SELECT', impact: 'LOW', mane: ['MANE_Select'] },
  { transcript_id: 'STRING', impact: 'MODIFIER', mane: 'MANE_Select' },
  { transcript_id: 'NONE', impact: 'MODERATE' },
];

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
