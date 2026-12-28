// src/stores/uiStore.js
import { defineStore } from 'pinia';
import { ref, reactive, computed, watch } from 'vue';

/**
 * UI store to manage application-wide UI state
 * Handles:
 * - Log viewer visibility
 * - Dark mode state (placeholder for integration with theme system)
 * - Global notifications/snackbars
 * - Retry states for API operations
 */
export const useUiStore = defineStore('ui', () => {
  // Log viewer state
  const showLogViewer = ref(false);
  const isDarkMode = ref(false);

  // Notification state
  const notification = reactive({
    visible: false,
    message: '',
    color: 'info',
    timeout: 5000,
    closeButton: true,
    isRetry: false,
    queue: [],
  });

  // Retry states for different operations
  const retryStates = reactive({
    gene: {
      attempts: 0,
      lastError: null,
      inProgress: false,
      component: '',
      reset() {
        Object.assign(this, {
          attempts: 0,
          lastError: null,
          inProgress: false,
          component: '',
        });
      },
    },
    variant: {
      attempts: 0,
      lastError: null,
      inProgress: false,
      component: '',
      reset() {
        Object.assign(this, {
          attempts: 0,
          lastError: null,
          inProgress: false,
          component: '',
        });
      },
    },
    inheritance: {
      attempts: 0,
      lastError: null,
      inProgress: false,
      component: '',
      reset() {
        Object.assign(this, {
          attempts: 0,
          lastError: null,
          inProgress: false,
          component: '',
        });
      },
    },
  });

  // Computed
  const anyRetryInProgress = computed(() => {
    return Object.values(retryStates).some((state) => state.inProgress);
  });

  // Log viewer actions
  function toggleLogViewer() {
    showLogViewer.value = !showLogViewer.value;
  }

  function openLogViewer() {
    showLogViewer.value = true;
  }

  function closeLogViewer() {
    showLogViewer.value = false;
  }

  // Notification actions
  function notify(message, options = {}) {
    const newNotification = {
      message,
      color: options.color || 'info',
      timeout: options.timeout || 5000,
      closeButton: Object.prototype.hasOwnProperty.call(options, 'closeButton')
        ? options.closeButton
        : true,
      isRetry: options.isRetry === true,
    };

    // If another notification is visible, queue this one
    if (notification.visible) {
      notification.queue.push(newNotification);
      return;
    }

    // Show the notification
    Object.assign(notification, newNotification, { visible: true });
  }

  function closeNotification() {
    notification.visible = false;
  }

  // Vuetify writes `visible` directly when the snackbar times out, so
  // closeNotification() is not the only way a notification is dismissed. Drain
  // the queue on every transition to hidden, otherwise a queued message is
  // stuck until some unrelated close surfaces it later.
  let queueTimer = null;
  watch(
    () => notification.visible,
    (visible) => {
      if (visible) return;
      clearTimeout(queueTimer);
      queueTimer = setTimeout(() => {
        queueTimer = null;
        if (notification.queue.length === 0) return;
        // A notification raised during the 300 ms gap is already on screen;
        // overwriting it would cut it to a quarter of a second and lose it.
        if (notification.visible) return;
        const next = notification.queue.shift();
        Object.assign(notification, next, { visible: true });
      }, 300);
    },
    // Sync flush: a notification shown and dismissed within one tick nets out
    // to no change for a batched watcher, which would drop the queued message.
    { flush: 'sync' },
  );

  function notifyError(message, options = {}) {
    notify(message, { color: 'error', timeout: 8000, ...options });
  }

  function notifyWarning(message, options = {}) {
    notify(message, { color: 'warning', timeout: 6000, ...options });
  }

  function notifySuccess(message, options = {}) {
    notify(message, { color: 'success', timeout: 4000, ...options });
  }

  function notifyRetry(variantId, attempt, error, maxRetries = null) {
    // Only claim a limit the caller actually enforces.
    const progress =
      Number.isFinite(maxRetries) && maxRetries > 0
        ? `${attempt}/${maxRetries}`
        : `${attempt}`;
    const message = `Retry ${progress} for variant ${variantId}: ${error}`;
    // A batch can retry hundreds of requests, so only the latest is kept.
    const pending =
      notification.visible && notification.isRetry
        ? notification
        : notification.queue.find((item) => item.isRetry);
    if (pending) {
      pending.message = message;
      return;
    }
    notify(message, {
      color: 'warning',
      timeout: 3000,
      isRetry: true,
    });
  }

  // Retry state actions
  function getRetryState(type) {
    return retryStates[type];
  }

  function updateRetryState(type, updates) {
    if (retryStates[type]) {
      Object.assign(retryStates[type], updates);
    }
  }

  function resetRetryState(type) {
    if (retryStates[type]) {
      retryStates[type].reset();
    }
  }

  function resetAllRetryStates() {
    Object.values(retryStates).forEach((state) => state.reset());
  }

  return {
    // Log viewer state
    showLogViewer,
    isDarkMode,

    // Notification state
    notification,

    // Retry state
    retryStates,
    anyRetryInProgress,

    // Log viewer actions
    toggleLogViewer,
    openLogViewer,
    closeLogViewer,

    // Notification actions
    notify,
    closeNotification,
    notifyError,
    notifyWarning,
    notifySuccess,
    notifyRetry,

    // Retry state actions
    getRetryState,
    updateRetryState,
    resetRetryState,
    resetAllRetryStates,
  };
});
