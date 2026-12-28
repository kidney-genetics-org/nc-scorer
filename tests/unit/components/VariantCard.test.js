// tests/unit/components/VariantCard.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import VariantCard from '@/components/VariantCard.vue';
import { queryVariant } from '@/api/variantApi.js';
import { checkReferenceAllele } from '@/api/referenceApi.js';
import { mountWithPlugins } from '../../utils/testUtils.js';

// Mock queryVariant
vi.mock('@/api/variantApi.js', () => ({
  queryVariant: vi.fn(),
}));

vi.mock('@/api/referenceApi.js', () => ({
  checkReferenceAllele: vi.fn(async () => null),
}));

describe('VariantCard Component (VariantCard.vue)', () => {
  const createMockVariantResult = (
    variantKey,
    score = 0.75,
    symbol = 'PKD1',
  ) => ({
    variantKey,
    assembly_name: 'GRCh38',
    seq_region_name: '16',
    start: 2138714,
    end: 2138714,
    annotationData: [
      {
        variantKey,
        most_severe_consequence: 'missense_variant',
        gene_symbol: symbol,
        hgnc_id: 'HGNC:9008',
        nephro_variant_score: score,
        colocated_variants: [
          {
            frequencies: {
              gnomad: {
                gnomade: 0.0001,
                gnomadg: 0.0002,
              },
            },
          },
        ],
        transcript_consequences: [
          {
            transcript_id: 'ENST00000262304',
            gene_symbol: symbol,
            consequence_terms: ['missense_variant'],
            impact: 'MODERATE',
            mane: 1,
            cadd_phred: 24.5,
          },
        ],
      },
    ],
  });

  const createMockRetryState = () =>
    reactive({
      retryStates: {
        variant: {
          attempts: 0,
          inProgress: false,
          component: '',
          reset: vi.fn(),
        },
        variant2: {
          attempts: 0,
          inProgress: false,
          component: '',
          reset: vi.fn(),
        },
      },
    });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['primary', { annotationData: [] }],
    ['secondary', { annotationData: [] }],
    ['primary', {}],
    ['secondary', {}],
  ])(
    'reports unavailable evidence for %s variant with empty annotations %j',
    async (variant, emptyData) => {
      const errors = [];
      queryVariant.mockResolvedValueOnce({
        data:
          variant === 'primary'
            ? emptyData
            : createMockVariantResult('16-2138714-C-T'),
      });
      if (variant === 'secondary')
        queryVariant.mockResolvedValueOnce({ data: emptyData });
      const wrapper = mountWithPlugins(VariantCard, {
        props: {
          variantInput: '16-2138714-C-T',
          ...(variant === 'secondary'
            ? { variantInput2: '16-2139000-A-G' }
            : {}),
        },
        global: {
          config: { errorHandler: (error) => errors.push(error) },
          provide: { retryState: createMockRetryState() },
        },
      });
      await flushPromises();
      expect(errors).toEqual([]);
      expect(
        wrapper.emitted('variant-score-updated').at(-1)[0].score,
      ).toBeNull();
      expect(
        wrapper.vm[
          variant === 'primary' ? 'frequencyExtracted' : 'frequencyExtracted2'
        ],
      ).toBeNull();
      expect(wrapper.text()).toContain('Variant score is missing or invalid');
      expect(wrapper.find('.loading-container').exists()).toBe(false);
      wrapper.unmount();
    },
  );

  it('keeps loaded variant sections and transcript controls on one surface', async () => {
    queryVariant.mockResolvedValueOnce({
      data: createMockVariantResult('16-2138714-C-T'),
    });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '16-2138714-C-T' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.text()).toContain('Most Severe Consequence');
    expect(wrapper.text()).toContain('Select Transcript');
    expect(
      wrapper.find('button[aria-label="View in external databases"]').exists(),
    ).toBe(true);
    expect(wrapper.findAll('.v-card .v-card')).toHaveLength(0);
    wrapper.unmount();
  });

  it.each([undefined, null, NaN, '', ' ', false, -0.5, 1.5])(
    'keeps invalid or missing variant score %s unavailable',
    async (score) => {
      const data = createMockVariantResult('chr16-2138714-C-T');
      data.annotationData[0].nephro_variant_score = score;
      queryVariant.mockResolvedValueOnce({
        data,
        source: { fromCache: false },
      });
      const wrapper = mountWithPlugins(VariantCard, {
        props: { variantInput: 'chr16-2138714-C-T' },
        global: { provide: { retryState: createMockRetryState() } },
      });
      await flushPromises();
      expect(wrapper.emitted('variant-score-updated').at(-1)[0].score).toBe(
        null,
      );
      expect(wrapper.text()).toContain('Variant score is missing or invalid');
      expect(wrapper.text()).toContain('Try the assessment again');
      wrapper.unmount();
    },
  );

  it('rejects invalid compound operands even when their mean is within range', async () => {
    queryVariant
      .mockResolvedValueOnce({
        data: createMockVariantResult('chr16-2138714-C-T', -0.5),
      })
      .mockResolvedValueOnce({
        data: createMockVariantResult('chr16-2139000-A-G', 1.5),
      });
    const wrapper = mountWithPlugins(VariantCard, {
      props: {
        variantInput: 'chr16-2138714-C-T',
        variantInput2: 'chr16-2139000-A-G',
      },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.vm.combinedVariantScore).toBe(null);
    expect(wrapper.emitted('variant-score-updated').at(-1)[0].score).toBe(null);
    expect(wrapper.text()).toContain('Variant score is missing or invalid');
    wrapper.unmount();
  });

  it('preserves measured zero scores for both compound variants', async () => {
    queryVariant
      .mockResolvedValueOnce({
        data: createMockVariantResult('chr16-2138714-C-T', 0),
      })
      .mockResolvedValueOnce({
        data: createMockVariantResult('chr16-2139000-A-G', 0),
      });
    const wrapper = mountWithPlugins(VariantCard, {
      props: {
        variantInput: 'chr16-2138714-C-T',
        variantInput2: 'chr16-2139000-A-G',
      },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.emitted('variant-score-updated').at(-1)[0].score).toBe(0);
    expect(wrapper.text()).not.toContain('Variant score is missing or invalid');
    wrapper.unmount();
  });

  it('renders variant title and shows skeleton loader while loading', async () => {
    queryVariant.mockImplementation(() => new Promise(() => {}));

    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: 'chr16-2138714-C-T' },
      global: {
        provide: {
          retryState: createMockRetryState(),
        },
      },
    });

    expect(wrapper.text()).toContain('Variant Details for "chr16-2138714-C-T"');
    expect(wrapper.find('.loading-container').exists()).toBe(true);
  });

  it('successfully loads single variant and emits variant-score-updated', async () => {
    const mockData = createMockVariantResult('chr16-2138714-C-T', 0.82, 'PKD1');
    queryVariant.mockResolvedValueOnce({
      data: mockData,
      source: { fromCache: false },
    });

    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: 'chr16-2138714-C-T' },
      global: {
        provide: {
          retryState: createMockRetryState(),
        },
      },
    });

    await flushPromises();

    expect(wrapper.find('.loading-container').exists()).toBe(false);

    const emitted = wrapper.emitted('variant-score-updated');
    expect(emitted).toBeTruthy();
    expect(emitted[0][0]).toEqual(
      expect.objectContaining({
        score: 0.82,
        variant: 'chr16-2138714-C-T',
        prioritizedGeneSymbol: 'PKD1',
      }),
    );
  });

  it('handles compound heterozygous mode with two variants and tabs', async () => {
    const mockData1 = createMockVariantResult('chr16-2138714-C-T', 0.8, 'PKD1');
    const mockData2 = createMockVariantResult('chr16-2139000-A-G', 0.6, 'PKD1');

    queryVariant
      .mockResolvedValueOnce({ data: mockData1, source: { fromCache: false } })
      .mockResolvedValueOnce({ data: mockData2, source: { fromCache: false } });

    const wrapper = mountWithPlugins(VariantCard, {
      props: {
        variantInput: 'chr16-2138714-C-T',
        variantInput2: 'chr16-2139000-A-G',
      },
      global: {
        provide: {
          retryState: createMockRetryState(),
        },
      },
    });

    await flushPromises();

    expect(wrapper.text()).toContain('Compound Heterozygous Variants');
    expect(wrapper.text()).toContain('Variant 1: chr16-2138714-C-T');
    expect(wrapper.text()).toContain('Variant 2: chr16-2139000-A-G');

    const emitted = wrapper.emitted('variant-score-updated');
    expect(emitted).toBeTruthy();
    expect(emitted[0][0]).toEqual(
      expect.objectContaining({
        isCompoundHet: true,
        score: 0.7, // (0.8 + 0.6) / 2 = 0.7
        score1: 0.8,
        score2: 0.6,
        variant1: 'chr16-2138714-C-T',
        variant2: 'chr16-2139000-A-G',
      }),
    );
    // ScoringView compares the two alleles through these annotations.
    expect(emitted[0][0].geneSummary.fullAnnotation.variantKey).toBe(
      'chr16-2138714-C-T',
    );
    expect(
      emitted[0][0].secondVariantData.geneSummary.fullAnnotation.variantKey,
    ).toBe('chr16-2139000-A-G');
  });

  it('reports nothing for a pair until the second variant has loaded', async () => {
    let finishSecond;
    queryVariant
      .mockResolvedValueOnce({ data: createMockVariantResult('16-1-C-T') })
      .mockReturnValueOnce(new Promise((resolve) => (finishSecond = resolve)));
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '16-1-C-T', variantInput2: '16-2-A-G' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.emitted('variant-score-updated')).toBeUndefined();
    finishSecond({ data: createMockVariantResult('16-2-A-G') });
    await flushPromises();
    expect(wrapper.emitted('variant-score-updated')).toHaveLength(1);
    wrapper.unmount();
  });

  it('updates second-variant evidence when its tab and transcript selection change', async () => {
    const first = createMockVariantResult('chr16-2138714-C-T', 0.8);
    const second = createMockVariantResult('chr16-2139000-A-G', 0.6);
    second.annotationData[0].most_severe_consequence = 'stop_gained';
    second.annotationData[0].gene_symbol = ['PKD1', 'PKD2'];
    second.annotationData[0].hgnc_id = ['HGNC:9008', 'HGNC:9009'];
    second.annotationData[0].transcript_consequences.push({
      transcript_id: 'ENST_SECOND',
      gene_symbol: 'PKD2',
      impact: 'HIGH',
      consequence_terms: ['stop_gained'],
      cadd_phred: 35,
    });
    queryVariant
      .mockResolvedValueOnce({ data: first })
      .mockResolvedValueOnce({ data: second });
    const wrapper = mountWithPlugins(VariantCard, {
      props: {
        variantInput: 'chr16-2138714-C-T',
        variantInput2: 'chr16-2139000-A-G',
      },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    await wrapper.findAll('[role="tab"]')[1].trigger('click');
    expect(wrapper.text()).toContain('stop_gained');
    expect(wrapper.text()).toContain('PKD1, PKD2');
    wrapper
      .findComponent({ name: 'VSelect' })
      .vm.$emit('update:modelValue', 'ENST_SECOND');
    await wrapper.vm.$nextTick();
    expect(
      wrapper.emitted('variant-score-updated').at(-1)[0].secondVariantData
        .selectedTranscript.transcript_id,
    ).toBe('ENST_SECOND');
    wrapper.unmount();
  });

  it.each(['array', 'raw'])(
    'loads supported %s annotation responses with genomic-coordinate fallback',
    async (envelope) => {
      const annotation =
        createMockVariantResult('chr16-2138714-C-T').annotationData[0];
      delete annotation.variantKey;
      Object.assign(annotation, {
        seq_region_name: '16',
        start: 2138714,
        end: 2138714,
      });
      queryVariant.mockResolvedValueOnce({
        data:
          envelope === 'array'
            ? [{ annotationData: [annotation] }]
            : annotation,
      });
      const wrapper = mountWithPlugins(VariantCard, {
        props: { variantInput: 'chr16-2138714-C-T' },
        global: { provide: { retryState: createMockRetryState() } },
      });
      await flushPromises();
      expect(wrapper.text()).toContain('chr16-2138714 (GRCh38)');
      expect(wrapper.emitted('variant-score-updated').at(-1)[0].score).toBe(
        0.75,
      );
      wrapper.unmount();
    },
  );

  it('shows the exhausted-retry error and reports terminal unavailability', async () => {
    const retryState = createMockRetryState();
    retryState.retryStates.variant.attempts = 4;
    queryVariant.mockRejectedValueOnce(new Error('Unavailable'));
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: 'chr16-2138714-C-T' },
      global: { provide: { retryState } },
    });
    await flushPromises();
    expect(wrapper.text()).toContain(
      'Failed to load variant data after multiple attempts',
    );
    expect(wrapper.emitted('variant-score-updated').at(-1)[0].score).toBe(null);
    wrapper.unmount();
  });

  it('displays error alert when queryVariant fails', async () => {
    queryVariant.mockRejectedValueOnce(new Error('VEP service timeout'));

    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: 'chr16-2138714-C-T' },
      global: {
        provide: {
          retryState: createMockRetryState(),
        },
      },
    });

    await flushPromises();

    expect(wrapper.text()).toContain('VEP service timeout');
    expect(wrapper.emitted('variant-score-updated').at(-1)[0]).toEqual(
      expect.objectContaining({ score: null, error: 'VEP service timeout' }),
    );
  });

  it('displays cache indicator when data is retrieved from cache', async () => {
    const mockData = createMockVariantResult('chr16-2138714-C-T', 0.75, 'PKD1');
    queryVariant.mockResolvedValueOnce({
      data: mockData,
      source: { fromCache: true },
    });

    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: 'chr16-2138714-C-T' },
      global: {
        provide: {
          retryState: createMockRetryState(),
        },
      },
    });

    await flushPromises();

    expect(wrapper.text()).toContain('Cached');
  });

  it('warns when VEP reports a reference allele discrepancy', async () => {
    const data = createMockVariantResult('12-88101183-A-G');
    data.annotationData[0].transcript_consequences[0].given_ref = 'A';
    data.annotationData[0].transcript_consequences[0].used_ref = 'T';
    queryVariant.mockResolvedValueOnce({ data });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '12-88101183-A-G' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.text()).toContain('Reference allele mismatch');
    expect(wrapper.text()).toContain('A');
    expect(wrapper.text()).toContain('T');
    wrapper.unmount();
  });

  it('does not warn when the submitted reference allele matches', async () => {
    const data = createMockVariantResult('12-88101183-T-C');
    data.annotationData[0].transcript_consequences[0].given_ref = 'T';
    data.annotationData[0].transcript_consequences[0].used_ref = 'T';
    queryVariant.mockResolvedValueOnce({ data });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '12-88101183-T-C' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.text()).not.toContain('Reference allele mismatch');
    wrapper.unmount();
  });

  it('reads frequencies from every co-located record, not only the first', async () => {
    const data = createMockVariantResult('22-36265860-A-G');
    // An HGMD/COSMIC style record with no frequencies comes first, as for
    // APOL1 rs73885319; the gnomAD record follows.
    data.annotationData[0].colocated_variants = [
      { id: 'CM1613', somatic: 1 },
      { id: 'rs73885319', frequencies: { G: { gnomadg: 0.0624 } } },
    ];
    queryVariant.mockResolvedValueOnce({ data });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '22-36265860-A-G' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.vm.frequencyExtracted).toEqual(
      expect.objectContaining({ gnomadg: 0.0624 }),
    );
    expect(wrapper.text()).toContain('Population frequencies');
    expect(wrapper.text()).toContain('0.0624');
    expect(
      wrapper.emitted('variant-score-updated').at(-1)[0].frequencyExtracted
        .gnomadg,
    ).toBe(0.0624);
    wrapper.unmount();
  });

  it('reports the maximum frequency across records and alleles, as scoring does', async () => {
    const data = createMockVariantResult('16-2138714-C-T');
    data.annotationData[0].colocated_variants = [
      { frequencies: { T: { gnomade: 0.0001, gnomadg: 0.002 } } },
      { frequencies: { T: { gnomade: 0.0048 }, A: { gnomade: 0.0002 } } },
    ];
    queryVariant.mockResolvedValueOnce({ data });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '16-2138714-C-T' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.vm.frequencyExtracted).toEqual({
      gnomade: 0.0048,
      gnomadg: 0.002,
    });
    wrapper.unmount();
  });

  it('keeps small frequencies legible instead of rounding them to 0.00', async () => {
    const data = createMockVariantResult('16-2138714-C-T');
    data.annotationData[0].colocated_variants = [
      { frequencies: { T: { gnomade: 0.0004, gnomadg: 0.0011 } } },
    ];
    queryVariant.mockResolvedValueOnce({ data });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '16-2138714-C-T' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    const text = wrapper.text();
    expect(text).toContain('0.0011');
    expect(text).toMatch(/4\.00e-4/);
    expect(text).not.toContain('0.00 ');
    wrapper.unmount();
  });

  it('says when the scoring default CADD was substituted', async () => {
    const data = createMockVariantResult('16-2138714-C-T');
    delete data.annotationData[0].transcript_consequences[0].cadd_phred;
    queryVariant.mockResolvedValueOnce({ data });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '16-2138714-C-T' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.text()).toMatch(/default CADD/i);
    expect(wrapper.text()).toContain('7.226');
    expect(
      wrapper.emitted('variant-score-updated').at(-1)[0].caddDefaultUsed,
    ).toBe(true);
    wrapper.unmount();
  });

  it('does not claim a default CADD when VEP returned one', async () => {
    queryVariant.mockResolvedValueOnce({
      data: createMockVariantResult('16-2138714-C-T'),
    });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '16-2138714-C-T' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    expect(wrapper.text()).not.toMatch(/default CADD/i);
    expect(
      wrapper.emitted('variant-score-updated').at(-1)[0].caddDefaultUsed,
    ).toBe(false);
    wrapper.unmount();
  });

  describe('transcript selection menu', () => {
    const openTranscriptMenu = async (wrapper) => {
      const select = wrapper.findComponent({ name: 'VSelect' });
      select.vm.menu = true;
      await flushPromises();
      return document.body;
    };

    const mountWithTranscripts = async () => {
      const data = createMockVariantResult('16-2138714-C-T');
      data.annotationData[0].transcript_consequences = [
        {
          transcript_id: 'ENST00000262304',
          gene_symbol: 'PKD1',
          impact: 'HIGH',
          mane: 'MANE_Select',
          cadd_phred: 35,
        },
        {
          transcript_id: 'ENST00000423118',
          gene_symbol: 'PKD1',
          impact: 'MODIFIER',
          cadd_phred: 1.2,
        },
      ];
      queryVariant.mockResolvedValueOnce({ data });
      const wrapper = mountWithPlugins(VariantCard, {
        props: { variantInput: '16-2138714-C-T' },
        global: { provide: { retryState: createMockRetryState() } },
      });
      await flushPromises();
      return wrapper;
    };

    it('renders the MANE icon and impact chips in the transcript menu', async () => {
      const wrapper = await mountWithTranscripts();
      const body = await openTranscriptMenu(wrapper);
      expect(body.querySelectorAll('.mdi-check-decagram').length).toBe(1);
      const chips = [...body.querySelectorAll('.v-chip')].map((chip) =>
        chip.textContent.trim(),
      );
      expect(chips).toContain('HIGH');
      expect(chips).toContain('MODIFIER');
      wrapper.unmount();
      document.body.innerHTML = '';
    });

    it('keeps the transcript name selectable and the Ensembl link separate', async () => {
      const wrapper = await mountWithTranscripts();
      const body = await openTranscriptMenu(wrapper);
      const items = [...body.querySelectorAll('.v-list-item')];
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        const title = item.querySelector('.v-list-item-title');
        expect(title.querySelector('a')).toBeNull();
      }
      const links = [...body.querySelectorAll('a')].map((link) =>
        link.getAttribute('href'),
      );
      expect(links.some((href) => href?.includes('Transcript/Summary'))).toBe(
        true,
      );
      wrapper.unmount();
      document.body.innerHTML = '';
    });
  });

  it('emits the HGNC id of the prioritized gene, not the first nearby gene', async () => {
    const data = createMockVariantResult('16-2138714-C-T');
    data.annotationData[0].hgnc_id = ['HGNC:12363', 'HGNC:9008'];
    data.annotationData[0].transcript_consequences = [
      {
        transcript_id: 'ENST_TSC2',
        gene_symbol: 'TSC2',
        hgnc_id: 'HGNC:12363',
        impact: 'MODIFIER',
      },
      {
        transcript_id: 'ENST00000262304',
        gene_symbol: 'PKD1',
        hgnc_id: 'HGNC:9008',
        impact: 'HIGH',
        mane: 'MANE_Select',
      },
    ];
    queryVariant.mockResolvedValueOnce({ data });
    const wrapper = mountWithPlugins(VariantCard, {
      props: { variantInput: '16-2138714-C-T' },
      global: { provide: { retryState: createMockRetryState() } },
    });
    await flushPromises();
    const emitted = wrapper.emitted('variant-score-updated').at(-1)[0];
    expect(emitted.prioritizedGeneSymbol).toBe('PKD1');
    expect(emitted.prioritizedHgncId).toBe('HGNC:9008');
    wrapper.unmount();
  });

  const mountCard = (props = {}, retryState = createMockRetryState()) =>
    mountWithPlugins(VariantCard, {
      props: { variantInput: '16-2138714-C-T', ...props },
      global: { provide: { retryState } },
    });

  describe('reference check against the selected assembly', () => {
    it('warns about the other assembly without delaying or changing the score', async () => {
      let finishCheck;
      checkReferenceAllele.mockReturnValueOnce(
        new Promise((resolve) => {
          finishCheck = resolve;
        }),
      );
      queryVariant.mockResolvedValueOnce({
        data: createMockVariantResult('16-2138714-C-T'),
      });
      const wrapper = mountCard();
      await flushPromises();
      expect(wrapper.emitted('variant-score-updated').at(-1)[0].score).toBe(
        0.75,
      );
      expect(wrapper.text()).not.toContain('Reference allele mismatch');
      finishCheck({ given: 'C', expected: 'G' });
      await flushPromises();
      expect(wrapper.text()).toContain('Reference allele mismatch');
      expect(wrapper.text()).toContain('GRCh37');
      expect(wrapper.emitted('variant-score-updated')).toHaveLength(1);
      expect(checkReferenceAllele).toHaveBeenCalledWith(
        '16-2138714-C-T',
        'GRCh38',
        { signal: expect.any(AbortSignal) },
      );
      wrapper.unmount();
    });

    it('shows each compound mismatch on its own tab', async () => {
      checkReferenceAllele
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ given: 'A', expected: 'G' });
      queryVariant.mockResolvedValue({
        data: createMockVariantResult('16-2138714-C-T'),
      });
      const wrapper = mountCard({ variantInput2: '16-2139000-A-G' });
      await flushPromises();
      expect(wrapper.text()).not.toContain('Reference allele mismatch');
      await wrapper.findAll('[role="tab"]')[1].trigger('click');
      expect(wrapper.text()).toContain('Reference allele mismatch');
      wrapper.unmount();
    });
  });

  it('aborts its requests on unmount and ignores their late callbacks', async () => {
    const retryState = createMockRetryState();
    let options;
    let fail;
    queryVariant.mockImplementationOnce((_variant, received) => {
      options = received;
      return new Promise((_resolve, reject) => {
        fail = reject;
      });
    });
    const wrapper = mountCard({}, retryState);
    wrapper.unmount();
    expect(options.signal.aborted).toBe(true);
    expect(checkReferenceAllele.mock.calls[0][2].signal.aborted).toBe(true);

    // The next card now owns the shared retry state.
    const { variant } = retryState.retryStates;
    options.onRetry(new Error('503'), 1);
    expect(variant).toMatchObject({ attempts: 0, inProgress: false });
    variant.inProgress = true;
    fail(new Error('canceled'));
    await flushPromises();
    expect(variant.inProgress).toBe(true);
  });

  it('shows the Ensembl reason and no retry badge for a rejected request', async () => {
    queryVariant.mockImplementationOnce(async (_variant, { retryState }) => {
      // retryWithBackoff counts the first failure as an attempt.
      if (retryState) retryState.attempts = 1;
      throw Object.assign(new Error('Request failed with status code 400'), {
        response: { status: 400, data: { error: 'Unable to parse HGVS' } },
      });
    });
    const wrapper = mountCard();
    await flushPromises();
    expect(wrapper.text()).toContain('Unable to parse HGVS');
    expect(wrapper.html()).not.toContain('Retried');
    wrapper.unmount();
  });

  it('explains exhausted retries after the three attempts queryVariant makes', async () => {
    queryVariant.mockImplementationOnce(async (_variant, { onRetry }) => {
      onRetry(new Error('503'), 1);
      onRetry(new Error('503'), 2);
      throw new Error('Request failed with status code 503');
    });
    const wrapper = mountCard();
    await flushPromises();
    expect(wrapper.text()).toContain(
      'Failed to load variant data after multiple attempts',
    );
    expect(wrapper.html()).toContain('Retried 2 times');
    wrapper.unmount();
  });

  it('says which allele of an rsID was scored', async () => {
    const result = createMockVariantResult('11-5227002-T-A');
    const [first] = result.annotationData;
    result.annotationData = ['11-5227002-T-A', '11-5227002-T-C'].map(
      (variantKey) => ({ ...first, originalInput: 'rs334', variantKey }),
    );
    queryVariant.mockResolvedValueOnce({ data: result });
    const wrapper = mountCard({ variantInput: 'rs334' });
    await flushPromises();
    expect(wrapper.text()).toContain('Only 11-5227002-T-A was scored');
    wrapper.unmount();
  });

  it('says when another transcript version was scored', async () => {
    queryVariant.mockResolvedValueOnce({
      data: createMockVariantResult('16-2138714-C-T'),
      transcriptVersionFallback: {
        originalVariant: 'NM_001009944.99:c.11935C>T',
        fallbackVariant: 'NM_001009944:c.11935C>T',
        reason: 'Transcript version caused Variant Recoder failure',
      },
    });
    const wrapper = mountCard({ variantInput: 'NM_001009944.99:c.11935C>T' });
    await flushPromises();
    const notice = 'Scored as NM_001009944:c.11935C>T:';
    expect(wrapper.text()).toContain(notice);
    expect(
      wrapper.emitted('variant-score-updated').at(-1)[0].transcriptNotice,
    ).toContain(notice);
    wrapper.unmount();
  });

  it.each([
    ['GRCh37', 'https://grch37.ensembl.org/'],
    ['GRCh38', 'https://ensembl.org/'],
  ])(
    'links %s genes and transcripts to the matching Ensembl site',
    async (assembly, site) => {
      queryVariant.mockResolvedValueOnce({
        data: createMockVariantResult('16-2138714-C-T'),
      });
      const wrapper = mountCard({ assembly });
      await flushPromises();
      wrapper.findComponent({ name: 'VSelect' }).vm.menu = true;
      await flushPromises();
      const links = [...document.querySelectorAll('a')]
        .concat(wrapper.findAll('a').map((link) => link.element))
        .map((link) => link.getAttribute('href') ?? '')
        .filter((href) => /(Gene|Transcript)\/Summary/.test(href));
      // Gene row, transcript row and transcript menu entry.
      expect(new Set(links).size).toBe(2);
      expect(links.length).toBeGreaterThanOrEqual(3);
      expect(links.every((href) => href.startsWith(site))).toBe(true);
      wrapper.unmount();
      document.body.innerHTML = '';
    },
  );
});
