import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { createPinia, setActivePinia } from 'pinia';
import {
  fetchAllGeneScores,
  fetchGeneDetails,
  fetchGeneSearchIndices,
} from '@/api/geneApi.js';
import geneApiConfig from '@/config/geneApiConfig.json';
import { useApiCache } from '@/composables/useApiCache.js';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));

beforeEach(() => {
  axios.get.mockReset();
  setActivePinia(createPinia());
});

/** A promise plus its settle functions, for a request that stays in flight. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Settle against a short real-time deadline so a promise that never rejects
 * fails the test immediately instead of waiting for the suite timeout.
 */
function outcomeWithin(promise, ms = 50) {
  return Promise.race([
    promise.then(
      (value) => ({ state: 'resolved', value }),
      (error) => ({ state: 'rejected', error }),
    ),
    new Promise((resolve) =>
      setTimeout(() => resolve({ state: 'pending' }), ms),
    ),
  ]);
}

/** The AbortSignal handed to axios for the shared HTTP request. */
const transportSignal = (call = 0) => axios.get.mock.calls[call][1].signal;

describe('gene detail request cancellation', () => {
  it("rejects a caller's own promise as soon as its signal aborts", async () => {
    const inFlight = deferred();
    axios.get.mockReturnValue(inFlight.promise);
    const controller = new AbortController();

    const pending = fetchGeneDetails('PROMPT1', { signal: controller.signal });
    await Promise.resolve();
    controller.abort();

    const outcome = await outcomeWithin(pending);
    expect(outcome.state).toBe('rejected');
    expect(outcome.error.name).toBe('AbortError');
  });

  it('rejects without issuing a request when the signal is already aborted', async () => {
    axios.get.mockResolvedValue({ data: { symbol: 'PKD1' } });
    const controller = new AbortController();
    controller.abort();

    const outcome = await outcomeWithin(
      fetchGeneDetails('PREABORT1', { signal: controller.signal }),
    );
    expect(outcome.state).toBe('rejected');
    expect(outcome.error.name).toBe('AbortError');
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('keeps a shared request alive when only one of two waiters aborts', async () => {
    const inFlight = deferred();
    axios.get.mockReturnValue(inFlight.promise);
    const first = new AbortController();
    const second = new AbortController();

    const abandoned = fetchGeneDetails('SHARED1', { signal: first.signal });
    const kept = fetchGeneDetails('shared1', { signal: second.signal });
    expect(axios.get).toHaveBeenCalledTimes(1);

    first.abort();
    expect((await outcomeWithin(abandoned)).state).toBe('rejected');
    expect(transportSignal().aborted).toBe(false);

    inFlight.resolve({ data: { symbol: 'PKD1' } });
    const outcome = await outcomeWithin(kept);
    expect(outcome.state).toBe('resolved');
    expect(outcome.value.data.symbol).toBe('PKD1');
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  it('keeps a shared request alive for a waiter that passed no signal', async () => {
    const inFlight = deferred();
    axios.get.mockReturnValue(inFlight.promise);
    const controller = new AbortController();

    const unsignalled = fetchGeneDetails('SHARED2');
    const signalled = fetchGeneDetails('SHARED2', {
      signal: controller.signal,
    });
    expect(axios.get).toHaveBeenCalledTimes(1);

    controller.abort();
    expect((await outcomeWithin(signalled)).state).toBe('rejected');
    expect(transportSignal().aborted).toBe(false);

    inFlight.resolve({ data: { symbol: 'PKD1' } });
    expect((await unsignalled).data.symbol).toBe('PKD1');
  });

  it('aborts the underlying request once the last waiter aborts', async () => {
    const inFlight = deferred();
    axios.get.mockReturnValue(inFlight.promise);
    const first = new AbortController();
    const second = new AbortController();

    const one = fetchGeneDetails('SHARED3', { signal: first.signal });
    const two = fetchGeneDetails('SHARED3', { signal: second.signal });

    first.abort();
    expect(transportSignal().aborted).toBe(false);
    second.abort();
    expect(transportSignal().aborted).toBe(true);

    expect((await outcomeWithin(one)).state).toBe('rejected');
    expect((await outcomeWithin(two)).state).toBe('rejected');
  });

  it('starts a fresh request for the same gene after an abort', async () => {
    const inFlight = deferred();
    axios.get.mockReturnValueOnce(inFlight.promise);
    axios.get.mockResolvedValue({ data: { symbol: 'PKD1' } });
    const controller = new AbortController();

    const abandoned = fetchGeneDetails('AGAIN1', { signal: controller.signal });
    controller.abort();
    expect((await outcomeWithin(abandoned)).state).toBe('rejected');

    const retried = await fetchGeneDetails('AGAIN1');
    expect(retried.data.symbol).toBe('PKD1');
    expect(axios.get).toHaveBeenCalledTimes(2);
  });

  it('writes nothing to the cache on abort and leaves it usable afterwards', async () => {
    const apiCache = useApiCache();
    const inFlight = deferred();
    axios.get.mockReturnValueOnce(inFlight.promise);
    axios.get.mockResolvedValue({ data: { symbol: 'PKD1', ngs: 0.93 } });
    const controller = new AbortController();

    const abandoned = fetchGeneDetails('CACHED1', {
      apiCache,
      signal: controller.signal,
    });
    controller.abort();
    expect((await outcomeWithin(abandoned)).state).toBe('rejected');
    expect(
      apiCache.getCachedItem(apiCache.generateCacheKey('gene', 'CACHED1')),
    ).toBeNull();

    expect((await fetchGeneDetails('CACHED1', { apiCache })).data.ngs).toBe(
      0.93,
    );
    expect(
      (await fetchGeneDetails('CACHED1', { apiCache })).source.fromCache,
    ).toBe(true);
  });

  it('does not retry a gene request that was cancelled', async () => {
    const inFlight = deferred();
    axios.get.mockReturnValue(inFlight.promise);
    const controller = new AbortController();

    const pending = fetchGeneDetails('NORETRY1', { signal: controller.signal });
    controller.abort();
    expect((await outcomeWithin(pending)).state).toBe('rejected');
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  it('still reports a real transport failure to a waiter holding a signal', async () => {
    const notFound = Object.assign(
      new Error('Request failed with status 404'),
      {
        response: { status: 404 },
      },
    );
    axios.get.mockRejectedValue(notFound);
    const controller = new AbortController();

    const outcome = await outcomeWithin(
      fetchGeneDetails('MISSING1', { signal: controller.signal }),
    );
    expect(outcome.state).toBe('rejected');
    expect(outcome.error).toBe(notFound);
    expect(controller.signal.aborted).toBe(false);
  });

  it('leaves requests without a signal exactly as they were', async () => {
    axios.get.mockResolvedValue({ data: { symbol: 'PKD1' } });
    await fetchGeneDetails('PLAIN1');
    expect(axios.get).toHaveBeenCalledWith(
      `${geneApiConfig.geneDetailsBaseUrl}PLAIN1.json`,
      expect.objectContaining({ timeout: 15000 }),
    );
  });
});

describe('gene summary request cancellation', () => {
  it('passes the signal to the gene summary download', async () => {
    axios.get.mockResolvedValue({ data: [] });
    const controller = new AbortController();
    await fetchAllGeneScores({ signal: controller.signal });
    expect(axios.get).toHaveBeenCalledWith(
      geneApiConfig.geneInfoSummaryUrl,
      expect.objectContaining({ timeout: 15000, signal: controller.signal }),
    );
  });

  it('omits the signal from the summary request when no caller supplies one', async () => {
    axios.get.mockResolvedValue({ data: [] });
    await fetchAllGeneScores();
    expect(axios.get.mock.calls[0][1]).not.toHaveProperty('signal');
  });

  it('forwards the signal through the shared search-index download', async () => {
    axios.get.mockResolvedValue({ data: [] });
    const controller = new AbortController();
    await fetchGeneSearchIndices({ signal: controller.signal });
    expect(axios.get).toHaveBeenCalledWith(
      geneApiConfig.geneInfoSummaryUrl,
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it('rejects a cancelled summary download without caching a result', async () => {
    const apiCache = useApiCache();
    const controller = new AbortController();
    axios.get.mockImplementation(
      (_url, config) =>
        new Promise((_resolve, reject) => {
          config.signal.addEventListener('abort', () => {
            const error = new Error('canceled');
            error.code = 'ERR_CANCELED';
            reject(error);
          });
        }),
    );

    const pending = fetchAllGeneScores({ apiCache, signal: controller.signal });
    controller.abort();
    const outcome = await outcomeWithin(pending);
    expect(outcome.state).toBe('rejected');
    expect(outcome.error.code).toBe('ERR_CANCELED');
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(
      apiCache.getCachedItem(
        apiCache.generateCacheKey('gene-scores-all', 'summary'),
      ),
    ).toBeNull();
  });
});
