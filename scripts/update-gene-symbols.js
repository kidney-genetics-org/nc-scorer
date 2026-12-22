#!/usr/bin/env node
// scripts/update-gene-symbols.js
//
// Refreshes scripts/data/gene-symbols.txt, the committed list of gene symbols
// that `gene-route-entries` pre-renders and the sitemap advertises.
//
// The production build deliberately performs NO network request: a GitHub or
// raw.githubusercontent.com outage must never break a release. The symbol list
// is therefore generated here, committed, and only read from disk at build
// time. Run `npm run update:gene-symbols` after the upstream
// gene_info_summary.json gains or loses genes.

import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  GENE_SYMBOLS_FILE,
  SYMBOL_PATTERN,
  serializeGeneSymbols,
} from './gene-pages.js';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

async function main() {
  const configPath = path.join(repoRoot, 'src/config/geneApiConfig.json');
  const { geneInfoSummaryUrl } = JSON.parse(
    await fs.readFile(configPath, 'utf8'),
  );
  if (!geneInfoSummaryUrl) {
    throw new Error(`geneInfoSummaryUrl missing from ${configPath}`);
  }

  console.log(`Fetching ${geneInfoSummaryUrl}`);
  const response = await fetch(geneInfoSummaryUrl);
  if (!response.ok) {
    throw new Error(
      `${response.status} ${response.statusText} from ${geneInfoSummaryUrl}`,
    );
  }
  const summary = await response.json();
  if (!Array.isArray(summary)) {
    throw new Error('gene_info_summary.json is not an array');
  }

  const seen = new Set();
  const skipped = [];
  for (const entry of summary) {
    const symbol = typeof entry?.symbol === 'string' ? entry.symbol.trim() : '';
    if (!symbol) continue;
    if (!SYMBOL_PATTERN.test(symbol)) {
      skipped.push(symbol);
      continue;
    }
    seen.add(symbol);
  }
  const symbols = [...seen].sort();
  if (symbols.length === 0) {
    throw new Error(
      'no usable gene symbols found; refusing to write an empty list',
    );
  }

  const outPath = path.join(repoRoot, GENE_SYMBOLS_FILE);
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(
    outPath,
    serializeGeneSymbols(symbols, geneInfoSummaryUrl),
    'utf8',
  );

  console.log(
    `Wrote ${symbols.length} symbols (from ${summary.length} records) to ${GENE_SYMBOLS_FILE}`,
  );
  if (skipped.length > 0) {
    console.warn(
      `Skipped ${skipped.length} symbol(s) that are not URL/filename safe: ${skipped
        .slice(0, 10)
        .join(', ')}`,
    );
  }
}

main().catch((error) => {
  console.error(`[update-gene-symbols] ${error.message}`);
  process.exitCode = 1;
});
