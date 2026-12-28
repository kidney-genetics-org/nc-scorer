/**
 * Utility functions for working with transcript data in variant annotations
 */

/**
 * VEP reports `mane` as an array that may name MANE Plus Clinical instead.
 */
function isManeSelect(transcript) {
  return [transcript.mane].flat().includes('MANE_Select');
}

/**
 * Whether two annotations describe one allele. An indel in a repeat has several
 * valid coordinate spellings, so equal HGVSc on a shared transcript counts too:
 * VEP shifts HGVS to one position whatever the input was.
 *
 * ponytail: outside transcripts there is no HGVSc, so two spellings of one
 * indel there are not matched; left-align against the reference if that matters.
 *
 * @param {Object} [first] - VEP annotation of the first variant.
 * @param {Object} [second] - VEP annotation of the second variant.
 * @returns {boolean} True when both resolve to the same allele.
 */
export function isSameAllele(first, second) {
  if (!first || !second) return false;
  if (
    first.variantKey &&
    first.variantKey.toUpperCase() === second.variantKey?.toUpperCase()
  )
    return true;
  const hgvsc = new Set(
    first.transcript_consequences?.map((tc) => tc.hgvsc).filter(Boolean),
  );
  return Boolean(
    second.transcript_consequences?.some((tc) => hgvsc.has(tc.hgvsc)),
  );
}

/**
 * Report a reference allele that differs from the one VEP annotated against.
 * VEP shifts an indel along its repeat, which only rotates the sequence
 * (TCT becomes CTT), so a rotation is not a mismatch.
 *
 * @param {Object[]} [transcripts] - Transcript consequences for one variant.
 * @returns {{given: string, used: string}|null} The first discrepancy found.
 */
export function findRefMismatch(transcripts) {
  for (const { given_ref: given, used_ref: used } of transcripts ?? []) {
    if (!given || !used) continue;
    const isRotation =
      given.length === used.length && (used + used).includes(given);
    if (!isRotation) return { given, used };
  }
  return null;
}

/**
 * Say which allele was scored when the submitted identifier has several, as most
 * rsIDs and protein changes do. Only the first annotation of an input is scored.
 *
 * @param {Object[]|undefined} annotations - Annotations of the whole response.
 * @param {string} submitted - Identifier as sent for analysis.
 * @returns {string} The notice, or '' when there is one allele.
 */
export function getAlleleNotice(annotations, submitted) {
  const alleles = [
    ...new Set(
      (annotations ?? [])
        .filter((annotation) => annotation?.originalInput === submitted)
        .map((annotation) => annotation.variantKey)
        .filter(Boolean),
    ),
  ];
  if (alleles.length < 2) return '';
  return `${submitted} stands for several alleles: ${alleles.join(', ')}. Only ${alleles[0]} was scored; enter the coordinates of the allele you mean.`;
}

/**
 * Prioritizes transcripts based on:
 * 1. MANE Select transcript status
 * 2. Impact severity (HIGH > MODERATE > LOW > MODIFIER)
 * 3. First transcript in the list as fallback
 *
 * @param {Array} transcripts - Array of transcript consequences from variant annotation
 * @returns {Object|null} - The prioritized transcript, or null if no transcripts
 */
export function prioritizeTranscript(transcripts) {
  if (!transcripts || !Array.isArray(transcripts) || transcripts.length === 0) {
    return null;
  }

  const impactPriority = {
    HIGH: 4,
    MODERATE: 3,
    LOW: 2,
    MODIFIER: 1,
  };

  // First try to find MANE Select transcripts
  const maneSelectTranscripts = transcripts.filter(isManeSelect);

  // If we have MANE Select transcripts, prioritize by impact
  if (maneSelectTranscripts.length > 0) {
    maneSelectTranscripts.sort((a, b) => {
      return (impactPriority[b.impact] || 0) - (impactPriority[a.impact] || 0);
    });
    return maneSelectTranscripts[0];
  }

  // If no MANE Select, prioritize all transcripts by impact
  const sortedTranscripts = [...transcripts].sort((a, b) => {
    return (impactPriority[b.impact] || 0) - (impactPriority[a.impact] || 0);
  });

  // Return the transcript with highest impact or first one as fallback
  return sortedTranscripts.length > 0 ? sortedTranscripts[0] : null;
}

/**
 * Formats transcript options for display in dropdown
 *
 * @param {Array} transcripts - Array of transcript consequences from variant annotation
 * @returns {Array} - Array of formatted dropdown items with title, value, and metadata
 */
export function formatTranscriptOptions(transcripts) {
  if (!transcripts || !Array.isArray(transcripts) || transcripts.length === 0) {
    return [];
  }

  return transcripts.map((transcript) => {
    const isMANE = isManeSelect(transcript);
    const geneSymbol = transcript.gene_symbol || '';
    const impact = transcript.impact || '';

    return {
      title: `${transcript.transcript_id}${geneSymbol ? ` (${geneSymbol})` : ''}${isMANE ? ' ★' : ''}`,
      value: transcript.transcript_id,
      mane: isMANE,
      impact: impact,
      gene: geneSymbol,
    };
  });
}
