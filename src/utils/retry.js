// src/utils/retry.js

/**
 * Retry a promise-returning function with exponential backoff
 *
 * This utility provides a robust way to retry failed API calls with exponential backoff.
 * It categorizes errors and only retries on transient issues that could resolve with time.
 * @param {Function} fn - Function that returns a promise
 * @param {Object} options - Retry options
 * @param {number} options.maxRetries - Maximum number of retry attempts (default: 4)
 * @param {number} options.initialDelay - Initial delay in ms (default: 1000)
 * @param {number} options.maxDelay - Maximum delay in ms (default: 16000)
 * @param {Function} options.shouldRetry - Override default retry logic (receives error object, returns boolean)
 * @param {Object} options.errorConfig - Configuration of error statuses by type (overrides defaults)
 * @param {Function} options.onRetry - Optional callback for retry attempts (receives error, attempt)
 * @param {Function} options.onSuccess - Optional callback when the function succeeds after retries
 * @param {Object} options.retryState - Optional external state object to track retries across components
 * @param {AbortSignal} options.signal - Optional signal; aborting stops the retry loop immediately
 * @param {number} options.maxRetryAfterDelay - Upper bound honoured for a server Retry-After header (default: 60000)
 * @returns {Promise} - The result of the function call
 */
export async function retryWithBackoff(fn, options = {}) {
  // Default error configuration - can be overridden by options.errorConfig
  const defaultErrorConfig = {
    // Network error patterns
    networkErrorPatterns: [
      'network',
      'timeout',
      'Failed to fetch',
      'Network Error',
    ],
    // Network error codes
    networkErrorCodes: ['ECONNABORTED', 'ECONNREFUSED', 'ECONNRESET'],
    // Always retry these status codes
    retryableStatusCodes: [429, 500, 501, 502, 503, 504],
    // Never retry these status codes
    nonRetryableStatusCodes: [400, 401, 403, 404, 405, 422],
  };

  const {
    maxRetries = 4, // Cap at maximum 4 retries
    initialDelay = 1000, // Start with 1 second
    maxDelay = 16000, // Max delay of 16 seconds (2^4 * 1000)
    maxRetryAfterDelay = 60000, // Ceiling for a server-provided cooldown
    errorConfig = {},
    shouldRetry = null, // If null, use the default logic
    onRetry = null,
    onSuccess = null,
    signal = null, // Optional AbortSignal; aborting ends the retry loop
    retryState = { attempts: 0, lastError: null },
  } = options;

  // Feedback may be reused between requests; each operation gets its own budget.
  let attempts = 0;
  retryState.attempts = 0;
  retryState.lastError = null;

  while (true) {
    try {
      const result = await fn();

      // Call onSuccess if we had previous attempts and finally succeeded
      if (attempts > 0 && onSuccess) {
        onSuccess(attempts);
      }

      return result;
    } catch (error) {
      attempts++;
      retryState.attempts = attempts;
      retryState.lastError = error;

      // If we've reached max retries, throw
      if (attempts > maxRetries) {
        throw error;
      }

      // Determine if we should retry based on the error
      let shouldRetryError;

      // Use override function if provided
      if (typeof shouldRetry === 'function') {
        shouldRetryError = shouldRetry(error);
      }
      if (shouldRetryError === undefined) {
        // Use default retry logic
        shouldRetryError = determineRetryBehavior(error, {
          ...defaultErrorConfig,
          ...errorConfig,
        });
      }

      // If error isn't retryable, or the caller cancelled, throw
      if (!shouldRetryError || signal?.aborted) {
        throw error;
      }

      // Calculate delay with exponential backoff, but cap at maxDelay. A
      // server cooldown is a minimum wait, so Retry-After overrides the
      // exponential schedule rather than being capped by it.
      const backoff = Math.min(
        initialDelay * Math.pow(2, attempts - 1),
        maxDelay,
      );
      const cooldown = Math.min(
        parseRetryAfter(error?.response?.headers),
        maxRetryAfterDelay,
      );
      const delay = Math.max(backoff, cooldown);

      // Call the onRetry callback
      if (typeof onRetry === 'function') onRetry(error, attempts, maxRetries);

      // Wait for the calculated delay, ending early if the caller cancels
      await sleep(delay, signal);
      if (signal?.aborted) {
        throw error;
      }
    }
  }
}

/**
 * Wait for a delay, resolving early when an optional signal aborts.
 *
 * @param {number} ms - Delay in milliseconds
 * @param {AbortSignal|null} signal - Optional cancellation signal
 * @returns {Promise<void>} Resolves after the delay or on abort
 */
function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (!signal) {
      setTimeout(resolve, ms);
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/**
 * Read a server cooldown from response headers.
 *
 * Supports delay-seconds (including the fractional seconds Ensembl returns)
 * and the HTTP-date form, from either a plain object or AxiosHeaders.
 *
 * @param {Object} headers - Response headers from a failed request
 * @returns {number} Cooldown in milliseconds, 0 when absent or malformed
 */
function parseRetryAfter(headers) {
  if (!headers) return 0;
  const value =
    typeof headers.get === 'function'
      ? headers.get('retry-after')
      : (headers['retry-after'] ?? headers['Retry-After']);
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value * 1000 : 0;
  }
  if (typeof value !== 'string') return 0;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed) * 1000;
  const until = Date.parse(trimmed);
  return Number.isNaN(until) ? 0 : Math.max(0, until - Date.now());
}

/**
 * Determines if an error should be retried based on its type and the error configuration
 *
 * @param {Error} error - The error to examine
 * @param {Object} config - The error configuration object
 * @returns {boolean} - Whether to retry the error
 */
function determineRetryBehavior(error, config) {
  // Extract configurations
  const {
    networkErrorPatterns,
    networkErrorCodes,
    retryableStatusCodes,
    nonRetryableStatusCodes,
  } = config;

  // Handle network errors (no response object)
  if (!error.response) {
    // Check for network error patterns in message
    const hasNetworkErrorPattern = networkErrorPatterns.some(
      (pattern) => error.message && error.message.includes(pattern),
    );

    // Check for specific error codes
    const hasNetworkErrorCode = networkErrorCodes.some(
      (code) => error.code === code,
    );

    // A TypeError may also come from local annotation/scoring code. Retry only
    // when the error actually identifies a transport failure.
    const isNetworkError = hasNetworkErrorPattern || hasNetworkErrorCode;
    if (isNetworkError) {
      return true;
    }

    return false;
  }

  // Handle HTTP status code based errors
  const status = error.response.status;

  // Check if status is in the retryable list
  if (retryableStatusCodes.includes(status)) {
    return true;
  }

  // Check if status is in the non-retryable list
  if (nonRetryableStatusCodes.includes(status)) {
    return false;
  }

  // For status codes not explicitly configured, use ranges
  if (status >= 500 && status < 600) {
    return true;
  }

  if (status >= 400 && status < 500) {
    return false;
  }

  // Default to not retrying for any other cases
  return false;
}

/**
 * Create a reusable retry state object that can be shared between components
 * to track retry information for visual feedback.
 *
 * @returns {Object} A retry state object with reactive properties
 */

export function createRetryState() {
  return {
    attempts: 0,
    lastError: null,
    inProgress: false,
    component: '',
    reset() {
      this.attempts = 0;
      this.lastError = null;
      this.inProgress = false;
      this.component = '';
    },
  };
}
