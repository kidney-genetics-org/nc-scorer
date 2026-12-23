import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import DataDisplayRow from '@/components/DataDisplayRow.vue';

const render = (props) =>
  mount(DataDisplayRow, {
    props,
    global: { plugins: [createVuetify({ components })] },
  });

describe('annotation evidence display', () => {
  it('links a displayed genomic position using its separate machine-readable region', () => {
    const wrapper = render({
      config: {
        label: 'Position',
        linkPattern:
          'https://genome.ucsc.edu/cgi-bin/hgTracks?db=hg19&position=%s',
      },
      value: '16-2140953-G-A (GRCh37)',
      linkValue: 'chr16:2140953',
    });
    expect(wrapper.find('a').attributes('href')).toBe(
      'https://genome.ucsc.edu/cgi-bin/hgTracks?db=hg19&position=chr16%3A2140953',
    );
    expect(wrapper.find('a').text()).toContain('16-2140953-G-A (GRCh37)');
    wrapper.unmount();
  });
  it('preserves numeric zero in an external identifier link', () => {
    const wrapper = render({
      config: { label: 'Identifier', linkPattern: 'https://example.org/%s' },
      value: 0,
    });
    expect(wrapper.find('a').attributes('href')).toBe('https://example.org/0');
    wrapper.unmount();
  });
  it('does not create a link for unavailable evidence', () => {
    const wrapper = render({
      config: {
        label: 'Missing',
        style: 'chip',
        linkPattern: 'https://example.org/%s',
      },
      value: null,
    });
    expect(wrapper.find('a').exists()).toBe(false);
    expect(wrapper.text()).toContain('NA');
    wrapper.unmount();
  });
  it.each(['gene', 'variant', 'inheritance', 'unknown'])(
    'shows a measured %s subscore as a chip',
    (scoreType) => {
      const wrapper = render({
        config: { label: 'Score', style: 'chip', isKeyScore: true, scoreType },
        value: 0.75,
      });
      expect(wrapper.find('.v-chip').text()).toContain('0.75');
      wrapper.unmount();
    },
  );
});

describe('chip colour thresholds', () => {
  // GeneCard formats before passing `value`, so `getColor` received '12'
  // rather than 12. A string never matches a numeric bound, so every
  // configured threshold fell through to the default and the chips in the
  // gene evidence table always rendered `primary`.
  const evidenceCount = {
    label: 'Evidence Count',
    format: 'number',
    style: 'chip',
    colorThresholds: { low: 2, high: 4 },
  };
  const geneSet = {
    label: 'Gene Set',
    format: 'text',
    style: 'chip',
    colorThresholds: { low: 'train', medium: 'test', high: 'none' },
  };

  const chipClasses = (props) => {
    const wrapper = render(props);
    const classes = wrapper.find('.v-chip').classes();
    wrapper.unmount();
    return classes;
  };

  it.each([
    ['below the low bound', 1, 'bg-error'],
    ['at the high bound', 4, 'bg-success'],
    ['above the high bound', 12, 'bg-success'],
  ])('colours a formatted count %s', (_label, raw, expected) => {
    expect(
      chipClasses({
        config: evidenceCount,
        value: String(raw),
        rawValue: raw,
      }),
    ).toContain(expected);
  });

  it('leaves a count between the bounds uncoloured when no medium is set', () => {
    // evidenceCount configures low and high only, so 3 matches no bound.
    expect(
      chipClasses({ config: evidenceCount, value: '3', rawValue: 3 }),
    ).toContain('bg-primary');
  });

  it('ignores numeric thresholds when only a formatted value is given', () => {
    // The defect this prop fixes: without rawValue the comparison is against
    // a string, so a count of 1 is not recognised as below the low bound.
    expect(chipClasses({ config: evidenceCount, value: '1' })).toContain(
      'bg-primary',
    );
  });

  it.each([
    ['train', 'bg-error'],
    ['test', 'bg-warning'],
    ['none', 'bg-success'],
  ])('colours the %s gene set', (set, expected) => {
    expect(
      chipClasses({ config: geneSet, value: set, rawValue: set }),
    ).toContain(expected);
  });

  it('keeps the score palette for a key score regardless of thresholds', () => {
    // ngs sets both isKeyScore and colorThresholds; the key-score palette
    // deliberately wins, so a low score is not recoloured to error.
    expect(
      chipClasses({
        config: {
          label: 'Nephro Candidate Gene Score',
          style: 'chip',
          isKeyScore: true,
          scoreType: 'gene',
          colorThresholds: { low: 0.2, medium: 0.5, high: 0.8 },
        },
        value: '0.10',
        rawValue: 0.1,
      }),
    ).not.toContain('bg-error');
  });
});
