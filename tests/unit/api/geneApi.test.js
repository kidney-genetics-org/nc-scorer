import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { createPinia, setActivePinia } from 'pinia';
import {
  fetchGeneDetails,
  fetchGeneSearchIndices,
  fetchAllGeneScores,
} from '@/api/geneApi.js';
import geneApiConfig from '@/config/geneApiConfig.json';
import { useApiCache } from '@/composables/useApiCache.js';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));

beforeEach(() => {
  axios.get.mockReset();
  setActivePinia(createPinia());
});
afterEach(() => vi.useRealTimers());

// The published indices are sorted independently: symbols alphabetically,
// HGNC IDs numerically. These fixtures reproduce that, so a positional pairing
// of the two files produces wrong gene associations.
const summaryRows = [
  { symbol: 'PPP2CA', hgncIdInt: 9299, ngs: 0.917 },
  { symbol: 'COL4A5', hgncIdInt: 2207, ngs: 0.74 },
  { symbol: 'C9orf72', hgncIdInt: 28337, ngs: 0.52 },
  { symbol: 'PKD1', hgncIdInt: 9008, ngs: 0.93 },
];

const mockSummary = (rows = summaryRows) => {
  axios.get.mockImplementation(async (url) => {
    if (url === geneApiConfig.geneInfoSummaryUrl) return { data: rows };
    throw new Error(`unexpected request: ${url}`);
  });
};

describe('gene search indices', () => {
  it('pairs each symbol with its own HGNC ID from the gene info summary', async () => {
    mockSummary();
    const apiCache = useApiCache();
    const result = await fetchGeneSearchIndices({ apiCache });

    expect(result.hgncToSymbolMap).toEqual({
      9299: 'PPP2CA',
      2207: 'COL4A5',
      28337: 'C9orf72',
      9008: 'PKD1',
    });
    expect(result.combinedItems).toEqual([
      { symbol: 'C9orf72', hgncId: '28337', display: 'C9orf72 (HGNC:28337)' },
      { symbol: 'COL4A5', hgncId: '2207', display: 'COL4A5 (HGNC:2207)' },
      { symbol: 'PKD1', hgncId: '9008', display: 'PKD1 (HGNC:9008)' },
      { symbol: 'PPP2CA', hgncId: '9299', display: 'PPP2CA (HGNC:9299)' },
    ]);
    expect(Object.keys(result).sort()).toEqual([
      'combinedItems',
      'hgncToSymbolMap',
    ]);
  });

  it('keeps the derived index out of sessionStorage', async () => {
    mockSummary();
    const apiCache = useApiCache();
    await fetchGeneSearchIndices({ apiCache });
    const persisted = JSON.parse(
      sessionStorage.getItem('nc-scorer-api-cache-v3') ?? '{}',
    );
    const keys = Object.keys(persisted);
    // Neither the multi-megabyte summary nor the index derived from it is
    // persisted: together they exceeded the sessionStorage quota, which made
    // every later cache write fail and left nothing stored at all.
    expect(keys.some((key) => key.startsWith('gene-scores-all'))).toBe(false);
    expect(keys.some((key) => key.startsWith('gene-search-indices'))).toBe(
      false,
    );
  });

  it('reuses the summary download already made for the score table', async () => {
    mockSummary();
    const apiCache = useApiCache();
    const result = await fetchGeneSearchIndices({ apiCache });
    expect(await fetchGeneSearchIndices({ apiCache })).toEqual(result);
    await fetchAllGeneScores({ apiCache });
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get).toHaveBeenCalledWith(
      geneApiConfig.geneInfoSummaryUrl,
      expect.objectContaining({ timeout: 15000 }),
    );
  });

  it('skips rows without a usable symbol or HGNC ID', async () => {
    mockSummary([
      { symbol: 'PKD1', hgncIdInt: 9008 },
      { symbol: '   ', hgncIdInt: 1 },
      { hgncIdInt: 2 },
      { symbol: 'NOID', hgncIdInt: null },
      null,
    ]);
    const result = await fetchGeneSearchIndices();
    expect(result.combinedItems.map((item) => item.symbol)).toEqual([
      'NOID',
      'PKD1',
    ]);
    expect(result.combinedItems).toContainEqual({
      symbol: 'NOID',
      hgncId: null,
      display: 'NOID',
    });
    expect(result.hgncToSymbolMap).toEqual({ 9008: 'PKD1' });
  });

  it('bypasses saved indices on an explicit refresh', async () => {
    const apiCache = useApiCache();
    mockSummary();
    await fetchGeneSearchIndices({ apiCache });
    await fetchGeneSearchIndices({ apiCache, skipCache: true });
    expect(axios.get).toHaveBeenCalledTimes(2);
  });

  it('surfaces unavailable indices without caching a partial search list', async () => {
    const error = Object.assign(new Error('Not found'), {
      response: { status: 404 },
    });
    axios.get.mockRejectedValue(error);
    const apiCache = useApiCache();
    await expect(fetchGeneSearchIndices({ apiCache })).rejects.toBe(error);
    expect(apiCache.stats.value.itemCount).toBe(0);
  });
});

