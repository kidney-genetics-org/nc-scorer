# Batch Processing

Use **Batch** in the application navigation to score up to **200 variants** in one run. Each line is processed as a separate assessment.

## Accessing Batch Mode

Click **Batch** in the main navigation menu or open the application's `/batch` page.

## Input Format

Enter one variant per line. Optional inheritance and segregation p-values follow the variant, separated by **tab characters**:

```text
1-55051215-G-GA	Inherited dominant	0.05
NM_001009944.3:c.11935C>T	Inherited dominant
NM_033380.3:c.1871G>A	Denovo
```

Paste the lines without a header or comment lines. Blank lines are ignored. A variant alone is also accepted: omitted inheritance becomes **Unknown**, and an omitted segregation p-value is treated as missing.

### Supported Variant Formats

- **HGVS**: `NM_001009944.3:c.11935C>T`
- **VCF-style identifier**: `1-55051215-G-GA`

### Inheritance Patterns

- Denovo
- Inherited dominant
- Homozygous recessive
- X-linked dominant
- X-linked recessive
- Unknown

Labels are matched case-insensitively, and spacing, hyphens and underscores are
ignored, so `de novo` and `homozygous recessive` both resolve. A label that
cannot be resolved **fails that row** with a message naming the scorable labels,
rather than being scored as Unknown.

Compound heterozygous patterns are **rejected in batch**: an assessment needs
both variants, and the batch format has no second-variant column. Use **Score a
variant** on the home page for those cases.

Segregation p-values must be between **0 and 1**, and **lower values mean stronger evidence** (p ≤ 0.001 earns full credit; p = 1 adds none). When a pattern expects segregation evidence and the value is missing, the inheritance component receives a **20% reduction**. **Denovo** and **Unknown** rows carry no segregation evidence, so a third column on those rows is ignored. See [Usage](./usage#segregation-evidence) for how the value is interpreted.

## Processing

1. Paste your lines, or select one of the example-list buttons.
2. Choose **GRCh38 / hg38** or **GRCh37 / hg19**. One assembly applies to the whole run, so separate lists that use different assemblies.
3. Select **Process Variants**.
4. Review the **Batch Results** table as rows appear. Variants are annotated in one combined request where possible, and gene evidence is fetched through a bounded pool of five concurrent requests, so progress depends on external API response times.
5. Check any error icons and unavailable (`N/A`) scores, then open **Download** to save the results.

**Filter Results** helps find rows in the table. Downloads contain all result rows collected so far, including rows outside the current filter or page. Wait until processing finishes to export the full run. **Clear Results** discards the displayed results and stops further rows from being added to that run.

## Limits

- Maximum 200 variants per batch
- Processing time depends on API response times
- Progress indicator shows current status

## Export Formats

| Format | Contents                                                                           |
| ------ | ---------------------------------------------------------------------------------- |
| CSV    | The 13 columns listed below                                                        |
| TSV    | The same 13 columns, separated by tabs                                             |
| JSON   | All row fields, including input inheritance, segregation, and any processing error |

CSV and TSV carry: Variant, Genome Assembly, Gene, NCS, Tier, Gene Score,
Variant Score, Inheritance Score, Inheritance, Segregation p-value, Missing
segregation penalty, Notes, Error.

The genome assembly is recorded so GRCh37 and GRCh38 exports of the same
variants can be told apart, and the resolved inheritance label is recorded so a
score can be reproduced. Use JSON when you also need the raw supplied values.
Batch downloads do not contain the full annotation response.

The JSON download is an array of row objects. This illustrative row shows the structure and score scales; it is not an annotation result for a real variant:

```json
[
  {
    "variant": "example-variant",
    "inheritance": "Unknown",
    "segregation": null,
    "variantScore": 0.5,
    "geneSymbol": "EXAMPLE",
    "geneScore": 0.5,
    "inheritanceScore": 0.1,
    "ncs": "4.200",
    "error": ""
  }
]
```

The combined NCS uses the same formula and interpretation tiers as an individual assessment. See [Scoring System](./scoring-system).
