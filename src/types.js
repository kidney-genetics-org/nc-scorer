// src/types.js

/**
 * Shared JSDoc type definitions.
 *
 * This module exports no runtime values; it exists so that shapes used by more
 * than one module are described once. Reference them with
 * `import('@/types.js').TypeName` in a JSDoc annotation.
 */

/**
 * Response headers from a failed request. Axios hands over a plain object in
 * some transports and an `AxiosHeaders` instance (which exposes `get()`) in
 * others, so both forms have to be read.
 * @typedef {Record<string, string | number | undefined> & {
 *   get?: (name: string) => string | number | null | undefined,
 * }} ResponseHeaders
 */

/**
 * An error raised by an HTTP request. Axios attaches `response` for a server
 * reply and `code` for a transport failure; neither is present on a plain
 * `Error` thrown by local code, so both are optional.
 * @typedef {Error & {
 *   response?: { status?: number, headers?: ResponseHeaders, data?: any },
 *   code?: string,
 * }} ApiError
 */

/**
 * Retry bookkeeping shared between an API call and the components that render
 * its progress. `reset()` is present on states built by `createRetryState()`
 * and on the store's states, but a caller may pass a bare counter object.
 * @typedef {Object} RetryState
 * @property {number} attempts - Attempts made for the current operation.
 * @property {ApiError|Error|null} lastError - Error from the most recent attempt.
 * @property {boolean} [inProgress] - True while a retry is pending.
 * @property {string} [component] - Name of the component awaiting the result.
 * @property {() => void} [reset] - Clear the state before a new operation.
 */

/**
 * Options for {@link import('@/utils/retry.js').retryWithBackoff}. Every field
 * has a default, so an empty object is a valid argument.
 * @typedef {Object} RetryOptions
 * @property {number} [maxRetries=4] - Maximum number of retry attempts.
 * @property {number} [initialDelay=1000] - Initial delay in ms.
 * @property {number} [maxDelay=16000] - Maximum backoff delay in ms.
 * @property {number} [maxRetryAfterDelay=60000] - Upper bound honoured for a
 *   server `Retry-After` header.
 * @property {Partial<RetryErrorConfig>} [errorConfig] - Overrides for the error
 *   classification defaults.
 * @property {((error: ApiError) => boolean|undefined)|null} [shouldRetry] -
 *   Override the default retry decision. Returning `undefined` falls back to it.
 * @property {((error: ApiError, attempt: number, maxRetries?: number) => void)|null} [onRetry] -
 *   Called before each retry.
 * @property {((attempts: number) => void)|null} [onSuccess] - Called when the
 *   call succeeds after at least one retry.
 * @property {RetryState} [retryState] - External state object to track retries.
 * @property {AbortSignal|null} [signal] - Aborting ends the retry loop.
 */

/**
 * Error classification used to decide whether a failure is transient.
 * @typedef {Object} RetryErrorConfig
 * @property {string[]} networkErrorPatterns - Substrings that mark a transport failure.
 * @property {string[]} networkErrorCodes - Node/axios codes that mark a transport failure.
 * @property {number[]} retryableStatusCodes - Status codes that are always retried.
 * @property {number[]} nonRetryableStatusCodes - Status codes that are never retried.
 */

/**
 * A cached-or-fresh API payload. `useApiCache().setCachedItem()` and
 * `getCachedItem()` both return this envelope so callers can tell a cache hit
 * from a network response.
 * @typedef {Object} ApiResult
 * @property {any} data - The payload itself.
 * @property {{ fromCache: boolean, timestamp?: number, accelerated?: boolean }} [source] -
 *   Where the payload came from.
 */

/**
 * One row of `gene_info_summary.json`, and of the per-gene detail files.
 * The published files carry further fields; only those the app reads are listed.
 * @typedef {Object} GeneDetails
 * @property {string} [symbol] - Official gene symbol.
 * @property {number|string} [hgncIdInt] - HGNC identifier without its prefix.
 * @property {number|string} [ngs] - Nephro Candidate Gene Score, in `[0, 1]`.
 * @property {number|string} [evidenceCount] - Number of evidence items.
 * @property {string} [geneSet] - Geneset membership (training, testing, none).
 * @property {Record<string, any>} [meta] - Build metadata of the published file.
 */

/**
 * Colour thresholds for a displayed field. Numeric fields compare the value
 * against numeric bounds; text fields match a value exactly, so each bound is
 * either a number or a string depending on the field it belongs to.
 * @typedef {Object} ColorThresholds
 * @property {number|string} [low] - Low threshold (negative/red).
 * @property {number|string} [medium] - Medium threshold (warning/yellow).
 * @property {number|string} [high] - High threshold (positive/green).
 */

/**
 * Display configuration for one field of a data table row.
 * @typedef {Object} DisplayFieldConfig
 * @property {string} [label] - Row label.
 * @property {string} [description] - Tooltip text.
 * @property {string} [format] - Format type ('number', 'percent', 'text', ...).
 * @property {number} [round] - Decimal places for numeric formatting.
 * @property {string} [defaultValue] - Value shown when the field is empty.
 * @property {string} [arraySeparator] - Separator used to join array values.
 * @property {ColorThresholds} [colorThresholds] - Thresholds for value colouring.
 * @property {string} [defaultColor] - Colour used when no threshold matches.
 * @property {string} [style] - Presentation style ('chip', 'text', ...).
 * @property {string} [font] - Font treatment ('bold', 'italic').
 * @property {boolean} [visibility] - Whether the field is rendered.
 * @property {boolean} [isKeyScore] - Highlight the field as a key score.
 * @property {string|null} [scoreType] - Which score the field shows.
 * @property {string} [linkPattern] - URL pattern with `%s` as placeholder.
 */

export {};
