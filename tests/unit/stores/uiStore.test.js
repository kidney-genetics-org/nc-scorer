import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useUiStore } from '@/stores/uiStore';

let store;

beforeEach(() => {
  setActivePinia(createPinia());
  store = useUiStore();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('retry notifications', () => {
  it('reports the limit the caller actually enforces', () => {
    store.notifyRetry('1-100-A-G', 1, 'Service unavailable', 1);
    expect(store.notification.message).toBe(
      'Retry 1/1 for variant 1-100-A-G: Service unavailable',
    );
  });

  it.each([undefined, null, 0, Number.NaN])(
    'omits an unknown limit %j instead of inventing one',
    (limit) => {
      store.notifyRetry('1-100-A-G', 2, 'Service unavailable', limit);
      expect(store.notification.message).toBe(
        'Retry 2 for variant 1-100-A-G: Service unavailable',
      );
    },
  );
});
