import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { logService, LogLevel } from '@/services/logService';

const messages = () =>
  logService.entries.value.map((entry) => entry.displayMessage);

beforeEach(() => {
  setActivePinia(createPinia());
  logService.setLevel(LogLevel.DEBUG);
  logService.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('logging from a computed property', () => {
  it('records the entry without subscribing the caller to log state', async () => {
    const evaluate = vi.fn();
    const annotationSummary = computed(() => {
      evaluate();
      logService.debug('getAnnotationSummary input:', { gene: 'PKD1' });
      return 'summary';
    });

    expect(annotationSummary.value).toBe('summary');
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(messages()).toContain('getAnnotationSummary input:');

    // Clearing the log must not re-run the computed and re-log the payload.
    logService.clear();
    await nextTick();
    expect(annotationSummary.value).toBe('summary');
    expect(evaluate).toHaveBeenCalledTimes(1);
    // Only the clear notice survives: the payload was not logged again.
    expect(messages()).toEqual([
      expect.stringMatching(/^Cleared \d+ log entries$/),
    ]);
  });

  it('is not re-triggered by other log writes or a level change', async () => {
    const evaluate = vi.fn();
    const annotationSummary = computed(() => {
      evaluate();
      logService.debug('Processing annotation:', { gene: 'PKD1' });
      return 'summary';
    });

    expect(annotationSummary.value).toBe('summary');
    logService.info('Unrelated entry');
    logService.setLevel(LogLevel.INFO);
    await nextTick();
    expect(annotationSummary.value).toBe('summary');
    expect(evaluate).toHaveBeenCalledTimes(1);
  });

  it('exposes a version counter so the viewer can still react to writes', async () => {
    const before = logService.version.value;
    logService.info('New entry');
    await nextTick();
    expect(logService.version.value).toBeGreaterThan(before);
  });
});

describe('log buffer', () => {
  it('keeps at most fifty entries', () => {
    for (let index = 0; index < 60; index++) logService.info(`entry-${index}`);
    expect(logService.entries.value).toHaveLength(50);
    expect(messages()[0]).toBe('entry-10');
  });
});
