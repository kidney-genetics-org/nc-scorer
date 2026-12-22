import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { createPinia, setActivePinia } from 'pinia';
import {
  fetchAllGeneScores,
  fetchGeneDetails,
  fetchGeneSearchIndices,
} from '@/api/geneApi.js';
import { useApiCache } from '@/composables/useApiCache.js';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));

beforeEach(() => {
  axios.get.mockReset();
  axios.get.mockResolvedValue({ data: [] });
  setActivePinia(createPinia());
});

describe('gene request budgets', () => {
  it('bounds every gene request so a stalled connection cannot hang forever', async () => {
    const apiCache = useApiCache();
    await fetchGeneSearchIndices({ apiCache });
    await fetchAllGeneScores({ apiCache });
    await fetchGeneDetails('PKD1', { apiCache });

    // Identical in-flight requests are shared by URL, so a request without a
    // deadline also blocks every later caller, including a batch "Cancel".
    // Two requests cover all three calls: the search indices are derived from
    // the gene summary, so fetchAllGeneScores is served from that same cache
    // entry and only the summary and the gene detail page reach the network.
    expect(axios.get).toHaveBeenCalledTimes(2);
    for (const [, config] of axios.get.mock.calls) {
      expect(config).toMatchObject({ timeout: 15000 });
    }
  });
});
