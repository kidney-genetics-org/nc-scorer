// tests/unit/views/ScoringView.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ScoringView from '@/views/ScoringView.vue';
import { mountWithPlugins } from '../../utils/testUtils.js';
import * as exportUtils from '@/utils/exportUtils.js';
import { reactive } from 'vue';

// Mock vue-router
const mockPush = vi.fn();
const mockRoute = reactive({
  params: {
    variantInput: 'chr16-2138714-C-T',
    inheritance: 'Inherited dominant',
    segregation: '0.05',
    variantInput2: '',
    assembly: 'GRCh38',
  },
});

vi.mock('vue-router', () => ({
  useRoute: () => mockRoute,
  useRouter: () => ({
    push: mockPush,
  }),
}));

// Spy on export functions
vi.spyOn(exportUtils, 'generateCSV');
vi.spyOn(exportUtils, 'downloadFile').mockImplementation(() => {});
vi.spyOn(exportUtils, 'generateExcel').mockResolvedValue(undefined);

describe('ScoringView View (ScoringView.vue)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRoute.query = {};
    Object.assign(mockRoute.params, {
      variantInput: 'chr16-2138714-C-T',
      inheritance: 'Inherited dominant',
      segregation: '0.05',
      variantInput2: '',
      assembly: 'GRCh38',
    });
  });

  function mountScoring() {
    return mountWithPlugins(ScoringView, {
      global: {
        stubs: {
          VariantCard: true,
          GeneCard: true,
          InheritanceCard: true,
          CombinedScoreCard: true,
          CollaborationLinks: true,
        },
      },
    });
  }

  it('groups assessment actions accessibly and avoids wrapping the gene card in a second surface', async () => {
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.8,
      prioritizedGeneSymbol: 'PKD1',
    });
    await wrapper.vm.$nextTick();
    expect(
      wrapper.find('[role="group"][aria-label="Assessment actions"]').text(),
    ).toContain('Edit Search');
    expect(wrapper.find('gene-card-stub').element.closest('.v-card')).toBe(
      null,
    );
    wrapper.unmount();
  });

  it('reads optional scoring settings from query parameters without positional ambiguity', () => {
    mockRoute.query = {
      inheritance: 'Homozygous recessive',
      segregation: '',
      variantInput2: '',
      assembly: 'GRCh37',
    };
    const wrapper = mountScoring();
    expect(wrapper.vm.assembly).toBe('GRCh37');
    expect(wrapper.vm.inheritance).toBe('Homozygous recessive');
    expect(wrapper.vm.segregation).toBe(null);
    wrapper.unmount();
  });

  it('normalizes repeated query parameters before reading assembly-specific caches', () => {
    mockRoute.query = {
      assembly: ['GRCh37', 'GRCh38'],
      inheritance: ['Inherited dominant', 'Unknown'],
    };
    const wrapper = mountScoring();
    expect(wrapper.vm.assembly).toBe('GRCh37');
    expect(wrapper.vm.inheritance).toBe('Inherited dominant');
    wrapper.unmount();
  });

  it('canonicalizes lowercase assembly query values for annotation and display', () => {
    mockRoute.query = { assembly: ' grch37 ' };
    const wrapper = mountScoring();
    expect(wrapper.vm.assembly).toBe('GRCh37');
    expect(
      wrapper.findComponent({ name: 'VariantCard' }).props('assembly'),
    ).toBe('GRCh37');
    wrapper.unmount();
  });

  it('shows unsupported assembly as unavailable without starting annotation', () => {
    mockRoute.query = { assembly: 'GRCh36' };
    const wrapper = mountScoring();
    expect(wrapper.text()).toContain('Unsupported genome assembly');
    expect(wrapper.vm.combinedScoreAvailable).toBe(false);
    expect(wrapper.findComponent({ name: 'VariantCard' }).exists()).toBe(false);
    wrapper.unmount();
  });

  it.each([
    [
      { score: null, error: 'Annotation request failed' },
      'Annotation request failed',
    ],
    [
      { score: null, prioritizedGeneSymbol: '' },
      'Variant score is unavailable',
    ],
    [
      { score: 0.4, prioritizedGeneSymbol: '', geneSummary: {} },
      'No gene could be resolved',
    ],
  ])(
    'shows a terminal unavailable state for completed unusable evidence: %s',
    async (data, message) => {
      const wrapper = mountScoring();
      wrapper.vm.handleVariantScoreUpdate(data);
      await wrapper.vm.$nextTick();
      expect(wrapper.vm.combinedScoreAvailable).toBe(false);
      expect(wrapper.text()).toContain(message);
      expect(wrapper.findComponent({ name: 'VSkeletonLoader' }).exists()).toBe(
        false,
      );
      wrapper.unmount();
    },
  );

  it('requires a second variant before completing a compound assessment from a direct URL', () => {
    mockRoute.query = {
      inheritance: 'Compound heterozygous (confirmed)',
      variant2: '',
    };
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    expect(wrapper.vm.combinedScoreAvailable).toBe(false);
    expect(wrapper.text()).toContain('second variant');
    wrapper.unmount();
  });

  it('preserves zero frequency and CADD values in compound variant exports', () => {
    mockRoute.query = {
      inheritance: 'Compound heterozygous (confirmed)',
      variantInput2: 'chr16-2138715-C-T',
    };
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
      selectedTranscript: { transcript_id: 'T1', cadd_phred: 0 },
      secondVariantData: {
        prioritizedGeneSymbol: 'PKD1',
        selectedTranscript: { transcript_id: 'T2', cadd_phred: 0 },
        frequencyExtracted: { gnomade: 0, gnomadg: 0 },
      },
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    wrapper.vm.downloadResults();
    const [headers, data] = exportUtils.generateCSV.mock.calls[0];
    for (const field of [
      'CADD_Phred',
      'V2_CADD_Phred',
      'V2_gnomADe_Frequency',
      'V2_gnomADg_Frequency',
    ]) {
      expect(data[headers.indexOf(field)]).toBe(0);
    }
    wrapper.unmount();
  });

  it('allows complete zero-valued scores to display and export', async () => {
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0,
      prioritizedGeneSymbol: 'PKD1',
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0, pattern: 'Unknown' });
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.combinedScoreAvailable).toBe(true);
    wrapper.vm.downloadResults();
    const [headers, data] = exportUtils.generateCSV.mock.calls[0];
    expect(data[headers.indexOf('NCS_Combined_Score')]).toBe(0);
    expect(data[headers.indexOf('Gene_Score')]).toBe(0);
    expect(data[headers.indexOf('NCS_Tier')]).toBe('Low Priority');
    wrapper.unmount();
  });

  it.each([Infinity, -1, 2, ' ', [], {}])(
    'does not display an invalid gene score %s as a completed assessment',
    async (score) => {
      const wrapper = mountScoring();
      wrapper.vm.handleVariantScoreUpdate({
        score: 0.5,
        prioritizedGeneSymbol: 'PKD1',
      });
      wrapper.vm.handleGeneScoreUpdate({ score, symbol: 'PKD1' });
      wrapper.vm.handleInheritanceScoreUpdate({ score: 0.4 });
      await wrapper.vm.$nextTick();
      expect(wrapper.vm.combinedScoreAvailable).toBe(false);
      wrapper.unmount();
    },
  );

  it('resets prior scores and updates inputs when the reused route changes', async () => {
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.4 });
    mockRoute.params.variantInput = 'chr16-2138715-C-T';
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.variantInput).toBe('chr16-2138715-C-T');
    expect(wrapper.vm.combinedScoreAvailable).toBe(false);
    wrapper.unmount();
  });

  it('invalidates the previous gene score when the prioritized gene changes', async () => {
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.9, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.4 });
    await wrapper.vm.$nextTick();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.7,
      prioritizedGeneSymbol: 'PKD2',
    });
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.combinedScoreAvailable).toBe(false);
    wrapper.vm.handleGeneScoreUpdate({ score: 0.9, symbol: 'PKD1' });
    expect(wrapper.vm.combinedScoreAvailable).toBe(false);
    wrapper.unmount();
  });

  it('renders skeleton loader before child scores are emitted', () => {
    const wrapper = mountWithPlugins(ScoringView, {
      global: {
        stubs: {
          VariantCard: true,
          GeneCard: true,
          InheritanceCard: true,
          CombinedScoreCard: true,
          CollaborationLinks: true,
        },
      },
    });

    // Score is not yet available
    expect(wrapper.find('.combined-score-card').exists()).toBe(true);
    expect(wrapper.text()).toContain('Nephro Candidate Score (NCS)');
  });

  it('computes combined score and displays action buttons once all sub-scores are received', async () => {
    const wrapper = mountWithPlugins(ScoringView, {
      global: {
        stubs: {
          VariantCard: {
            name: 'VariantCard',
            template: '<div class="variant-stub"></div>',
            emits: ['variant-score-updated'],
          },
          GeneCard: {
            name: 'GeneCard',
            template: '<div class="gene-stub"></div>',
            emits: ['gene-score-updated'],
          },
          InheritanceCard: {
            name: 'InheritanceCard',
            template: '<div class="inheritance-stub"></div>',
            emits: ['inheritance-score-updated'],
          },
          CombinedScoreCard: {
            name: 'CombinedScoreCard',
            template:
              '<div class="combined-score-stub">Combined Score Displayed</div>',
            props: [
              'geneScore',
              'variantScore',
              'inheritanceScore',
              'inheritancePattern',
            ],
          },
          CollaborationLinks: true,
        },
      },
    });

    // 1. Emit variant score
    const variantComp = wrapper.findComponent({ name: 'VariantCard' });
    variantComp.vm.$emit('variant-score-updated', {
      score: 0.8,
      prioritizedGeneSymbol: 'PKD1',
      frequencyExtracted: { gnomade: 0.0001, gnomadg: 0.0002 },
      geneSummary: {
        most_severe_consequence: 'missense_variant',
        hgnc_id: 'HGNC:9008',
      },
    });
    await wrapper.vm.$nextTick();

    // 2. Emit gene score
    const geneComp = wrapper.findComponent({ name: 'GeneCard' });
    geneComp.vm.$emit('gene-score-updated', {
      score: 0.9,
      symbol: 'PKD1',
      formattedData: {
        evidenceCount: { value: 10 },
        geneSet: { value: 'Kidney Genetics' },
      },
    });
    await wrapper.vm.$nextTick();

    // 3. Emit inheritance score
    const inheritanceComp = wrapper.findComponent({ name: 'InheritanceCard' });
    inheritanceComp.vm.$emit('inheritance-score-updated', {
      score: 0.85,
      pattern: 'Inherited dominant',
    });
    await wrapper.vm.$nextTick();

    // Verify CombinedScoreCard is rendered with combined data
    expect(wrapper.find('.combined-score-stub').exists()).toBe(true);
    expect(wrapper.text()).toContain('Combined Score Displayed');
    expect(wrapper.text()).toContain('Download Results');
    expect(wrapper.text()).toContain('Edit Search');
  });

  it('triggers CSV export on downloadResults("csv")', async () => {
    const wrapper = mountWithPlugins(ScoringView, {
      global: {
        stubs: {
          VariantCard: {
            name: 'VariantCard',
            template: '<div></div>',
            emits: ['variant-score-updated'],
          },
          GeneCard: {
            name: 'GeneCard',
            template: '<div></div>',
            emits: ['gene-score-updated'],
          },
          InheritanceCard: {
            name: 'InheritanceCard',
            template: '<div></div>',
            emits: ['inheritance-score-updated'],
          },
          CombinedScoreCard: true,
          CollaborationLinks: true,
        },
      },
    });

    // Populate variant score first so geneSymbol becomes available and GeneCard renders
    wrapper
      .findComponent({ name: 'VariantCard' })
      .vm.$emit('variant-score-updated', {
        score: 0.75,
        prioritizedGeneSymbol: 'PKD1',
        frequencyExtracted: { gnomade: 0.0, gnomadg: 0.0001 },
        geneSummary: {
          most_severe_consequence: 'missense_variant',
          hgnc_id: 'HGNC:9008',
        },
      });
    await wrapper.vm.$nextTick();

    // Now GeneCard is rendered
    wrapper.findComponent({ name: 'GeneCard' }).vm.$emit('gene-score-updated', {
      score: 0.85,
      symbol: 'PKD1',
    });
    await wrapper.vm.$nextTick();

    wrapper
      .findComponent({ name: 'InheritanceCard' })
      .vm.$emit('inheritance-score-updated', {
        score: 0.6,
        pattern: 'Inherited dominant',
      });
    await wrapper.vm.$nextTick();

    // Call downloadResults CSV
    wrapper.vm.downloadResults('csv');

    expect(exportUtils.generateCSV).toHaveBeenCalledTimes(1);
    expect(exportUtils.downloadFile).toHaveBeenCalledTimes(1);
  });

  it('triggers Excel export on downloadResults("excel")', async () => {
    const wrapper = mountWithPlugins(ScoringView, {
      global: {
        stubs: {
          VariantCard: {
            name: 'VariantCard',
            template: '<div></div>',
            emits: ['variant-score-updated'],
          },
          GeneCard: {
            name: 'GeneCard',
            template: '<div></div>',
            emits: ['gene-score-updated'],
          },
          InheritanceCard: {
            name: 'InheritanceCard',
            template: '<div></div>',
            emits: ['inheritance-score-updated'],
          },
          CombinedScoreCard: true,
          CollaborationLinks: true,
        },
      },
    });

    // Populate variant score first
    wrapper
      .findComponent({ name: 'VariantCard' })
      .vm.$emit('variant-score-updated', {
        score: 0.75,
        prioritizedGeneSymbol: 'PKD1',
        frequencyExtracted: { gnomade: 0.0, gnomadg: 0.0001 },
        geneSummary: { most_severe_consequence: 'missense_variant' },
      });
    await wrapper.vm.$nextTick();

    wrapper.findComponent({ name: 'GeneCard' }).vm.$emit('gene-score-updated', {
      score: 0.85,
      symbol: 'PKD1',
    });
    await wrapper.vm.$nextTick();

    wrapper
      .findComponent({ name: 'InheritanceCard' })
      .vm.$emit('inheritance-score-updated', {
        score: 0.6,
      });
    await wrapper.vm.$nextTick();

    // Call downloadResults Excel
    wrapper.vm.downloadResults('excel');

    expect(exportUtils.generateExcel).toHaveBeenCalledTimes(1);
  });

  it('navigates to search view with query parameters on navigateToEditSearch', async () => {
    const wrapper = mountWithPlugins(ScoringView, {
      global: {
        stubs: {
          VariantCard: true,
          GeneCard: true,
          InheritanceCard: true,
          CombinedScoreCard: true,
          CollaborationLinks: true,
        },
      },
    });

    wrapper.vm.navigateToEditSearch();

    expect(mockPush).toHaveBeenCalledWith({
      name: 'SearchPage',
      query: {
        variant: 'chr16-2138714-C-T',
        variant2: '',
        inheritance: 'Inherited dominant',
        segregation: '0.05',
        assembly: 'GRCh38',
      },
    });
  });

  const completeScores = (wrapper) => {
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.9,
      prioritizedGeneSymbol: 'PKD1',
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.94, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.1 });
  };

  it.each(['Autosomal dominant', 'X-linked', 'constructor', ' '])(
    'refuses to score or export the unrecognised inheritance label "%s"',
    async (label) => {
      mockRoute.query = { inheritance: label };
      const wrapper = mountScoring();
      completeScores(wrapper);
      await wrapper.vm.$nextTick();
      expect(wrapper.vm.combinedScoreAvailable).toBe(false);
      expect(wrapper.text()).toContain('Unrecognised inheritance pattern');
      expect(wrapper.text()).toContain('X-linked recessive');
      expect(wrapper.text()).toContain('Compound heterozygous (confirmed)');
      wrapper.vm.downloadResults();
      expect(exportUtils.generateCSV).not.toHaveBeenCalled();
      wrapper.unmount();
    },
  );

  it.each([
    ['de novo', 'Denovo'],
    ['inherited  Dominant ', 'Inherited dominant'],
    [undefined, 'Inherited dominant'],
  ])('reads the inheritance label %s as %s', async (label, canonical) => {
    mockRoute.params.inheritance = label;
    const wrapper = mountScoring();
    completeScores(wrapper);
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.inheritance).toBe(canonical);
    expect(wrapper.vm.combinedScoreAvailable).toBe(true);
    wrapper.unmount();
  });

  it('refuses a compound assessment whose two variants are in different genes', async () => {
    mockRoute.query = {
      inheritance: 'Compound heterozygous (confirmed)',
      variant2: 'chr22-36265860-A-G',
    };
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.9,
      isCompoundHet: true,
      prioritizedGeneSymbol: 'PKD1',
      secondVariantData: { prioritizedGeneSymbol: 'APOL1' },
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.94, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.combinedScoreAvailable).toBe(false);
    expect(wrapper.text()).toContain('PKD1');
    expect(wrapper.text()).toContain('APOL1');
    expect(wrapper.text()).toMatch(/same gene/i);
    wrapper.unmount();
  });

  it('completes a compound assessment when both variants share a gene', async () => {
    mockRoute.query = {
      inheritance: 'Compound heterozygous (confirmed)',
      variant2: 'chr16-2138715-C-T',
    };
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.9,
      isCompoundHet: true,
      prioritizedGeneSymbol: 'PKD1',
      secondVariantData: { prioritizedGeneSymbol: 'PKD1' },
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.94, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.combinedScoreAvailable).toBe(true);
    expect(wrapper.text()).not.toMatch(/same gene/i);
    wrapper.unmount();
  });

  describe('compound heterozygous pair', () => {
    const annotationOf = (variantKey, ...hgvsc) => ({
      variantKey,
      transcript_consequences: hgvsc.map((value) => ({ hgvsc: value })),
    });
    const scorePair = async (first, second, secondGene = 'CFTR') => {
      mockRoute.query = {
        inheritance: 'Compound heterozygous (confirmed)',
        variant2: 'second-variant',
      };
      const wrapper = mountScoring();
      wrapper.vm.handleVariantScoreUpdate({
        score: 0.9,
        prioritizedGeneSymbol: 'CFTR',
        geneSummary: { fullAnnotation: first },
        secondVariantData: {
          prioritizedGeneSymbol: secondGene,
          geneSummary: { fullAnnotation: second },
        },
      });
      wrapper.vm.handleGeneScoreUpdate({ score: 0.94, symbol: 'CFTR' });
      wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
      await wrapper.vm.$nextTick();
      return wrapper;
    };
    const expectNoScore = (wrapper) => {
      expect(wrapper.vm.combinedScoreAvailable).toBe(false);
      wrapper.vm.downloadResults();
      expect(exportUtils.generateCSV).not.toHaveBeenCalled();
    };

    it.each([
      [
        'the same coordinates',
        annotationOf('7-117559593-T-C'),
        annotationOf('7-117559593-T-C'),
      ],
      [
        // Both spellings are c.1521_1523del in VEP; the repeat allows either.
        'two spellings of one deletion',
        annotationOf('7-117559590-ATCT-A', 'NM_000492.4:c.1521_1523del'),
        annotationOf('7-117559591-TCTT-T', 'NM_000492.4:c.1521_1523del'),
      ],
    ])('refuses %s as two alleles', async (_, first, second) => {
      const wrapper = await scorePair(first, second);
      expectNoScore(wrapper);
      expect(wrapper.text()).toContain('same allele');
      expect(wrapper.text()).toContain('Homozygous recessive');
      wrapper.unmount();
    });

    it('scores two different alleles at one position', async () => {
      const wrapper = await scorePair(
        annotationOf('7-117559593-T-C', 'NM_000492.4:c.1522T>C'),
        annotationOf('7-117559593-T-G', 'NM_000492.4:c.1522T>G'),
      );
      expect(wrapper.vm.combinedScoreAvailable).toBe(true);
      wrapper.unmount();
    });

    it.each(['', 'N/A', null])(
      'refuses a second variant whose gene is %s',
      async (gene) => {
        const wrapper = await scorePair(
          annotationOf('7-117559593-T-C'),
          annotationOf('7-50000000-T-A'),
          gene,
        );
        expectNoScore(wrapper);
        expect(wrapper.text()).toContain(
          'No gene could be resolved for the second variant',
        );
        wrapper.unmount();
      },
    );

    it('shows no pair error while loading and keeps the message of a failed variant', async () => {
      mockRoute.query = {
        inheritance: 'Compound heterozygous (confirmed)',
        variant2: 'chr16-2138714-C-T',
      };
      const wrapper = mountScoring();
      expect(wrapper.vm.assessmentError).toBe('');
      wrapper.vm.handleVariantScoreUpdate({
        score: null,
        error: 'Annotation request failed.',
        prioritizedGeneSymbol: '',
      });
      expect(wrapper.vm.assessmentError).toBe(
        'Annotation request failed. Use Edit Search to try the assessment again.',
      );
      wrapper.unmount();
    });
  });

  it('records an imputed CADD score in the export', () => {
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
      caddDefaultUsed: true,
      selectedTranscript: { transcript_id: 'T1' },
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    wrapper.vm.downloadResults();
    const [headers, data] = exportUtils.generateCSV.mock.calls[0];
    expect(headers).toContain('CADD_Default_Used');
    expect(data[headers.indexOf('CADD_Default_Used')]).toBe('Yes');
    wrapper.unmount();
  });

  it('records which gnomAD frequencies were imputed in the export', () => {
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
      caddDefaultUsed: false,
      frequencyExtracted: { gnomadg: 0.0624 },
      selectedTranscript: { transcript_id: 'T1' },
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    wrapper.vm.downloadResults();
    const [headers, data] = exportUtils.generateCSV.mock.calls[0];
    // gnomADe is the most influential feature in the model, so an export that
    // flags only CADD misrepresents how the score was reached.
    expect(headers).toContain('GnomAD_Default_Used');
    expect(data[headers.indexOf('GnomAD_Default_Used')]).toBe('gnomADe');
    wrapper.unmount();
  });

  it('records imputed inputs of the second compound variant', () => {
    mockRoute.query = {
      inheritance: 'Compound heterozygous (confirmed)',
      variant2: 'chr16-2138715-C-T',
    };
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
      selectedTranscript: { transcript_id: 'T1' },
      secondVariantData: {
        prioritizedGeneSymbol: 'PKD1',
        caddDefaultUsed: true,
        frequencyExtracted: { gnomadg: 0.01 },
        selectedTranscript: { transcript_id: 'T2' },
      },
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    wrapper.vm.downloadResults();
    const [headers, data] = exportUtils.generateCSV.mock.calls[0];
    expect(data[headers.indexOf('V2_CADD_Default_Used')]).toBe('Yes');
    expect(data[headers.indexOf('V2_GnomAD_Default_Used')]).toBe('gnomADe');
    wrapper.unmount();
  });

  it('exports transcript version notices of both variants', () => {
    mockRoute.query = {
      inheritance: 'Compound heterozygous (confirmed)',
      variant2: 'NM_2:c.2A>G',
    };
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
      transcriptNotice: 'Scored as NM_1:c.1A>G.',
      secondVariantData: {
        prioritizedGeneSymbol: 'PKD1',
        transcriptNotice: 'Scored as NM_2:c.2A>G.',
      },
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.8 });
    wrapper.vm.downloadResults();
    const [headers, data] = exportUtils.generateCSV.mock.calls[0];
    expect(data[headers.indexOf('Notes')]).toBe(
      'Scored as NM_1:c.1A>G. Scored as NM_2:c.2A>G.',
    );
    wrapper.unmount();
  });

  it('notes a segregation p-value that was ignored', async () => {
    mockRoute.query = { inheritance: 'Denovo', segregation: '0.001' };
    const wrapper = mountScoring();
    wrapper.vm.handleVariantScoreUpdate({
      score: 0.5,
      prioritizedGeneSymbol: 'PKD1',
    });
    wrapper.vm.handleGeneScoreUpdate({ score: 0.5, symbol: 'PKD1' });
    wrapper.vm.handleInheritanceScoreUpdate({ score: 0.95 });
    await wrapper.vm.$nextTick();
    wrapper.vm.downloadResults();
    const [headers, data] = exportUtils.generateCSV.mock.calls[0];
    // Otherwise the CSV shows a p-value beside "penalty applied: No" and an
    // inheritance score the p-value played no part in.
    expect(data[headers.indexOf('Segregation_P_Value')]).toBe('0.001');
    expect(data[headers.indexOf('Notes')]).toMatch(
      /ignored.*carries no segregation evidence/i,
    );
    wrapper.unmount();
  });

  describe('export context', () => {
    const completeAssessment = (wrapper, overrides = {}) => {
      wrapper.vm.handleVariantScoreUpdate({
        score: 0.75,
        prioritizedGeneSymbol: 'PKD1',
        geneSummary: {
          most_severe_consequence: 'missense_variant',
          hgnc_id: 'HGNC:12363, HGNC:9008',
        },
        prioritizedHgncId: 'HGNC:9008',
        selectedTranscript: { transcript_id: 'ENST00000262304.9' },
        ...overrides,
      });
      wrapper.vm.handleGeneScoreUpdate({ score: 0.75, symbol: 'PKD1' });
      wrapper.vm.handleInheritanceScoreUpdate({
        score: 0.4983,
        pattern: 'Inherited dominant',
      });
    };

    it('records assembly, tier and the missing segregation penalty', () => {
      mockRoute.query = { assembly: 'GRCh37', segregation: '' };
      const wrapper = mountScoring();
      completeAssessment(wrapper);
      wrapper.vm.downloadResults();
      const [headers, data] = exportUtils.generateCSV.mock.calls[0];
      expect(data[headers.indexOf('Genome_Assembly')]).toBe('GRCh37');
      expect(data[headers.indexOf('NCS_Tier')]).toBe('Moderate Priority');
      expect(data[headers.indexOf('Missing_Segregation_Penalty_Applied')]).toBe(
        'Yes',
      );
      wrapper.unmount();
    });

    it('exports the NCS value the card shows, not a value in the next tier', () => {
      const wrapper = mountScoring();
      completeAssessment(wrapper);
      wrapper.vm.downloadResults();
      const [headers, data] = exportUtils.generateCSV.mock.calls[0];
      // 0.75 * 4 + 0.75 * 4 + 0.4983 * 2 = 6.9966
      expect(data[headers.indexOf('NCS_Combined_Score')]).toBe(6.99);
      expect(data[headers.indexOf('NCS_Tier')]).toBe('Moderate Priority');
      wrapper.unmount();
    });

    it('writes score cells as numbers so Excel can use them', async () => {
      const wrapper = mountScoring();
      completeAssessment(wrapper);
      wrapper.vm.downloadResults('excel');
      const [headers, data] = exportUtils.generateExcel.mock.calls[0];
      for (const field of [
        'NCS_Combined_Score',
        'Gene_Score',
        'Variant_Score',
        'Inheritance_Score',
      ]) {
        expect(typeof data[headers.indexOf(field)]).toBe('number');
      }
      wrapper.unmount();
    });

    it('exports the prioritized gene HGNC id and the p-value header', () => {
      const wrapper = mountScoring();
      completeAssessment(wrapper);
      wrapper.vm.downloadResults();
      const [headers, data] = exportUtils.generateCSV.mock.calls[0];
      expect(data[headers.indexOf('HGNC_ID')]).toBe('HGNC:9008');
      expect(headers).toContain('Segregation_P_Value');
      expect(headers).not.toContain('Segregation_Probability');
      wrapper.unmount();
    });
  });

  it.each(['N/A', 'NA', '  '])(
    'treats the placeholder gene symbol %s as unresolved instead of a gene',
    async (symbol) => {
      const wrapper = mountScoring();
      wrapper.vm.handleVariantScoreUpdate({
        score: 0.4,
        geneSummary: { gene_symbol: symbol },
      });
      await wrapper.vm.$nextTick();
      expect(wrapper.vm.geneSymbol).toBe('');
      expect(wrapper.text()).toContain('No gene could be resolved');
      expect(wrapper.text()).not.toContain('Gene score is unavailable');
      expect(wrapper.findComponent({ name: 'GeneCard' }).exists()).toBe(false);
      wrapper.unmount();
    },
  );
});
