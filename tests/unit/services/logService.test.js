import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { logService, LogLevel } from '@/services/logService';
import { useSettingsStore } from '@/stores/settingsStore';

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

describe('log level persistence', () => {
  it('applies the saved level on first use, after Pinia is installed', () => {
    // Boot order: the store is restored before the log service first runs.
    setActivePinia(createPinia());
    useSettingsStore().setLogLevel('ERROR');
    logService.clear();
    logService.debug('Full annotation payload', { patient: 'variant' });
    logService.info('Routine progress');
    logService.error('Report this');
    expect(logService.currentLogLevel.value).toBe(LogLevel.ERROR);
    expect(messages()).toEqual(['Report this']);
  });

  it('reports a restored level through the viewer binding', () => {
    setActivePinia(createPinia());
    useSettingsStore().setLogLevel('ERROR');
    expect(logService.currentLogLevel.value).toBe(LogLevel.ERROR);
  });

  it('keeps the level in sync when it changes after the first read', () => {
    setActivePinia(createPinia());
    useSettingsStore().setLogLevel('WARN');
    logService.warn('Visible');
    expect(logService.currentLogLevel.value).toBe(LogLevel.WARN);
    logService.setLevel(LogLevel.ERROR);
    expect(useSettingsStore().logLevel).toBe('ERROR');
    expect(logService.currentLogLevel.value).toBe(LogLevel.ERROR);
  });

  it('keeps logging when no store is available', () => {
    setActivePinia(undefined);
    expect(() => logService.error('No store installed')).not.toThrow();
    expect(messages()).toContain('No store installed');
  });
});

describe('log buffer', () => {
  it('keeps at most fifty entries', () => {
    for (let index = 0; index < 60; index++) logService.info(`entry-${index}`);
    expect(logService.entries.value).toHaveLength(50);
    expect(messages()[0]).toBe('entry-10');
  });

  it('notifies an open viewer of every write', () => {
    const count = computed(() => logService.entries.value);
    const before = count.value;
    logService.info('Later entry');
    expect(count.value).not.toBe(before);
    expect(count.value.at(-1).displayMessage).toBe('Later entry');
  });

  it('keeps the name, message and stack of logged errors', () => {
    const error = Object.assign(new TypeError('boom'), { code: 'E_TEST' });
    const expected = {
      name: 'TypeError',
      message: 'boom',
      stack: error.stack,
      code: 'E_TEST',
    };
    const circular = Object.assign(new TypeError('boom'), { code: 'E_TEST' });
    circular.stack = error.stack;
    circular.self = circular;
    logService.error('direct', error);
    logService.error('nested', { error });
    logService.error('circular', circular);
    const [direct, nested, looped] = logService.entries.value.slice(-3);
    expect(direct.rawData).toEqual(expected);
    expect(nested.rawData).toEqual({ error: expected });
    expect(looped.rawData).toEqual({ ...expected, self: '[Circular]' });
  });
});
