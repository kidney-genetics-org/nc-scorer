import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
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

  it('replaces the visible retry message instead of queueing another', () => {
    store.notifyRetry('1-100-A-G', 1, 'busy', 2);
    store.notifyRetry('2-200-C-T', 1, 'busy', 2);
    expect(store.notification.message).toContain('2-200-C-T');
    expect(store.notification.queue).toHaveLength(0);
  });

  it('keeps one queued retry message behind other notifications', async () => {
    store.notifyError('failed');
    store.notifyRetry('1-100-A-G', 1, 'busy', 2);
    store.notifyRetry('2-200-C-T', 1, 'busy', 2);
    store.notifySuccess('recovered');
    expect(store.notification.message).toBe('failed');
    expect(store.notification.queue.map((item) => item.message)).toEqual([
      'Retry 1/2 for variant 2-200-C-T: busy',
      'recovered',
    ]);

    // A later retry must not overwrite an ordinary message shown after one.
    for (const shown of ['2-200-C-T', 'recovered']) {
      store.closeNotification();
      vi.advanceTimersByTime(300);
      expect(store.notification.message).toContain(shown);
    }
    store.notifyRetry('3-300-G-A', 1, 'busy', 2);
    expect(store.notification.message).toBe('recovered');
    expect(store.notification.queue).toHaveLength(1);
  });
});

describe('notification queue', () => {
  it('shows the queued message when the snackbar times out', async () => {
    store.notify('first');
    store.notify('second');
    expect(store.notification.message).toBe('first');

    // Vuetify writes the model directly when its timeout elapses; the store
    // never sees closeNotification().
    store.notification.visible = false;
    await nextTick();
    vi.advanceTimersByTime(300);
    await nextTick();

    expect(store.notification.message).toBe('second');
    expect(store.notification.visible).toBe(true);
  });

  it('does not overwrite a notification raised during the drain delay', async () => {
    store.notify('first');
    store.notify('queued');
    store.notification.visible = false;
    await nextTick();

    // An error raised 50 ms into the 300 ms drain delay is already on screen.
    vi.advanceTimersByTime(50);
    store.notifyError('urgent');
    await nextTick();
    expect(store.notification.message).toBe('urgent');

    vi.advanceTimersByTime(250);
    await nextTick();
    // Shifting the queue here would cut 'urgent' to a quarter of a second.
    expect(store.notification.message).toBe('urgent');
    expect(store.notification.queue).toHaveLength(1);

    // It is not lost either: it drains when 'urgent' is dismissed.
    store.closeNotification();
    await nextTick();
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(store.notification.message).toBe('queued');
  });

  it('drains the queue on an explicit close as well', async () => {
    store.notifyError('failed');
    store.notifySuccess('recovered');
    store.closeNotification();
    await nextTick();
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(store.notification.message).toBe('recovered');
    expect(store.notification.color).toBe('success');
  });

  it('does not resurface a stale message behind an unrelated close', async () => {
    store.notify('first');
    store.notify('second');
    store.notification.visible = false;
    await nextTick();
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(store.notification.message).toBe('second');

    store.closeNotification();
    await nextTick();
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(store.notification.visible).toBe(false);
    expect(store.notification.queue).toHaveLength(0);
  });
});