describe.each([
  [
    'gene details',
    (options) => fetchGeneDetails('PKD1', options),
    { symbol: 'PKD1', gene_score: 0.8 },
  ],
  [
    'gene score summary',
    (options) => fetchAllGeneScores(options),
    [{ symbol: 'PKD1', gene_score: 0.8 }],
  ],
])('%s response lifecycle', (_name, request, data) => {
  it('preserves source information on a cache hit and supports explicit refresh', async () => {
    const apiCache = useApiCache();
    axios.get.mockResolvedValue({ data });
    expect((await request({ apiCache })).source.fromCache).toBe(false);
    const cached = await request({ apiCache });
    expect(cached.data).toEqual(data);
    expect(cached.source.fromCache).toBe(true);
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(
      (await request({ apiCache, skipCache: true })).source.fromCache,
    ).toBe(false);
    expect(axios.get).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])(
    'recovers a transient failure with optional feedback enabled=%s',
    async (callbacks) => {
      vi.useFakeTimers();
      const error = Object.assign(new Error('Service unavailable'), {
        response: { status: 503 },
      });
      axios.get.mockRejectedValueOnce(error).mockResolvedValueOnce({ data });
      const onRetry = vi.fn();
      const onSuccess = vi.fn();
      const options = callbacks ? { onRetry, onSuccess } : {};
      await Promise.all([
        expect(request(options)).resolves.toMatchObject({
          data,
          source: { fromCache: false },
        }),
        vi.runAllTimersAsync(),
      ]);
      expect(axios.get).toHaveBeenCalledTimes(2);
      if (callbacks) {
        expect(onRetry).toHaveBeenCalledWith(error, 1);
        expect(onSuccess).toHaveBeenCalledWith(1);
      }
    },
  );

  it('does not retain an absent payload', async () => {
    axios.get.mockResolvedValue({ data: null });
    const apiCache = useApiCache();
    expect((await request({ apiCache })).data).toBeNull();
    expect(apiCache.stats.value.itemCount).toBe(0);
  });
});

describe('fetchGeneDetails', () => {
  it('does not retry a missing symbol and permits a later fresh request', async () => {
    const error = Object.assign(new Error('Not found'), {
      response: { status: 404 },
    });
    axios.get
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({ data: { symbol: 'PKD1' } });
    await expect(fetchGeneDetails('PKD1')).rejects.toBe(error);
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect((await fetchGeneDetails('PKD1')).data.symbol).toBe('PKD1');
    expect(axios.get).toHaveBeenCalledTimes(2);
  });
  it('normalizes the requested symbol even without an API cache', async () => {
    axios.get.mockResolvedValueOnce({ data: { symbol: 'PKD1' } });
    await fetchGeneDetails(' pkd1 ');
    expect(axios.get).toHaveBeenCalledWith(
      `${geneApiConfig.geneDetailsBaseUrl}PKD1.json`,
      expect.objectContaining({ timeout: 15000 }),
    );
  });

  it.each([
    ['C9orf72', 'C9orf72'],
    ['c9orf72', 'C9orf72'],
    ['C9ORF72', 'C9orf72'],
    [' cxorf51a ', 'CXorf51A'],
    ['C1orf43', 'C1orf43'],
    ['PKD1', 'PKD1'],
    [' pkd1 ', 'PKD1'],
    ['COL4A5', 'COL4A5'],
    ['ORF1AB', 'ORF1AB'],
    ['C9ORFEUS', 'C9ORFEUS'],
  ])(
    'requests the canonical case of %j as %s',
    async (input, canonicalSymbol) => {
      axios.get.mockResolvedValueOnce({ data: { symbol: canonicalSymbol } });
      await fetchGeneDetails(input);
      expect(axios.get).toHaveBeenCalledWith(
        `${geneApiConfig.geneDetailsBaseUrl}${canonicalSymbol}.json`,
        expect.objectContaining({ timeout: 15000 }),
      );
    },
  );

  it('keeps one cache entry for every spelling of a mixed-case symbol', async () => {
    const apiCache = useApiCache();
    axios.get.mockResolvedValue({ data: { symbol: 'C9orf72' } });
    expect(
      (await fetchGeneDetails('c9orf72', { apiCache })).source.fromCache,
    ).toBe(false);
    expect(
      (await fetchGeneDetails('C9ORF72', { apiCache })).source.fromCache,
    ).toBe(true);
    expect(
      (await fetchGeneDetails('C9orf72', { apiCache })).source.fromCache,
    ).toBe(true);
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(apiCache.stats.value.itemCount).toBe(1);
  });

  it('encodes the symbol as one URL segment', async () => {
    axios.get.mockResolvedValueOnce({ data: {} });
    await fetchGeneDetails('../other?x=y#fragment');
    expect(axios.get).toHaveBeenCalledWith(
      `${geneApiConfig.geneDetailsBaseUrl}..%2FOTHER%3FX%3DY%23FRAGMENT.json`,
      expect.objectContaining({ timeout: 15000 }),
    );
  });

  it('shares overlapping identical gene requests but starts a fresh request after completion', async () => {
    let resolve;
    axios.get.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    axios.get.mockResolvedValue({ data: { symbol: 'PKD1' } });
    const first = fetchGeneDetails('PKD1');
    const second = fetchGeneDetails('pkd1');
    expect(axios.get).toHaveBeenCalledTimes(1);
    resolve({ data: { symbol: 'PKD1' } });
    expect((await first).data.symbol).toBe('PKD1');
    expect((await second).data.symbol).toBe('PKD1');
    await fetchGeneDetails('PKD1');
    expect(axios.get).toHaveBeenCalledTimes(2);
  });
});
