import { expect, it } from 'vitest';
import { mountWithPlugins } from '../../utils/testUtils.js';
import CombinedScoreCard from '@/components/CombinedScoreCard.vue';
import InheritanceCard from '@/components/InheritanceCard.vue';
import ScoreInterpretationGuide from '@/components/ScoreInterpretationGuide.vue';
import { resolveScoreTier } from '@/utils/scoringUtils.js';
import { scoreInterpretationConfig } from '@/config/scoreInterpretationConfig.js';

it('shows inheritance evidence and missing-data explanation on one surface', () => {
  const wrapper = mountWithPlugins(InheritanceCard, {
    props: { inheritance: 'Inherited dominant', segregation: null },
  });
  expect(wrapper.text()).toContain('Inheritance Pattern');
  expect(wrapper.text()).toContain('Score penalized');
  expect(wrapper.findAll('.v-card .v-card')).toHaveLength(0);
  wrapper.unmount();
});

it('makes weighted contributions visible without hover or another card', () => {
  const wrapper = mountWithPlugins(CombinedScoreCard, {
    props: { geneScore: 0.5, variantScore: 0.75, inheritanceScore: 1 },
  });
  expect(
    wrapper.find('dl[aria-label="Weighted score contributions"]').text(),
  ).toContain('Gene');
  expect(wrapper.text()).toContain('× 4');
  expect(wrapper.text()).toContain('× 2');
  expect(wrapper.findAll('.v-card .v-card')).toHaveLength(0);
  wrapper.unmount();
});

it('does not round a moderate score up to the high-priority boundary', () => {
  // 0.75 x 4 + 0.75 x 4 + 0.4983 x 2 = 6.9966, which used to display as 7.00.
  const wrapper = mountWithPlugins(CombinedScoreCard, {
    props: { geneScore: 0.75, variantScore: 0.75, inheritanceScore: 0.4983 },
  });
  expect(wrapper.find('.score-value').text()).toContain('6.99');
  expect(wrapper.find('.score-value').text()).not.toContain('7.00');
  expect(wrapper.text()).toContain('Moderate Priority');
  wrapper.unmount();
});

it('treats a mathematically exact 7 as high priority despite float drift', () => {
  // 0.59 x 4 + 1 x 4 + 0.32 x 2 evaluates to 6.999999999999999.
  const wrapper = mountWithPlugins(CombinedScoreCard, {
    props: { geneScore: 0.59, variantScore: 1, inheritanceScore: 0.32 },
  });
  expect(wrapper.vm.combinedScore).toBe(7);
  expect(wrapper.find('.score-value').text()).toContain('7.00');
  expect(wrapper.text()).toContain('High Priority');
  wrapper.unmount();
});

it('describes prioritization contributions without inferring pathogenicity from the score', () => {
  const wrapper = mountWithPlugins(CombinedScoreCard, {
    props: { geneScore: 0.9, variantScore: 0.8, inheritanceScore: 0.8 },
  });
  expect(wrapper.text()).not.toContain('high pathogenicity');
  expect(wrapper.text()).not.toContain('strong relevance');
  expect(wrapper.text()).toContain('contribution');
  wrapper.unmount();
});

it.each([Infinity, -1, 2])(
  'guards invalid combined card inputs: %s',
  (geneScore) => {
    const wrapper = mountWithPlugins(CombinedScoreCard, {
      props: { geneScore, variantScore: 1, inheritanceScore: 1 },
    });
    expect(wrapper.vm.combinedScore).toBe(0);
    wrapper.unmount();
  },
);

it('names the segregation row as a p-value and explains its direction', () => {
  const wrapper = mountWithPlugins(InheritanceCard, {
    props: { inheritance: 'Inherited dominant', segregation: 0.03 },
  });
  expect(wrapper.text()).toContain('Segregation p-value');
  expect(wrapper.text()).not.toMatch(/segregation probability/i);
  const row = wrapper
    .findAllComponents({ name: 'DataDisplayRow' })
    .find((item) => item.props('config').label === 'Segregation p-value');
  // The description reaches the user through the label tooltip.
  expect(row.props('config').description).toContain(
    'Lower values indicate stronger segregation evidence',
  );
  wrapper.unmount();
});

it('displays zero segregation as evidence instead of missing data', () => {
  const wrapper = mountWithPlugins(InheritanceCard, {
    props: { inheritance: 'Inherited dominant', segregation: 0 },
  });
  expect(wrapper.text()).not.toContain('Not provided');
  expect(wrapper.vm.finalScore).toBe(1);
  wrapper.unmount();
});

it('shows invalid segregation input without crashing or emitting a usable score', () => {
  const wrapper = mountWithPlugins(InheritanceCard, {
    props: { inheritance: 'Inherited dominant', segregation: 'invalid' },
  });
  expect(wrapper.text()).toContain(
    'Segregation p-value must be a number between 0 and 1.',
  );
  expect(wrapper.emitted('inheritance-score-updated')[0][0].score).toBe(null);
  wrapper.unmount();
});

