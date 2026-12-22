// Runs as the npm "version" lifecycle (via @semantic-release/npm) so the
// citation metadata tracks releases.
//
// @semantic-release/git commits package.json, package-lock.json, CHANGELOG.md
// and CITATION.cff, but nothing rewrote the prose that names a version. Before
// this script covered them, CITATION.cff declared 3.7.2 while its release-tag
// identifier still pointed at v3.7.0, docs/guide/citation.md said v3.7.0 and
// docs/faq.md said v3.5.4.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** A release tag such as v3.7.2. */
const RELEASE_TAG = /v\d+\.\d+\.\d+/g;

/**
 * Lines that name the NC-Scorer software release. Scoping the rewrite this way
 * keeps unrelated version numbers (a Node or dependency version in prose)
 * untouched.
 */
const RELEASE_LINE = /nc-scorer|release tag|^\s*version\s*=/i;

/**
 * Apply a transformation to a file, leaving it untouched when nothing changes.
 * @param {string} file Path to rewrite.
 * @param {(contents: string) => string} rewrite Transformation to apply.
 * @returns {boolean} True when the file was written.
 */
function rewriteFile(file, rewrite) {
  let original;
  try {
    original = readFileSync(file, 'utf8');
  } catch {
    // An optional documentation page may be absent in a partial checkout.
    return false;
  }
  const updated = rewrite(original);
  if (updated === original) return false;
  writeFileSync(file, updated);
  return true;
}

/**
 * Replace release tags on the lines that name an NC-Scorer release.
 * @param {string} contents File contents.
 * @param {string} tag Replacement tag, e.g. "v3.7.2".
 * @returns {string} Rewritten contents.
 */
export function retagReleaseLines(contents, tag) {
  return contents
    .split('\n')
    .map((line) =>
      RELEASE_LINE.test(line) ? line.replace(RELEASE_TAG, tag) : line,
    )
    .join('\n');
}

/**
 * Synchronise every file that names the released version.
 * @param {string} version Version from package.json, e.g. "3.7.2".
 * @param {string} today ISO date (YYYY-MM-DD) recorded as the release date.
 * @returns {string[]} Paths that changed.
 */
export function syncCitationVersion(version, today) {
  const tag = `v${version}`;
  const changed = [];

  const citationChanged = rewriteFile('CITATION.cff', (cff) =>
    retagReleaseLines(
      cff
        .replace(/^version: .*$/m, `version: ${version}`)
        .replace(/^date-released: .*$/m, `date-released: '${today}'`),
      tag,
    ),
  );
  if (citationChanged) changed.push('CITATION.cff');

  for (const file of ['docs/guide/citation.md', 'docs/faq.md']) {
    if (rewriteFile(file, (doc) => retagReleaseLines(doc, tag))) {
      changed.push(file);
    }
  }

  return changed;
}

/* c8 ignore start -- CLI entry point, exercised by `npm version`. */
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const changed = syncCitationVersion(version, today);
  console.log(
    changed.length
      ? `Synchronised ${changed.join(', ')} to v${version}`
      : `Citation metadata already at v${version}`,
  );
}
/* c8 ignore stop */
