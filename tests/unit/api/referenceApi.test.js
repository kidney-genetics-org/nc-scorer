import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import axios from 'axios';
import {
  checkReferenceAllele,
  checkReferenceAlleles,
} from '@/api/referenceApi.js';
import { useApiCache } from '@/composables/useApiCache.js';
import { logService } from '@/services/logService';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const badRequest = () =>
  Object.assign(new Error('Bad request'), { response: { status: 400 } });

beforeEach(() => {
  setActivePinia(createPinia());
  axios.get.mockReset();
  axios.post.mockReset();
  vi.spyOn(logService, 'warn');
});
afterEach(() => vi.restoreAllMocks());

describe('checkReferenceAllele', () => {
  it('reports hg19 coordinates submitted as GRCh38', async () => {
    axios.get.mockResolvedValueOnce({ data: { seq: 'A' } });
    expect(await checkReferenceAllele('16-2140953-G-A', 'GRCh38')).toEqual({
      given: 'G',
      expected: 'A',
    });
    expect(axios.get.mock.calls[0][0]).toBe(
      '/ensembl/sequence/region/human/16:2140953..2140953:1',
    );
  });

  it('accepts a matching multi-base reference on the chosen assembly', async () => {
    axios.get.mockResolvedValueOnce({ data: { seq: 'GGA' } });
    expect(await checkReferenceAllele('chrM:100:gga:G', ' grch37 ')).toBeNull();
    expect(axios.get.mock.calls[0][0]).toBe(
      '/ensembl_grch37/sequence/region/human/MT:100..102:1',
    );
  });

  it.each([
    ['NM_001009944.3:c.11935C>T', 'GRCh38'],
    ['rs121913240', 'GRCh38'],
    ['', 'GRCh38'],
    [null, 'GRCh38'],
    ['16-2140953-G-A', 'GRCh36'],
  ])('sends no request for %j on %s', async (variant, assembly) => {
    expect(await checkReferenceAllele(variant, assembly)).toBeNull();
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('logs a failed lookup and returns null', async () => {
    axios.get.mockRejectedValueOnce(badRequest());
    expect(await checkReferenceAllele('16-2140953-G-A', 'GRCh38')).toBeNull();
    expect(logService.warn).toHaveBeenCalledTimes(1);
  });

  it('forwards the signal and stays silent when aborted', async () => {
    const controller = new AbortController();
    axios.get.mockImplementationOnce(async (_url, { signal }) => {
      controller.abort();
      expect(signal.aborted).toBe(true);
      throw new Error('timeout');
    });
    expect(
      await checkReferenceAllele('16-2140953-G-A', 'GRCh38', {
        signal: controller.signal,
      }),
    ).toBeNull();
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(logService.warn).not.toHaveBeenCalled();
  });

  it('reuses a cached sequence for the same assembly only', async () => {
    const apiCache = useApiCache();
    axios.get
      .mockResolvedValueOnce({ data: { seq: 'A' } })
      .mockResolvedValueOnce({ data: { seq: 'G' } });
    const check = (assembly) =>
      checkReferenceAllele('16-2140953-G-A', assembly, { apiCache });
    const mismatch = { given: 'G', expected: 'A' };
    expect(await check('GRCh38')).toEqual(mismatch);
    expect(await check('GRCh38')).toEqual(mismatch);
    expect(await check('GRCh37')).toBeNull();
    expect(axios.get).toHaveBeenCalledTimes(2);
  });
});

describe('checkReferenceAlleles', () => {
  it('posts unique coordinate regions and maps only mismatches to their input', async () => {
    // Ensembl omits regions it cannot resolve and does not promise an order.
    axios.post.mockResolvedValueOnce({
      data: [
        { query: '1:100..101:1', seq: 'AC' },
        { query: '16:2140953..2140953:1', seq: 'A' },
      ],
    });
    const result = await checkReferenceAlleles(
      [
        '16-2140953-G-A',
        'chr16:2140953:G:T',
        '16-2140953-A-T',
        '1-100-AC-A',
        '21-900000000-A-G',
        'NM_TEST:c.1A>G',
      ],
      'GRCh38',
    );
    expect([...result]).toEqual([
      ['16-2140953-G-A', { given: 'G', expected: 'A' }],
      ['chr16:2140953:G:T', { given: 'G', expected: 'A' }],
    ]);
    expect(axios.post).toHaveBeenCalledWith(
      '/ensembl/sequence/region/human',
      {
        regions: [
          '16:2140953..2140953:1',
          '1:100..101:1',
          '21:900000000..900000000:1',
        ],
      },
      expect.any(Object),
    );
  });

  it('splits at fifty regions and keeps the results of the other chunks', async () => {
    axios.post
      .mockRejectedValueOnce(badRequest())
      .mockImplementationOnce(async (_url, { regions }) => ({
        data: regions.map((query) => ({ query, seq: 'C' })),
      }));
    const variants = Array.from({ length: 60 }, (_, i) => `1-${i + 1}-A-G`);
    const result = await checkReferenceAlleles(variants, 'GRCh38');
    expect(
      axios.post.mock.calls.map(([, body]) => body.regions.length),
    ).toEqual([50, 10]);
    expect(result.size).toBe(10);
    expect(logService.warn).toHaveBeenCalledTimes(1);
  });

  it('stops requesting further chunks after an abort', async () => {
    const controller = new AbortController();
    axios.post.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error('canceled');
    });
    const variants = Array.from({ length: 60 }, (_, i) => `1-${i + 1}-A-G`);
    const result = await checkReferenceAlleles(variants, 'GRCh38', {
      signal: controller.signal,
    });
    expect(result.size).toBe(0);
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(logService.warn).not.toHaveBeenCalled();
  });
});