it.each([
  [
    { geneScore: 0.9, variantScore: 0.8, inheritanceScore: 0.8 },
    'High Priority',
    'variant score contribution',
  ],
  [
    { geneScore: 0.5, variantScore: 0.2, inheritanceScore: 0.4 },
    'Moderate Priority',
    'gene score contribution',
  ],
  [
    { geneScore: 0, variantScore: 0, inheritanceScore: 0 },
    'Low Priority',
    'limited by',
  ],
])(
  'explains score priority and contributing evidence: %s',
  (props, tier, evidence) => {
    const wrapper = mountWithPlugins(CombinedScoreCard, { props });
    expect(wrapper.text()).toContain(tier);
    expect(wrapper.text()).toContain(evidence);
    wrapper.unmount();
  },
);

it.each([
  ['Denovo', 0.95],
  ['Unknown', 0.1],
  ['Compound heterozygous (suspected)', 0.4],
])(
  'reports that a supplied segregation value was ignored for %s',
  (inheritance, score) => {
    const wrapper = mountWithPlugins(InheritanceCard, {
      props: { inheritance, segregation: '0.001' },
    });
    expect(wrapper.vm.finalScore).toBeCloseTo(score);
    expect(wrapper.text()).toContain('The supplied value was ignored');
    expect(wrapper.text()).not.toContain('Score penalized');
    expect(
      wrapper.emitted('inheritance-score-updated')[0][0].score,
    ).toBeCloseTo(score);
    wrapper.unmount();
  },
);

it('keeps the ignored note hidden when no segregation value is supplied', () => {
  const wrapper = mountWithPlugins(InheritanceCard, {
    props: { inheritance: 'Denovo', segregation: '' },
  });
  expect(wrapper.text()).not.toContain('The supplied value was ignored');
  expect(wrapper.vm.finalScore).toBeCloseTo(0.95);
  wrapper.unmount();
});

it.each([
  ['Inherited dominant', null, 0.32, true],
  ['Unknown', null, 0.1, false],
])(
  'explains missing segregation for %s',
  (inheritance, segregation, score, penalized) => {
    const wrapper = mountWithPlugins(InheritanceCard, {
      props: { inheritance, segregation },
    });
    expect(wrapper.vm.finalScore).toBeCloseTo(score);
    expect(wrapper.text().includes('Score penalized')).toBe(penalized);
    wrapper.unmount();
  },
);

it.each(['Autosomal dominant', 'constructor'])(
  'emits no score for the unrecognised inheritance pattern %s',
  (inheritance) => {
    const wrapper = mountWithPlugins(InheritanceCard, {
      props: { inheritance, segregation: null },
    });
    const [emitted] = wrapper.emitted('inheritance-score-updated')[0];
    expect(emitted.score).toBe(null);
    expect(emitted.baseScore).toBe(null);
    expect(wrapper.text()).toContain(inheritance);
    expect(wrapper.text()).not.toContain('Score penalized');
    wrapper.unmount();
  },
);

const sectionWeights = (wrapper) =>
  wrapper.findAll('.range-section').map((section) => {
    // happy-dom expands the `flex` shorthand into its longhand properties.
    const match = section
      .attributes('style')
      ?.match(/flex(?:-grow)?:\s*([\d.]+)/);
    // Without an inline weight the stylesheet gives every bar an equal share.
    return match ? Number(match[1]) : 1;
  });

const markerPercent = (wrapper) =>
  Number(
    wrapper
      .find('.score-marker')
      .attributes('style')
      .match(/left:\s*([\d.]+)%/)[1],
  );

it('sizes each priority bar in proportion to its score range', () => {
  const wrapper = mountWithPlugins(ScoreInterpretationGuide, {
    props: { currentScore: 5 },
  });
  expect(sectionWeights(wrapper)).toEqual([3, 4, 3]);
  wrapper.unmount();
});

it.each([0, 1.5, 2.99, 3, 3.33, 5, 6.67, 6.8, 6.99, 7, 8.5, 10])(
  'places the marker over the tier that labels %s',
  (currentScore) => {
    const wrapper = mountWithPlugins(ScoreInterpretationGuide, {
      props: { currentScore },
    });
    const weights = sectionWeights(wrapper);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const index = scoreInterpretationConfig.ranges.indexOf(
      resolveScoreTier(currentScore),
    );
    const start =
      (weights.slice(0, index).reduce((sum, weight) => sum + weight, 0) /
        total) *
      100;
    const end = start + (weights[index] / total) * 100;
    const marker = markerPercent(wrapper);
    // 1e-9 absorbs float error in the percentages this test computes itself.
    expect(marker).toBeGreaterThanOrEqual(start - 1e-9);
    expect(marker).toBeLessThanOrEqual(end + 1e-9);
    wrapper.unmount();
  },
);

it('reports the marker value the way the score card reports it', () => {
  const wrapper = mountWithPlugins(ScoreInterpretationGuide, {
    props: { currentScore: 6.9966 },
  });
  expect(wrapper.vm.formattedScore).toBe('6.99');
  wrapper.unmount();
});
