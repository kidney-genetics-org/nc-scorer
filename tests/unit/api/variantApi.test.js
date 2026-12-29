import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import axios from 'axios';
import { analyzeVariant } from 'variant-linker';
import { queryVariant } from '@/api/variantApi.js';
import { coordinateCache } from '@/services/coordinateCache.js';
import { useApiCache } from '@/composables/useApiCache.js';
import { useSettingsStore } from '@/stores/settingsStore.js';
import { useNotifications } from '@/composables/useNotifications.js';

vi.mock('variant-linker', () => ({
  analyzeVariant: vi.fn(),
  scoring: { parseScoringConfig: () => ({}) },
}));
vi.mock('axios', () => ({ default: { get: vi.fn() } }));
vi.mock('@/composables/useNotifications', () => ({
  useNotifications: vi.fn(),
}));

beforeEach(() => {
  setActivePinia(createPinia());
  coordinateCache.memoryCache.clear();
  axios.get.mockReset();
  useNotifications.mockReturnValue({
    notifyRetry: vi.fn(),
    notifySuccess: vi.fn(),
  });
  analyzeVariant.mockReset();
  analyzeVariant.mockResolvedValue([
    { annotationData: [{ variantKey: '1-100-A-G' }] },
  ]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('queryVariant', () => {
  it('canonicalizes assembly before reusing coordinates and annotation cache entries', async () => {
    const apiCache = useApiCache();
    coordinateCache.set('NM_TEST:c.1A>G', '1-100-A-G', null, 'GRCh37');
    await queryVariant('NM_TEST:c.1A>G', { apiCache, assembly: ' grch37 ' });
    expect(analyzeVariant).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: '1-100-A-G',
        requestOptions: expect.objectContaining({
          baseUrl: '/ensembl_grch37',
          assembly: 'GRCh37',
        }),
      }),
    );
    const cached = await queryVariant('NM_TEST:c.1A>G', {
      apiCache,
      assembly: 'GRCh37',
    });
    expect(cached.source.fromCache).toBe(true);
    expect(analyzeVariant).toHaveBeenCalledTimes(1);
  });

  it.each(['GRCh36', '', null, 37, ['GRCh37']])(
    'rejects unsupported assembly %j before reading caches or sending a request',
    async (assembly) => {
      const apiCache = { getCachedItem: vi.fn(), generateCacheKey: vi.fn() };
      await expect(
        queryVariant('1-100-A-G', { assembly, apiCache }),
      ).rejects.toThrow('Unsupported genome assembly');
      expect(apiCache.getCachedItem).not.toHaveBeenCalled();
      expect(analyzeVariant).not.toHaveBeenCalled();
    },
  );

  it('reuses only the exact annotation request from cache', async () => {
    const apiCache = useApiCache();
    const first = await queryVariant('1-100-A-G', { apiCache });
    const second = await queryVariant('1-100-A-G', { apiCache });
    expect(second.source.fromCache).toBe(true);
    expect(second.data).toEqual(first.data);
    expect(analyzeVariant).toHaveBeenCalledTimes(1);
    await queryVariant('1-100-A-G', { apiCache, filter: '{"impact":"HIGH"}' });
    expect(analyzeVariant).toHaveBeenCalledTimes(2);
  });

  it('passes batch and output options without writing single-variant caches', async () => {
    const apiCache = useApiCache();
    analyzeVariant.mockResolvedValueOnce('variant,score\n1-100-A-G,0.5');
    const result = await queryVariant(['1-100-A-G', '2-200-C-T'], {
      apiCache,
      output: 'CSV',
      filter: 'test',
    });
    expect(result.data).toBe('variant,score\n1-100-A-G,0.5');
    expect(analyzeVariant).toHaveBeenCalledWith(
      expect.objectContaining({
        variants: ['1-100-A-G', '2-200-C-T'],
        output: 'CSV',
        filter: 'test',
        cache: false,
      }),
    );
    expect(apiCache.stats.value.itemCount).toBe(0);
  });

  it.each(['GRCh37', 'GRCh38'])(
    'uses the public %s endpoint outside development',
    async (assembly) => {
      vi.stubEnv('DEV', false);
      vi.stubGlobal('window', undefined);
      await queryVariant('1-100-A-G', { assembly });
      const expected =
        assembly === 'GRCh37'
          ? 'https://grch37.rest.ensembl.org'
          : 'https://rest.ensembl.org';
      const params = analyzeVariant.mock.calls[0][0];
      expect(params.requestOptions).toEqual(
        expect.objectContaining({
          baseUrl: expected,
          assembly,
        }),
      );
      expect(params.recoderOptions).not.toHaveProperty('__ncEnsemblBaseUrl');
      expect(params.vepOptions).not.toHaveProperty('__ncEnsemblBaseUrl');
    },
  );

  it('attaches the original HGVS notation to an accelerated object result', async () => {
    coordinateCache.set('NM_TEST:c.1A>G', '1-100-A-G', 'TEST');
    analyzeVariant.mockResolvedValueOnce({
      annotationData: [{ variantKey: '1-100-A-G', gene_symbol: ['TEST'] }],
    });
    const result = await queryVariant('NM_TEST:c.1A>G');
    expect(result.data.originalInput).toBe('NM_TEST:c.1A>G');
    expect(result.data.vcfString).toBe('1-100-A-G');
    expect(result.source.accelerated).toBe(true);
    expect(coordinateCache.getGeneSymbol('NM_TEST:c.1A>G')).toBe('TEST');
  });

  it('prefetches a known gene only for an annotation cache miss', async () => {
    const apiCache = useApiCache();
    coordinateCache.set('NM_TEST:c.1A>G', '1-100-A-G', 'TEST');
    axios.get.mockResolvedValueOnce({ data: { symbol: 'TEST' } });
    await queryVariant('NM_TEST:c.1A>G', { apiCache });
    await queryVariant('NM_TEST:c.1A>G', { apiCache });
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(analyzeVariant).toHaveBeenCalledTimes(1);
    expect(
      apiCache.getCachedItem(apiCache.generateCacheKey('gene', 'TEST')).data
        .symbol,
    ).toBe('TEST');
  });

  it('returns annotations even if speculative gene fetching fails', async () => {
    const apiCache = useApiCache();
    coordinateCache.set('NM_TEST:c.1A>G', '1-100-A-G', 'TEST');
    axios.get.mockRejectedValueOnce(
      Object.assign(new Error('Not found'), { response: { status: 404 } }),
    );
    const result = await queryVariant('NM_TEST:c.1A>G', { apiCache });
    expect(result.data[0].annotationData[0].variantKey).toBe('1-100-A-G');
  });

  it.each([true, false])(
    'recovers from a transient analysis error with caller feedback=%s',
    async (callbacks) => {
      vi.useFakeTimers();
      const error = Object.assign(new Error('Service unavailable'), {
        response: { status: 503 },
      });
      analyzeVariant
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ annotationData: [] });
      const onRetry = vi.fn();
      const onSuccess = vi.fn();
      const options = callbacks ? { onRetry, onSuccess } : {};
      await Promise.all([
        expect(queryVariant('1-100-A-G', options)).resolves.toMatchObject({
          data: { annotationData: [] },
        }),
        vi.runAllTimersAsync(),
      ]);
      expect(analyzeVariant).toHaveBeenCalledTimes(2);
      if (callbacks) {
        expect(onRetry).toHaveBeenCalledWith(error, 1);
        expect(onSuccess).toHaveBeenCalledWith(1);
      }
    },
  );

  it('can retry a batch analysis outside a notification context', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    useNotifications.mockImplementationOnce(() => {
      throw new Error('No store');
    });
    analyzeVariant
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce([]);
    await Promise.all([
      expect(queryVariant(['1-100-A-G'])).resolves.toMatchObject({ data: [] }),
      vi.runAllTimersAsync(),
    ]);
    expect(analyzeVariant).toHaveBeenCalledTimes(2);
  });
  it('updates the caller retry state when an analysis request fails', async () => {
    const error = Object.assign(new Error('Invalid variant'), {
      response: { status: 400 },
    });
    analyzeVariant.mockRejectedValueOnce(error);
    const retryState = { attempts: 0, lastError: null };
    await expect(queryVariant('1-100-A-G', { retryState })).rejects.toBe(error);
    expect(retryState.attempts).toBe(1);
    expect(retryState.lastError).toBe(error);
  });
  it('passes the selected assembly and baseUrl via requestOptions without legacy __ncEnsemblBaseUrl', async () => {
    await Promise.all([
      queryVariant('1-100-A-G', { assembly: 'GRCh37' }),
      queryVariant('1-100-A-G', { assembly: 'GRCh38' }),
    ]);
    const [legacy, current] = analyzeVariant.mock.calls.map(
      ([params]) => params,
    );
    expect(legacy.requestOptions).toEqual(
      expect.objectContaining({
        baseUrl: '/ensembl_grch37',
        assembly: 'GRCh37',
      }),
    );
    expect(current.requestOptions).toEqual(
      expect.objectContaining({
        baseUrl: '/ensembl',
        assembly: 'GRCh38',
      }),
    );
    for (const call of [legacy, current]) {
      expect(call.recoderOptions).not.toHaveProperty('__ncEnsemblBaseUrl');
      expect(call.vepOptions).not.toHaveProperty('__ncEnsemblBaseUrl');
    }
  });

  it.each(['request', 'preference'])(
    'does not reuse or persist coordinate shortcuts when caching is bypassed by %s',
    async (bypass) => {
      const apiCache = useApiCache();
      if (bypass === 'preference') useSettingsStore().setCacheEnabled(false);
      coordinateCache.set('NM_TEST:c.1A>G', '1-100-A-G');
      await queryVariant('NM_TEST:c.1A>G', {
        apiCache,
        skipCache: bypass === 'request',
      });
      expect(analyzeVariant.mock.calls[0][0].variant).toBe('NM_TEST:c.1A>G');
      expect(coordinateCache.getVcf('1-100-A-G')).toBeNull();
    },
  );

  it('does not alias annotation metadata across different input notations', async () => {
    const apiCache = useApiCache();
    coordinateCache.set('NM_TEST:c.1A>G', '1-100-A-G');
    await queryVariant('NM_TEST:c.1A>G', { apiCache });
    analyzeVariant.mockResolvedValueOnce([{ originalInput: '1-100-A-G' }]);
    const result = await queryVariant('1-100-A-G', { apiCache });
    expect(result.data[0].originalInput).toBe('1-100-A-G');
  });

  it('does not collapse multiple resolved variants into one cached coordinate', async () => {
    analyzeVariant.mockResolvedValueOnce([
      { annotationData: [{ variantKey: '1-100-A-G' }] },
      { annotationData: [{ variantKey: '2-200-A-G' }] },
    ]);
    await queryVariant('NM_TEST:c.1A>G');
    expect(coordinateCache.getVcf('NM_TEST:c.1A>G')).toBeNull();
  });

  it('persists the prioritized gene symbol, not the first of all transcripts', async () => {
    analyzeVariant.mockResolvedValueOnce([
      {
        annotationData: [
          {
            variantKey: '16-2138715-G-A',
            // VEP returns every overlapping gene, sorted alphabetically.
            gene_symbol: ['MIR1225', 'MIR6511B1', 'PKD1'],
            transcript_consequences: [
              { gene_symbol: 'MIR6511B1', impact: 'MODIFIER' },
              { gene_symbol: 'MIR1225', impact: 'MODIFIER' },
              {
                gene_symbol: 'PKD1',
                impact: 'MODERATE',
                mane: 'MANE_Select',
              },
            ],
          },
        ],
      },
    ]);
    await queryVariant('NM_001009944.3:c.11698G>A');
    expect(coordinateCache.getGeneSymbol('NM_001009944.3:c.11698G>A')).toBe(
      'PKD1',
    );
  });

  it('keeps a single retry budget instead of multiplying variant-linker attempts', async () => {
    vi.useFakeTimers();
    const notifyRetry = vi.fn();
    useNotifications.mockReturnValue({ notifyRetry, notifySuccess: vi.fn() });
    const error = Object.assign(new Error('Service unavailable'), {
      response: { status: 503, headers: {} },
    });
    analyzeVariant.mockRejectedValue(error);
    await Promise.all([
      expect(queryVariant('1-100-A-G')).rejects.toBe(error),
      vi.runAllTimersAsync(),
    ]);
    // One initial attempt plus two outer retries, with variant-linker's own
    // retry loop disabled, bounds a terminal failure at three HTTP rounds.
    // Two is deliberate: Ensembl returning 503 twice in a row under load is
    // ordinary, so a single retry failed requests that used to succeed. The
    // old nested layers made 20 requests over 67.6 s for the same failure.
    expect(analyzeVariant).toHaveBeenCalledTimes(3);
    expect(analyzeVariant.mock.calls[0][0].requestOptions.maxRetries).toBe(0);
    expect(notifyRetry).toHaveBeenCalledWith(
      '1-100-A-G',
      1,
      'Service unavailable',
      2,
    );
  });

  it('waits for the server cooldown instead of re-requesting immediately', async () => {
    vi.useFakeTimers();
    const error = Object.assign(new Error('Too many requests'), {
      response: { status: 429, headers: { 'retry-after': '2' } },
    });
    analyzeVariant
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({ annotationData: [] });
    const pending = queryVariant('1-100-A-G');
    await vi.advanceTimersByTimeAsync(500);
    expect(analyzeVariant).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(analyzeVariant).toHaveBeenCalledTimes(2);
    await expect(pending).resolves.toMatchObject({
      data: { annotationData: [] },
    });
  });

  it('stops retrying as soon as the caller aborts', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const error = Object.assign(new Error('Service unavailable'), {
      response: { status: 503, headers: {} },
    });
    analyzeVariant.mockRejectedValue(error);
    const pending = queryVariant('1-100-A-G', { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await expect(pending).rejects.toBe(error);
    expect(analyzeVariant).toHaveBeenCalledTimes(1);
  });

  it('forwards AbortSignal in requestOptions to analyzeVariant', async () => {
    const controller = new AbortController();
    await queryVariant('1-100-A-G', { signal: controller.signal });
    expect(analyzeVariant).toHaveBeenCalledWith(
      expect.objectContaining({
        requestOptions: expect.objectContaining({
          signal: controller.signal,
        }),
      }),
    );
  });

  it.each([
    [
      'an annotation error',
      [{ variantKey: '1-100-A-G', error: 'No annotation returned' }],
    ],
    ['no annotation', []],
  ])('does not cache a response with %s', async (_name, annotationData) => {
    const apiCache = useApiCache();
    const response = { variantKey: '1-100-A-G', annotationData };
    analyzeVariant.mockResolvedValueOnce(response);
    const first = await queryVariant('NM_TEST:c.1A>G', { apiCache });
    expect(first.data).toEqual(response);
    expect(coordinateCache.getVcf('NM_TEST:c.1A>G')).toBeNull();
    const second = await queryVariant('NM_TEST:c.1A>G', { apiCache });
    expect(second.source.fromCache).toBe(false);
    expect(analyzeVariant).toHaveBeenCalledTimes(2);
  });

  it('reports a transcript version fallback on fresh and cached results', async () => {
    const apiCache = useApiCache();
    const fallback = {
      originalVariant: 'NM_TEST.9:c.1A>G',
      fallbackVariant: 'NM_TEST:c.1A>G',
      reason: 'Transcript version caused Variant Recoder failure',
    };
    analyzeVariant.mockResolvedValueOnce({
      meta: { transcriptVersionFallback: fallback },
      annotationData: [{ variantKey: '1-100-A-G' }],
    });
    const fresh = await queryVariant('NM_TEST.9:c.1A>G', { apiCache });
    const cached = await queryVariant('NM_TEST.9:c.1A>G', { apiCache });
    expect(cached.source.fromCache).toBe(true);
    expect(fresh.transcriptVersionFallback).toEqual(fallback);
    expect(cached.transcriptVersionFallback).toEqual(fallback);
    // A coordinate shortcut would skip the recoder and lose the warning.
    expect(coordinateCache.getVcf('NM_TEST.9:c.1A>G')).toBeNull();
  });

  it('reports no fallback when the submitted transcript was resolved', async () => {
    const apiCache = useApiCache();
    for (let i = 0; i < 2; i++) {
      const result = await queryVariant('1-100-A-G', { apiCache });
      expect(result.transcriptVersionFallback).toBeNull();
    }
  });

  it('requests only vcf_string fields from Variant Recoder by default', async () => {
    await queryVariant('NM_TEST:c.1A>G');
    expect(analyzeVariant).toHaveBeenCalledWith(
      expect.objectContaining({
        recoderOptions: { vcf_string: '1', fields: 'vcf_string' },
      }),
    );
  });

  it('accelerates batch requests via coordinateCache, preserves originalInput with duplicates, and warms new entries', async () => {
    coordinateCache.set(
      'NM_001009944.3:c.11935C>T',
      '16-2090952-G-A',
      'PKD1',
      'GRCh38',
    );
    analyzeVariant.mockResolvedValueOnce({
      annotationData: [
        {
          input: '16-2090952-G-A',
          variantKey: '16-2090952-G-A',
          nephro_variant_score: 0.7,
          transcript_consequences: [
            { gene_symbol: 'PKD1', mane: 'MANE_Select' },
          ],
        },
        {
          originalInput: 'NM_NEW:c.1A>G',
          input: '1-100-A-G',
          variantKey: '1-100-A-G',
          nephro_variant_score: 0.4,
          transcript_consequences: [
            { gene_symbol: 'MIR999', impact: 'MODIFIER' },
            { gene_symbol: 'PKD2', impact: 'MODERATE', mane: 'MANE_Select' },
          ],
        },
      ],
    });

    const result = await queryVariant(
      [
        'NM_001009944.3:c.11935C>T',
        'NM_001009944.3:c.11935C>T',
        'NM_NEW:c.1A>G',
      ],
      { skipCache: true, assembly: 'GRCh38' },
    );

    expect(analyzeVariant).toHaveBeenCalledWith(
      expect.objectContaining({
        variants: ['16-2090952-G-A', '16-2090952-G-A', 'NM_NEW:c.1A>G'],
      }),
    );
    expect(result.source.accelerated).toBe(true);
    expect(result.data.annotationData[0]).toMatchObject({
      originalInput: 'NM_001009944.3:c.11935C>T',
      vcfString: '16-2090952-G-A',
      variantKey: '16-2090952-G-A',
    });
    expect(coordinateCache.getVcf('NM_NEW:c.1A>G', 'GRCh38')).toBe('1-100-A-G');
    expect(coordinateCache.getGeneSymbol('NM_NEW:c.1A>G', 'GRCh38')).toBe(
      'PKD2',
    );
  });

  it('preserves distinct originalInput mappings when multiple cached HGVS inputs share one VCF coordinate', async () => {
    coordinateCache.set('NM_A:c.1A>G', '16-2090952-G-A', 'PKD1', 'GRCh38');
    coordinateCache.set('NM_B:c.2A>G', '16-2090952-G-A', 'PKD1', 'GRCh38');
    analyzeVariant.mockResolvedValueOnce({
      annotationData: [
        {
          input: '16-2090952-G-A',
          variantKey: '16-2090952-G-A',
          nephro_variant_score: 0.7,
        },
      ],
    });

    const result = await queryVariant(['NM_A:c.1A>G', 'NM_B:c.2A>G'], {
      skipCache: true,
    });

    const originals = result.data.annotationData.map((a) => a.originalInput);
    expect(originals).toEqual(['NM_A:c.1A>G', 'NM_B:c.2A>G']);
  });

  it('respects cacheEnabled=false and skips multi-allelic warming on batch requests', async () => {
    const apiCache = useApiCache();
    useSettingsStore().setCacheEnabled(false);
    coordinateCache.set('NM_CACHED:c.1A>G', '16-2090952-G-A', 'PKD1', 'GRCh38');
    analyzeVariant.mockResolvedValueOnce({
      annotationData: [
        {
          originalInput: 'NM_CACHED:c.1A>G',
          variantKey: '16-2090952-G-A',
        },
        {
          originalInput: 'NM_FRESH:c.2A>G',
          variantKey: '12-88101183-T-C',
        },
      ],
    });

    const disabledRes = await queryVariant(
      ['NM_CACHED:c.1A>G', 'NM_FRESH:c.2A>G'],
      { apiCache, skipCache: true },
    );
    expect(analyzeVariant.mock.calls[0][0].variants).toEqual([
      'NM_CACHED:c.1A>G',
      'NM_FRESH:c.2A>G',
    ]);
    expect(disabledRes.source.accelerated).toBe(false);
    expect(coordinateCache.getVcf('NM_FRESH:c.2A>G', 'GRCh38')).toBeNull();

    // Re-enable cache and verify multi-allelic rsIDs are not collapsed into one coordinate
    useSettingsStore().setCacheEnabled(true);
    analyzeVariant.mockResolvedValueOnce({
      annotationData: [
        { originalInput: 'rs1042522', variantKey: '17-7676154-G-C' },
        { originalInput: 'rs1042522', variantKey: '17-7676154-G-T' },
      ],
    });
    await queryVariant(['rs1042522'], { apiCache, skipCache: true });
    expect(coordinateCache.getVcf('rs1042522', 'GRCh38')).toBeNull();
  });

  it('forwards postConcurrency via requestOptions and enableVariantLinkerCache via cache option', async () => {
    await queryVariant(['1-100-A-G', '2-200-C-T'], {
      requestOptions: { postConcurrency: 2 },
      enableVariantLinkerCache: true,
    });
    expect(analyzeVariant).toHaveBeenCalledWith(
      expect.objectContaining({
        cache: true,
        requestOptions: expect.objectContaining({
          postConcurrency: 2,
          baseUrl: '/ensembl',
          assembly: 'GRCh38',
        }),
      }),
    );
  });
});
