# Services

Core application services that provide centralized functionality.

## Log Service

### Overview

The `logService` (`src/services/logService.js`) provides centralized logging with configurable levels and an in-app viewer.

### Log Levels

| Level | Value | Use Case           |
| ----- | ----- | ------------------ |
| DEBUG | 0     | Detailed debugging |
| INFO  | 1     | General operations |
| WARN  | 2     | Potential issues   |
| ERROR | 3     | Critical failures  |

### API

```javascript
import { logService, LogLevel } from '@/services/logService';

// Logging methods
logService.debug('Component loaded', { component: 'GeneView' });
logService.info('Search performed', { query: 'PKD1' });
logService.warn('API slow response', { duration: 5000 });
logService.error('Failed to fetch', error);

// Configuration
logService.setLevel(LogLevel.INFO); // Minimum level
logService.setConsoleEcho(true); // Enable console output

// Management
logService.clear(); // Clear all entries

// Properties
const logs = logService.entries.value; // All log entries
const level = logService.currentLogLevel.value; // Current level
```

### Log Entry Structure

```javascript
{
  timestamp: '2024-01-01T12:00:00.000Z',
  level: 'INFO',
  displayMessage: 'Search performed',
  rawData: { query: 'PKD1' }
}
```

### Features

- **Maximum 50 entries** to prevent memory issues (oldest entries are dropped)
- **Level persistence**: the selected level is restored from the persisted
  settings store on start-up
- **Circular reference handling** for complex objects
- **Console echo control** (disabled by default)

## Export Utils

### Overview

The `exportUtils` module (`src/utils/exportUtils.js`) builds delimited text and
spreadsheet output and triggers the browser download.

### Functions

```javascript
import {
  generateCSV,
  generateExcel,
  downloadFile,
  sanitizeFilename,
} from '@/utils/exportUtils';

// Build a delimited string. Pass '\t' as the delimiter for TSV.
const csv = generateCSV(['Gene', 'Score'], [['PKD1', 8.2]]);
const tsv = generateCSV(['Gene', 'Score'], [['PKD1', 8.2]], '\t');

// Trigger a download of a string or a Blob.
downloadFile(csv, `${sanitizeFilename('PKD1 results')}.csv`, 'text/csv');

// Write an .xlsx file directly (write-excel-file is imported lazily).
await generateExcel(['Gene', 'Score'], [['PKD1', 8.2]], 'results.xlsx');
```

`generateCSV` quotes cells containing the delimiter, quotes or newlines, writes
`NA` for `null`/`undefined`, and prefixes formula-like cells with `'` so a
spreadsheet treats them as text.

There is no JSON or VCF export helper: JSON export is serialised at the call
site, and VCF output is not implemented.

## Validation Utils

### Overview

Form validation rules for variant input (`src/utils/validationUtils.js`). Each
rule returns `true` or an error message, so it can be used directly as a
Vuetify rule.

### Functions

```javascript
import {
  normalizeVariant,
  validateVariant,
  validateSegregation,
  required,
} from '@/utils/validationUtils';

// Normalise VCF-style input to the hyphen-separated form and strip whitespace
// from HGVS notation.
normalizeVariant('chr1:55051215:G:GA'); // '1-55051215-G-GA'

// true, or a message explaining the accepted formats
validateVariant('NM_001009944.3:c.11798G>A');

// Segregation is a p-value: true, or a message when it is not a number in [0, 1]
validateSegregation('0.01');

required('');
```

Accepted variant formats are VCF-style (`1-55051215-G-GA`,
`chr1:55051215:G:GA`, `1 55051215 G GA`) and transcript HGVS
(`NM_001009944.3:c.11798G>A`, `ENST00000262304.8:c.11798G>A`). **dbSNP rsIDs
are rejected** by `validateVariant`.

## Retry Utils

### Overview

Exponential backoff retry logic for API calls.

### Functions

```javascript
import { retryWithBackoff } from '@/utils/retry';

// Basic usage. The backoff multiplier is fixed at 2.
const data = await retryWithBackoff(async () => await fetch(url), {
  maxRetries: 3, // default 4
  initialDelay: 1000, // default 1000 ms
  maxDelay: 10000, // default 16000 ms
});

// With callbacks
const result = await retryWithBackoff(fetchFunction, {
  onRetry: (error, attempt) => {
    console.log(`Retry ${attempt}: ${error.message}`);
  },
  onSuccess: (attempts) => {
    console.log(`Succeeded after ${attempts} retries`);
  },
  shouldRetry: (error) => error.status !== 404, // Don't retry 404s
});
```

Options are `maxRetries`, `initialDelay`, `maxDelay`, `shouldRetry`,
`errorConfig`, `onRetry`, `onSuccess` and `retryState`. There is no
`maxAttempts` or `backoffMultiplier` option.

By default, network errors and HTTP 429/500/501/502/503/504 are retried, and
HTTP 400/401/403/404/405/422 are not.

## Scoring Utils

### Overview

Utilities for calculating and validating NC scores.

### Functions

```javascript
import {
  calculateNCS,
  calculateInheritanceScore,
  parseUnitScore,
  resolveInheritance,
  safeParseScore,
  validateScore,
} from '@/utils/scoringUtils';

// Calculate the score. The arguments are POSITIONAL, each in [0, 1]:
// (geneScore, variantScore, inheritanceScore). Passing an object returns 0,
// because a non-finite operand is rejected.
const ncs = calculateNCS(0.8, 0.9, 0.7); // 0.8*4 + 0.9*4 + 0.7*2 = 8.2

// Inheritance score, including the 0.8 factor applied to this component alone
// when segregation is expected but missing. Throws for a pattern that is not one
// of the configured labels.
const inheritance = calculateInheritanceScore('Inherited dominant', null); // 0.32

// Resolve a user-supplied label (case, spacing, hyphens and underscores are
// ignored). `inheritance` is null and `error` is set when it is unrecognised.
resolveInheritance('de novo'); // { inheritance: 'Denovo', error: '' }

// Parse measured evidence: keeps a valid 0, returns null for missing/invalid.
parseUnitScore('0'); // 0
parseUnitScore(''); // null

// Older helpers that clamp or default instead of reporting missing evidence.
safeParseScore('abc', 0); // 0
validateScore(1.4); // 0, with a console warning
```

Formatting and tier labels are not exported from `scoringUtils`: the tier
thresholds live in `src/config/scoreInterpretationConfig.js`, and display
formatting is done in the views that render scores.
