<!-- src/components/VariantCard.vue -->
<template>
  <v-card class="variant-card">
    <v-card-title tag="h2" class="d-flex flex-wrap align-center evidence-title">
      <div
        class="variant-title"
        :title="
          hasSecondVariant
            ? `Variants: ${variantInput}, ${variantInput2}`
            : variantInput
        "
      >
        <template v-if="hasSecondVariant">
          Compound Heterozygous Variants
        </template>
        <template v-else>
          <div class="d-flex align-center">
            <span>Variant Details for "{{ variantInput }}"</span>
            <v-menu v-if="variantLinks && Object.keys(variantLinks).length > 0">
              <template v-slot:activator="{ props }">
                <v-btn
                  v-bind="props"
                  icon="mdi-open-in-new"
                  variant="text"
                  color="primary"
                  title="View in external databases"
                  aria-label="View in external databases"
                  min-width="44"
                  min-height="44"
                  class="ml-1"
                ></v-btn>
              </template>
              <v-list density="compact">
                <v-list-item
                  v-if="variantLinks.ensembl"
                  :href="variantLinks.ensembl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <v-list-item-title class="d-flex align-center">
                    <v-icon start size="small">mdi-dna</v-icon>
                    View in Ensembl
                  </v-list-item-title>
                </v-list-item>
                <v-list-item
                  v-if="variantLinks.ucsc"
                  :href="variantLinks.ucsc"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <v-list-item-title class="d-flex align-center">
                    <v-icon start size="small"
                      >mdi-chart-timeline-variant</v-icon
                    >
                    View in UCSC Browser
                  </v-list-item-title>
                </v-list-item>
                <v-list-item
                  v-if="variantLinks.gnomad"
                  :href="variantLinks.gnomad"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <v-list-item-title class="d-flex align-center">
                    <v-icon start size="small">mdi-chart-bar</v-icon>
                    View in gnomAD
                  </v-list-item-title>
                </v-list-item>
              </v-list>
            </v-menu>
          </div>
        </template>
      </div>

      <div class="d-flex flex-nowrap ml-auto">
        <!-- Retry count badge - shown when retries have occurred -->
        <v-badge
          v-if="
            retryStates.variant.attempts > 0 ||
            (hasSecondVariant &&
              retryStates.variant2 &&
              retryStates.variant2.attempts > 0)
          "
          color="warning"
          :content="
            hasSecondVariant
              ? retryStates.variant.attempts +
                (retryStates.variant2?.attempts || 0)
              : retryStates.variant.attempts
          "
          :title="`Retried ${hasSecondVariant ? retryStates.variant.attempts + (retryStates.variant2?.attempts || 0) : retryStates.variant.attempts} times due to network issues`"
          offset-x="5"
          offset-y="5"
          class="mr-1"
        >
          <v-icon size="small" color="warning">mdi-refresh</v-icon>
        </v-badge>

        <!-- Spinning icon when retry is in progress -->
        <v-tooltip
          v-if="
            retryStates.variant.inProgress ||
            (hasSecondVariant && retryStates.variant2?.inProgress)
          "
          location="top"
          text="Retrying API request..."
        >
          <template v-slot:activator="{ props }">
            <v-icon
              v-bind="props"
              size="small"
              color="warning"
              class="ml-1 retry-spinner"
            >
              mdi-refresh
            </v-icon>
          </template>
        </v-tooltip>

        <!-- Cache indicator - shows briefly when data is from cache -->
        <v-fade-transition>
          <v-chip
            v-if="
              (activeTab === 0 && showCacheIndicator) ||
              (activeTab === 1 && showCacheIndicator2)
            "
            size="small"
            color="primary"
            class="ml-2 cache-indicator"
          >
            <v-icon start size="small">mdi-database-check-outline</v-icon>
            Cached
          </v-chip>
        </v-fade-transition>
      </div>
    </v-card-title>

    <v-divider />
    <v-card-text class="evidence-body">
      <v-alert v-if="scoreError" type="error" variant="tonal" class="mb-3">
        {{ scoreError }}
      </v-alert>
      <v-alert
        v-if="activeTab === 0 ? refMismatch : refMismatch2"
        type="warning"
        variant="tonal"
        class="mb-3"
      >
        Reference allele mismatch: the submitted reference allele is
        <strong>{{
          (activeTab === 0 ? refMismatch : refMismatch2).given
        }}</strong>
        but the reference used for {{ assembly }} is
        <strong>{{
          (activeTab === 0 ? refMismatch : refMismatch2).used
        }}</strong>
        at this position. The coordinates may belong to
        {{ assembly === 'GRCh37' ? 'GRCh38' : 'GRCh37' }}. Check the coordinates
        and genome assembly: a reference allele that does not match the assembly
        changes the predicted consequence and the variant score.
      </v-alert>
      <v-alert
        v-if="activeTab === 0 ? transcriptNotice : transcriptNotice2"
        type="info"
        variant="tonal"
        class="mb-3"
      >
        {{ activeTab === 0 ? transcriptNotice : transcriptNotice2 }}
      </v-alert>
      <v-alert
        v-if="activeTab === 0 ? caddDefaultUsed : caddDefaultUsed2"
        type="info"
        variant="tonal"
        class="mb-3"
      >
        No CADD score was returned for this variant, so the variant score used
        the default CADD of {{ CADD_DEFAULT }} (the training-set median). The
        variant score is therefore less specific than for a variant with a
        measured CADD score.
      </v-alert>

      <!-- Add tabs for compound heterozygous variants -->
      <v-tabs v-if="hasSecondVariant" v-model="activeTab" class="mb-4" grow>
        <v-tab :value="0">
          <v-icon start>mdi-numeric-1-circle</v-icon>
          Variant 1: {{ variantInput }}
        </v-tab>
        <v-tab :value="1">
          <v-icon start>mdi-numeric-2-circle</v-icon>
          Variant 2: {{ variantInput2 }}
        </v-tab>
      </v-tabs>

      <!-- Loading state for the active tab -->
      <div
        v-if="(activeTab === 0 && loading) || (activeTab === 1 && loading2)"
        class="loading-container"
      >
        <v-skeleton-loader
          class="mx-auto"
          :type="scoreInterpretationConfig.skeletonLoaders.variant.type"
          :loading="activeTab === 0 ? loading : loading2"
        ></v-skeleton-loader>
      </div>

      <!-- Error state for the active tab -->
      <div
        v-else-if="(activeTab === 0 && error) || (activeTab === 1 && error2)"
      >
        <v-alert type="error" dismissible>
          <template
            v-if="
              (activeTab === 0 && isMaxRetriesError) ||
              (activeTab === 1 && isMaxRetriesError2)
            "
          >
            Failed to load variant data after multiple attempts. There might be
            a temporary issue with external services (e.g., Ensembl/VEP). Please
            try again later.
          </template>
          <template v-else>{{ activeTab === 0 ? error : error2 }}</template>
        </v-alert>
      </div>

      <div v-else class="variant-content-container">
        <!-- Score Section -->
        <section
          class="evidence-section"
          aria-label="Variant scores"
          v-if="
            activeTab === 0
              ? Object.keys(scoreSummary).length > 0
              : Object.keys(scoreSummary2).length > 0
          "
        >
          <v-table class="summary-table">
            <tbody>
              <DataDisplayRow
                v-for="[scoreKey, config] in visibleScoreConfig"
                :key="scoreKey"
                :config="config"
                :value="
                  activeTab === 0
                    ? scoreSummary[scoreKey]
                    : scoreSummary2[scoreKey]
                "
                :defaultValue="'NA'"
              />
            </tbody>
          </v-table>
        </section>

        <!-- Overall Summary Section -->
        <section class="evidence-section" aria-label="Variant summary">
          <h3 class="section-title">Variant summary</h3>
          <v-table class="summary-table">
            <tbody>
              <DataDisplayRow
                :config="{
                  label: 'Most Severe Consequence',
                  description: 'The top predicted impact for this variant.',
                }"
                :value="
                  activeTab === 0
                    ? annotationSummary.most_severe_consequence
                    : annotationSummary2.most_severe_consequence
                "
                :defaultValue="'NA'"
              />

              <DataDisplayRow
                :config="{
                  label: 'Genomic Position',
                  description: `Genomic position based on ${assembly} assembly.`,
                  style: 'text',
                  linkPattern: externalDbUrls.ucscGenome.replace(
                    'db=hg38',
                    assembly === 'GRCh37' ? 'db=hg19' : 'db=hg38',
                  ),
                }"
                :value="
                  activeTab === 0
                    ? annotationSummary.genomicPosition
                    : annotationSummary2.genomicPosition
                "
                :linkValue="
                  activeTab === 0
                    ? annotationSummary.genomicRegion
                    : annotationSummary2.genomicRegion
                "
                :defaultValue="'N/A'"
              />

              <DataDisplayRow
                v-if="
                  activeTab === 0
                    ? prioritizedGeneSymbol
                    : prioritizedGeneSymbol2
                "
                :config="{
                  label: 'Gene Symbol',
                  description:
                    'Prioritized gene symbol based on MANE Select status and impact severity.',
                  style: 'chip',
                  font: 'italic',
                  linkPattern: ensemblSiteUrl(externalDbUrls.ensemblGene),
                }"
                :value="
                  activeTab === 0
                    ? prioritizedGeneSymbol
                    : prioritizedGeneSymbol2
                "
                :title="
                  activeTab === 0
                    ? annotationSummary.gene_symbol
                    : annotationSummary2.gene_symbol
                "
              />

              <DataDisplayRow
                v-if="
                  activeTab === 0
                    ? annotationSummary.gene_symbol &&
                      annotationSummary.gene_symbol !== prioritizedGeneSymbol &&
                      annotationSummary.gene_symbol.includes(',')
                    : annotationSummary2.gene_symbol &&
                      annotationSummary2.gene_symbol !==
                        prioritizedGeneSymbol2 &&
                      annotationSummary2.gene_symbol.includes(',')
                "
                :config="{
                  label: 'All Gene Symbols',
                  description: 'All gene symbols associated with this variant.',
                  style: 'text',
                  font: 'italic',
                }"
                :value="
                  activeTab === 0
                    ? annotationSummary.gene_symbol
                    : annotationSummary2.gene_symbol
                "
              />
            </tbody>
          </v-table>
        </section>

        <!-- Frequency Section -->
        <section
          class="evidence-section"
          aria-label="Population frequencies"
          v-if="activeTab === 0 ? frequencyExtracted : frequencyExtracted2"
        >
          <h3 class="section-title">Population frequencies</h3>
          <v-table class="summary-table">
            <tbody>
              <DataDisplayRow
                v-for="[freqKey, config] in visibleFrequencyConfig"
                :key="freqKey"
                :config="config"
                :value="
                  (activeTab === 0 ? frequencyDisplay : frequencyDisplay2)[
                    freqKey
                  ]
                "
                :defaultValue="'NA'"
              />
            </tbody>
          </v-table>
        </section>

        <!-- Transcript Consequences Section -->
        <section
          class="evidence-section"
          aria-label="Transcript evidence"
          v-if="activeTab === 0 ? transcriptIds.length : transcriptIds2.length"
        >
          <h3 class="section-title">Transcript evidence</h3>
          <v-select
            :model-value="
              activeTab === 0 ? selectedTranscriptId : selectedTranscriptId2
            "
            @update:model-value="
              (value) =>
                activeTab === 0
                  ? (selectedTranscriptId = value)
                  : (selectedTranscriptId2 = value)
            "
            :items="
              activeTab === 0
                ? formattedTranscriptOptions
                : formattedTranscriptOptions2
            "
            item-title="title"
            item-value="value"
            label="Select Transcript"
            variant="outlined"
            density="compact"
            return-object
            hide-details
            class="mb-3"
          >
            <!-- Vuetify 4 passes the raw item to this slot; Vuetify 3 passed
                 the internal ListItem wrapper, hence the former item.raw. -->
            <template v-slot:item="{ item, props }">
              <v-list-item
                v-bind="props"
                :title="item.title"
                :class="{ 'font-weight-bold': item.mane }"
              >
                <!-- Add visual indicator for MANE Select transcripts -->
                <template v-slot:prepend>
                  <v-icon
                    v-if="item.mane"
                    color="primary"
                    size="small"
                    class="mr-2"
                    title="MANE Select Transcript"
                  >
                    mdi-check-decagram
                  </v-icon>
                  <v-icon v-else size="small" class="mr-2" color="transparent">
                    mdi-checkbox-blank-outline
                  </v-icon>
                  <!-- Placeholder for alignment -->
                </template>

                <!-- Impact badge and an Ensembl link that does not select -->
                <template v-slot:append>
                  <v-chip
                    v-if="item.impact"
                    size="small"
                    :color="getImpactColor(item.impact)"
                    class="ml-2"
                    density="compact"
                  >
                    {{ item.impact }}
                  </v-chip>
                  <v-btn
                    :href="
                      generateExternalLink(
                        item.value,
                        ensemblSiteUrl(externalDbUrls.ensemblTranscript),
                      )
                    "
                    target="_blank"
                    rel="noopener noreferrer"
                    icon="mdi-open-in-new"
                    variant="text"
                    size="small"
                    class="ml-2"
                    :title="`View ${item.title} in Ensembl`"
                    :aria-label="`View ${item.title} in Ensembl`"
                    @click.stop
                  ></v-btn>
                </template>
              </v-list-item>
            </template>
          </v-select>
          <!-- Transcript Details Table -->
          <div
            v-if="activeTab === 0 ? selectedTranscript : selectedTranscript2"
          >
            <v-table class="annotation-table">
              <tbody>
                <DataDisplayRow
                  v-for="entry in visibleAnnotationConfig"
                  :key="entry[0]"
                  :config="entry[1]"
                  :value="
                    (activeTab === 0
                      ? selectedTranscript
                      : selectedTranscript2)[entry[0]]
                  "
                  :defaultValue="'NA'"
                />
              </tbody>
            </v-table>
          </div>
        </section>
      </div>
    </v-card-text>
  </v-card>
</template>

<script>
import {
  ref,
  onMounted,
  onBeforeUnmount,
  computed,
  inject,
  watchEffect,
} from 'vue';
import { logService } from '@/services/logService';
import DataDisplayRow from '@/components/DataDisplayRow.vue';
import { queryVariant } from '@/api/variantApi.js';
import { checkReferenceAllele } from '@/api/referenceApi.js';
import {
  generateVariantLinks,
  generateExternalLink,
  parseVariantString,
} from '@/utils/linkUtils.js';
import {
  variantAnnotationConfig,
  externalDbUrls,
} from '@/config/variantAnnotationConfig.js';
import { variantFrequencyConfig } from '@/config/variantFrequencyConfig.js';
import {
  extractMaxFrequencies,
  formatFrequencyMap,
} from '@/utils/frequencyUtils.js';
import { variantScoreConfig } from '@/config/variantScoreConfig.js';
import useRetryState from '@/composables/useRetryState.js';
import { getPrioritizedGeneSymbol } from '@/utils/geneSymbolUtils.js';
import {
  prioritizeTranscript,
  formatTranscriptOptions,
  getAlleleNotice,
} from '@/utils/transcriptUtils.js';
import { scoreInterpretationConfig } from '@/config/scoreInterpretationConfig.js';
import { API_CACHE_KEY } from '@/composables/useApiCache';
import { parseUnitScore } from '@/utils/scoringUtils.js';
import { normalizeVariant } from '@/utils/validationUtils.js';
import variantScoreVariableConfig from '@/config/scoring/nephro_variant_score/variable_assignment_config.json';

/**
 * CADD default used by the variant score when VEP returns none. Read from the
 * scoring configuration so the card can never quote a stale value.
 */
const CADD_DEFAULT = (() => {
  /**
   * A variable assignment is written either as a compact string
   * (`max:target|default:7.226`) or as an object carrying the same fields.
   * @type {Record<string, string | { target?: string, aggregator?: string, default?: unknown }>}
   */
  const variables = variantScoreVariableConfig?.variables ?? {};
  const assignment = variables['transcript_consequences.*.cadd_phred'];
  const match =
    typeof assignment === 'string'
      ? assignment.match(/default:([\d.eE+-]+)/)
      : null;
  const parsed = match
    ? Number(match[1])
    : Number(typeof assignment === 'object' ? assignment?.default : undefined);
  return Number.isFinite(parsed) ? parsed : null;
})();

export default {
  name: 'VariantCard',
  components: {
    DataDisplayRow,
  },
  props: {
    variantInput: {
      type: String,
      required: true,
    },
    variantInput2: {
      type: String,
      default: '',
    },
    assembly: {
      type: String,
      default: 'GRCh38',
    },
    showTabs: {
      type: Boolean,
      default: false,
    },
  },
  setup(props, { emit }) {
    // State for the first variant (primary)
    const result = ref(null);
    const loading = ref(true);
    const error = ref(null);
    const isMaxRetriesError = ref(false);
    const showCacheIndicator = ref(false);
    const transcriptNotice = ref('');
    const referenceCheck = ref(null);

    // State for the second variant (when using compound heterozygous)
    const result2 = ref(null);
    const loading2 = ref(props.variantInput2 ? true : false);
    const error2 = ref(null);
    const isMaxRetriesError2 = ref(false);
    const showCacheIndicator2 = ref(false);
    const transcriptNotice2 = ref('');
    const referenceCheck2 = ref(null);

    // Tab control for compound heterozygous display
    const activeTab = ref(0);
    const hasSecondVariant = computed(() => Boolean(props.variantInput2));

    // Generate external links for variants if they match the expected format
    const variantLinks = computed(() => {
      if (!props.variantInput) return null;
      // Use the currently active variant for links if tabs are shown
      const inputForLinks =
        hasSecondVariant.value && activeTab.value === 1
          ? props.variantInput2
          : props.variantInput;
      return generateVariantLinks(
        inputForLinks,
        externalDbUrls,
        props.assembly,
      );
    });

    // Get shared retry state from parent or create a new one
    const injectedRetryState = inject('retryState', null);
    const { retryStates } = injectedRetryState || useRetryState();

    // The retry state is shared, so an abandoned request must not write to it.
    const controller = new AbortController();
    const { signal } = controller;
    onBeforeUnmount(() => controller.abort());

    // Inject API cache instance
    const apiCache = inject(API_CACHE_KEY, null);

    // Ensure retry state for variant2 exists if needed
    if (props.variantInput2 && !retryStates.variant2) {
      retryStates.variant2 = {
        attempts: 0,
        inProgress: false,
        component: '',
        reset: function () {
          this.attempts = 0;
          this.inProgress = false;
        },
      };
    }

    // Helper function to extract annotation summary including genomic position
    const getAnnotationSummary = (apiResult) => {
      // Identifiers and counts only: this runs inside a computed, and the
      // full annotation is ~95 kB, which the log service deep-clones.
      logService.debug('getAnnotationSummary input:', {
        annotationCount: apiResult?.annotationData?.length ?? 0,
        variantKey: apiResult?.variantKey ?? null,
      });

      const summary = {
        most_severe_consequence: 'N/A',
        gene_symbol: 'N/A',
        hgnc_id: 'N/A',
        fullAnnotation: null,
        genomicPosition: 'N/A',
        genomicRegion: null, // For linking
      };

      // Check if apiResult and annotationData exist
      if (
        apiResult &&
        apiResult.annotationData &&
        apiResult.annotationData.length > 0
      ) {
        const anno = apiResult.annotationData[0]; // Use first annotation entry
        const topLevel = apiResult; // Also check top-level response data

        logService.debug('Processing annotation:', {
          most_severe_consequence: anno?.most_severe_consequence ?? null,
          transcript_count: anno?.transcript_consequences?.length ?? 0,
          colocated_count: anno?.colocated_variants?.length ?? 0,
          has_variant_key: !!topLevel.variantKey,
          has_region: !!(topLevel.seq_region_name && topLevel.start),
        });

        summary.most_severe_consequence = anno.most_severe_consequence || 'N/A';
        summary.gene_symbol = Array.isArray(anno.gene_symbol)
          ? anno.gene_symbol.join(', ')
          : anno.gene_symbol || 'N/A';
        summary.hgnc_id = Array.isArray(anno.hgnc_id)
          ? anno.hgnc_id.join(', ')
          : anno.hgnc_id || 'N/A';
        summary.fullAnnotation = anno; // Keep full annotation

        // Extract Genomic Position
        const assembly =
          anno.assembly_name || topLevel.assembly_name || props.assembly;

        // Look for position data in both top level and annotation
        const positionData = {
          variantKey: topLevel.variantKey || anno.variantKey,
          seq_region_name: topLevel.seq_region_name || anno.seq_region_name,
          start: topLevel.start || anno.start,
          end: topLevel.end || anno.end || topLevel.start || anno.start,
          assembly: assembly,
        };

        logService.debug('Position data extracted:', positionData);

        if (positionData.variantKey) {
          // Prioritize variantKey
          const variantKeyWithoutAssembly = positionData.variantKey;
          summary.genomicPosition = `${variantKeyWithoutAssembly} (${assembly})`;
          // Use parseVariantString for proper UCSC region formatting
          const parsed = parseVariantString(variantKeyWithoutAssembly);
          if (parsed) {
            summary.genomicRegion = parsed.ucscRegion;
          }
        } else if (positionData.seq_region_name && positionData.start) {
          // Fallback
          const chr = positionData.seq_region_name.startsWith('chr')
            ? positionData.seq_region_name
            : `chr${positionData.seq_region_name}`;
          const pos = positionData.start;
          summary.genomicPosition = `${chr}-${pos} (${assembly})`;
          summary.genomicRegion = `${chr}:${pos}`;
        }

        logService.debug('Final genomic data:', {
          position: summary.genomicPosition,
          region: summary.genomicRegion,
        });
      }
      return summary;
    };

    // Compute transcript consequences from the first annotationData object.
    const transcriptOptions = computed(() => {
      if (
        result.value &&
        result.value.annotationData &&
        result.value.annotationData.length > 0 &&
        result.value.annotationData[0].transcript_consequences
      ) {
        return result.value.annotationData[0].transcript_consequences;
      }
      return [];
    });

    // Find the prioritized transcript based on MANE status and impact
    const prioritizedTranscript = computed(() => {
      return prioritizeTranscript(transcriptOptions.value);
    });

    // Format transcript options for the dropdown with MANE indicators
    const formattedTranscriptOptions = computed(() => {
      return formatTranscriptOptions(transcriptOptions.value);
    });

    // Maintain a list of transcript IDs for backward compatibility
    const transcriptIds = computed(() =>
      transcriptOptions.value.map((tc) => tc.transcript_id),
    );

    // Track selected transcript ID object
    const selectedTranscriptId = ref(null);

    // Find the currently selected transcript detail
    const selectedTranscript = computed(() => {
      if (!selectedTranscriptId.value) return null;
      const transcriptId =
        typeof selectedTranscriptId.value === 'object'
          ? selectedTranscriptId.value.value
          : selectedTranscriptId.value;
      return transcriptOptions.value.find(
        (tc) => tc.transcript_id === transcriptId,
      );
    });

    // VARIANT 2 - Similar computed properties for the second variant
    const transcriptOptions2 = computed(() => {
      if (
        result2.value &&
        result2.value.annotationData &&
        result2.value.annotationData.length > 0 &&
        result2.value.annotationData[0].transcript_consequences
      ) {
        return result2.value.annotationData[0].transcript_consequences;
      }
      return [];
    });

    const prioritizedTranscript2 = computed(() => {
      return prioritizeTranscript(transcriptOptions2.value);
    });

    const formattedTranscriptOptions2 = computed(() => {
      return formatTranscriptOptions(transcriptOptions2.value);
    });

    const transcriptIds2 = computed(() =>
      transcriptOptions2.value.map((tc) => tc.transcript_id),
    );

    const selectedTranscriptId2 = ref(null);

    const selectedTranscript2 = computed(() => {
      if (!selectedTranscriptId2.value) return null;
      const transcriptId =
        typeof selectedTranscriptId2.value === 'object'
          ? selectedTranscriptId2.value.value
          : selectedTranscriptId2.value;
      return transcriptOptions2.value.find(
        (tc) => tc.transcript_id === transcriptId,
      );
    });

    /**
     * Report a reference-allele discrepancy when the annotation exposes one.
     * VEP returns `given_ref` (the submitted reference) and `used_ref` (the
     * reference it annotated against) on each transcript consequence; the two
     * differ only when the submitted allele was corrected.
     *
     * @param {Array} transcripts - Transcript consequences for one variant.
     * @returns {{given: string, used: string}|null} The first discrepancy found.
     */
    const findRefMismatch = (transcripts) => {
      for (const tc of transcripts || []) {
        const given = tc?.given_ref;
        const used = tc?.used_ref;
        if (given && used && given !== used) return { given, used };
      }
      return null;
    };
    const refMismatch = computed(
      () => findRefMismatch(transcriptOptions.value) ?? referenceCheck.value,
    );
    const refMismatch2 = computed(
      () => findRefMismatch(transcriptOptions2.value) ?? referenceCheck2.value,
    );

    /**
     * VEP exposes used_ref only on some transcripts, so compare coordinates
     * with the assembly directly. Runs beside the annotation and only warns.
     *
     * @param {string} variant - Variant as entered.
     * @param {import('vue').Ref} mismatchRef - Receives the mismatch, if any.
     */
    const loadReferenceCheck = async (variant, mismatchRef) => {
      if (!variant) return;
      try {
        const mismatch = await checkReferenceAllele(
          normalizeVariant(variant),
          props.assembly,
          { signal },
        );
        if (mismatch && !signal.aborted) {
          mismatchRef.value = {
            given: mismatch.given,
            used: mismatch.expected,
          };
        }
      } catch {
        // Rejects only when this card was abandoned.
      }
    };

    const ensemblSiteUrl = (pattern) =>
      props.assembly === 'GRCh37'
        ? pattern.replace('//ensembl.org', '//grch37.ensembl.org')
        : pattern;

    /**
     * The variant score imputes a CADD score when VEP returns none, which
     * changes the score materially; say so instead of only showing "NA".
     *
     * @param {Array} transcripts - Transcript consequences for one variant.
     * @returns {boolean} True when no transcript carries a CADD score.
     */
    const usesDefaultCadd = (transcripts) =>
      Array.isArray(transcripts) &&
      transcripts.length > 0 &&
      !transcripts.some((tc) => Number.isFinite(Number(tc?.cadd_phred)));
    const caddDefaultUsed = computed(() =>
      usesDefaultCadd(transcriptOptions.value),
    );
    const caddDefaultUsed2 = computed(() =>
      usesDefaultCadd(transcriptOptions2.value),
    );

    // Function to get color for impact badges
    const getImpactColor = (impact) => {
      const impactColors = {
        HIGH: 'error',
        MODERATE: 'warning',
        LOW: 'info',
        MODIFIER: 'grey',
      };
      return impactColors[impact] || 'grey';
    };

    // Compute a filtered array of [propKey, config] entries for annotation details.
    const visibleAnnotationConfig = computed(() => {
      const entries = Object.entries(variantAnnotationConfig);
      const visible = entries.filter(([key, config]) => {
        // Skip gene_symbol in transcript details as it's redundant with main display
        if (key === 'gene_symbol') return false;
        // Skip low-importance fields to reduce clutter
        if (
          key === 'gene_symbol_source' ||
          key === 'used_ref' ||
          key === 'given_ref' ||
          key === 'source'
        )
          return false;
        // Only show cadd_phred, not both cadd scores
        if (key === 'cadd_raw' && variantAnnotationConfig.cadd_phred.visibility)
          return false;

        return config.visibility;
      });
      /** @type {(entry: [string, Record<string, any>]) => [string, Record<string, any>]} */
      const withSiteLink = ([key, config]) => [
        key,
        config.linkPattern
          ? { ...config, linkPattern: ensemblSiteUrl(config.linkPattern) }
          : config,
      ];
      return visible.map(withSiteLink);
    });

    // VARIANT 1 - Compute summary data from the first annotation object.
    const annotationSummary = computed(() =>
      getAnnotationSummary(result.value),
    );
    // Prioritized single gene symbol based on MANE Select and impact severity
    const prioritizedGeneSymbol = computed(() => {
      if (!annotationSummary.value.fullAnnotation) {
        return annotationSummary.value.gene_symbol || '';
      }
      return getPrioritizedGeneSymbol(annotationSummary.value.fullAnnotation);
    });

    /**
     * HGNC identifier of the prioritized gene. The annotation's hgnc_id field
     * lists every gene near the variant, so exports must not take the first.
     *
     * @param {Array} transcripts - Transcript consequences for one variant.
     * @param {string} symbol - The prioritized gene symbol.
     * @returns {string} The matching HGNC id, or an empty string.
     */
    const findHgncId = (transcripts, symbol) => {
      if (!symbol) return '';
      const match = (transcripts || []).find(
        (tc) => tc?.gene_symbol === symbol && tc?.hgnc_id,
      );
      return match?.hgnc_id ? String(match.hgnc_id) : '';
    };
    const prioritizedHgncId = computed(() =>
      findHgncId(transcriptOptions.value, prioritizedGeneSymbol.value),
    );

    // Maximum frequency per population across every co-located record, the
    // same aggregation the variant score uses.
    const frequencyExtracted = computed(() =>
      extractMaxFrequencies(result.value?.annotationData?.[0]),
    );

    // Display strings keep rare alleles readable instead of showing "0.00".
    const frequencyDisplay = computed(() =>
      formatFrequencyMap(frequencyExtracted.value),
    );

    // Compute visible frequency config entries.
    const visibleFrequencyConfig = computed(() => {
      return Object.entries(variantFrequencyConfig).filter(
        ([, config]) => config.visibility,
      );
    });

    // Compute score summary from the first annotation object.
    const scoreSummary = computed(() => {
      if (
        result.value &&
        result.value.annotationData &&
        result.value.annotationData.length > 0 &&
        result.value.annotationData[0].nephro_variant_score !== undefined
      ) {
        return {
          nephro_variant_score:
            result.value.annotationData[0].nephro_variant_score,
        };
      }
      return {};
    });

    // VARIANT 2 - Compute summary data from the second annotation object
    const annotationSummary2 = computed(() =>
      getAnnotationSummary(result2.value),
    );

    const prioritizedGeneSymbol2 = computed(() => {
      if (!annotationSummary2.value.fullAnnotation) {
        return annotationSummary2.value.gene_symbol || '';
      }
      return getPrioritizedGeneSymbol(annotationSummary2.value.fullAnnotation);
    });

    const prioritizedHgncId2 = computed(() =>
      findHgncId(transcriptOptions2.value, prioritizedGeneSymbol2.value),
    );

    const frequencyExtracted2 = computed(() =>
      extractMaxFrequencies(result2.value?.annotationData?.[0]),
    );

    const frequencyDisplay2 = computed(() =>
      formatFrequencyMap(frequencyExtracted2.value),
    );

    const scoreSummary2 = computed(() => {
      if (
        result2.value &&
        result2.value.annotationData &&
        result2.value.annotationData.length > 0 &&
        result2.value.annotationData[0].nephro_variant_score !== undefined
      ) {
        return {
          nephro_variant_score:
            result2.value.annotationData[0].nephro_variant_score,
        };
      }
      return {};
    });

    // Compute visible score config entries.
    const visibleScoreConfig = computed(() => {
      return Object.entries(variantScoreConfig).filter(
        ([, config]) => config.visibility,
      );
    });

    // Helper function to load variant data
    const loadVariantData = async (
      variantInputToLoad,
      resultRef,
      loadingRef,
      errorRef,
      isMaxRetriesErrorRef,
      showCacheIndicatorRef,
      transcriptNoticeRef,
      retryStateKey,
      formattedOptionsRef,
      prioritizedRef,
      selectedIdRef,
      assembly,
    ) => {
      if (!variantInputToLoad) return false;

      try {
        loadingRef.value = true;
        errorRef.value = null;
        isMaxRetriesErrorRef.value = false;

        // Reset retry state before making the API call
        retryStates[retryStateKey].reset();
        retryStates[retryStateKey].component = 'VariantCard';

        // Create a shared state object to track retries
        const retryState = retryStates[retryStateKey];

        const response = await queryVariant(variantInputToLoad, {
          assembly,
          signal,
          apiCache,
          onRetry: (err, attempt) => {
            if (signal.aborted) return;
            retryState.attempts = attempt;
            retryState.inProgress = true;
            logService.warn(
              `Retry attempt ${attempt} for ${retryStateKey}: ${err.message}`,
            );
          },
          onSuccess: (attempts) => {
            if (signal.aborted) return;
            retryState.inProgress = false;
            if (attempts > 0) {
              logService.info(
                `Successfully fetched ${retryStateKey} after ${attempts} retries.`,
              );
            }
          },
        });

        if (signal.aborted) return false;

        // Handle the response
        logService.debug('API Response:', response);

        // Ensure we have a properly structured response
        let responseData = response.data;

        // Handle case where response.data might be an array
        if (Array.isArray(responseData)) {
          // Avoid reactive logging that might cause infinite loops
          console.log('Response data is an array, taking first item');
          responseData = responseData[0];
        }

        // Ensure we have an annotationData array
        if (!responseData.annotationData) {
          // Avoid reactive logging that might cause infinite loops
          console.log('No annotationData found in response, restructuring...');
          // If the response itself looks like annotation data, wrap it
          if (
            responseData.most_severe_consequence ||
            responseData.gene_symbol
          ) {
            responseData = { annotationData: [responseData] };
          } else {
            responseData = { annotationData: [] };
          }
        }

        logService.debug('Final structured response:', responseData);
        resultRef.value = responseData;
        const scoredAs = response.transcriptVersionFallback?.fallbackVariant;
        const { annotationData } = responseData;
        transcriptNoticeRef.value = [
          getAlleleNotice(annotationData, annotationData[0]?.originalInput),
          // Same wording as the batch notes.
          scoredAs &&
            `Scored as ${scoredAs}: the submitted transcript version could not be resolved, so the current version of that transcript was annotated.`,
        ]
          .filter(Boolean)
          .join(' ');

        // Set cache indicator if data was from cache
        if (response.source && response.source.fromCache) {
          showCacheIndicatorRef.value = true;

          // Auto-hide the indicator after 3 seconds
          setTimeout(() => {
            showCacheIndicatorRef.value = false;
          }, 3000);
        }

        // Pre-select prioritized transcript
        if (formattedOptionsRef.value.length > 0) {
          if (prioritizedRef.value) {
            const prioritizedOption = formattedOptionsRef.value.find(
              (option) => option.value === prioritizedRef.value.transcript_id,
            );
            selectedIdRef.value =
              prioritizedOption || formattedOptionsRef.value[0];
          } else {
            selectedIdRef.value = formattedOptionsRef.value[0];
          }
        }

        return true;
      } catch (err) {
        if (signal.aborted) return false;
        retryStates[retryStateKey].inProgress = false;
        logService.error(`Error fetching ${retryStateKey}:`, err);
        const serviceError = err.response?.data?.error;
        if (typeof serviceError === 'string' && serviceError) {
          errorRef.value = serviceError;
          // queryVariant retries twice before giving up.
        } else if (retryStates[retryStateKey].attempts >= 2) {
          isMaxRetriesErrorRef.value = true;
          errorRef.value = `Maximum retry attempts reached for ${variantInputToLoad}.`;
        } else {
          errorRef.value =
            err.message ||
            `Error fetching variant data for ${variantInputToLoad}.`;
        }
        return false;
      } finally {
        loadingRef.value = false;
      }
    };

    // scoreInterpretationConfig is already imported and available to the template

    onMounted(async () => {
      loadReferenceCheck(props.variantInput, referenceCheck);
      loadReferenceCheck(props.variantInput2, referenceCheck2);
      // Parallelize primary and secondary variant requests with Promise.allSettled
      await Promise.allSettled([
        loadVariantData(
          props.variantInput,
          result,
          loading,
          error,
          isMaxRetriesError,
          showCacheIndicator,
          transcriptNotice,
          'variant',
          formattedTranscriptOptions,
          prioritizedTranscript,
          selectedTranscriptId,
          props.assembly,
        ),
        props.variantInput2
          ? loadVariantData(
              props.variantInput2,
              result2,
              loading2,
              error2,
              isMaxRetriesError2,
              showCacheIndicator2,
              transcriptNotice2,
              'variant2',
              formattedTranscriptOptions2,
              prioritizedTranscript2,
              selectedTranscriptId2,
              props.assembly,
            )
          : Promise.resolve(),
      ]);
    });

    const primaryScore = computed(() =>
      parseUnitScore(scoreSummary.value.nephro_variant_score),
    );
    const secondaryScore = computed(() =>
      parseUnitScore(scoreSummary2.value.nephro_variant_score),
    );
    const scoreError = computed(() => {
      const invalidPrimary =
        !loading.value && result.value && primaryScore.value === null;
      const invalidSecondary =
        hasSecondVariant.value &&
        !loading2.value &&
        result2.value &&
        secondaryScore.value === null;
      return invalidPrimary || invalidSecondary
        ? 'Variant score is missing or invalid. Try the assessment again; a measured score between 0 and 1 is required for each variant.'
        : '';
    });

    // Validate each operand before averaging; invalid values can otherwise cancel out.
    const combinedVariantScore = computed(() => {
      if (hasSecondVariant.value) {
        if (primaryScore.value === null || secondaryScore.value === null)
          return null;
        return (primaryScore.value + secondaryScore.value) / 2;
      }
      return primaryScore.value;
    });

    // Emit variant data changes to parent component
    watchEffect(() => {
      // This watcher needs to be careful not to emit before data is loaded
      if (loading.value || (hasSecondVariant.value && loading2.value)) {
        return; // Don't emit during initial load
      }
      const requestError =
        error.value || (hasSecondVariant.value && error2.value);
      if (requestError) {
        emit('variant-score-updated', {
          score: null,
          error: requestError,
          prioritizedGeneSymbol: '',
        });
        return;
      }

      // Determine which data to emit based on whether we have a second variant
      if (hasSecondVariant.value) {
        // Ensure both results are available before emitting compound het data
        if (!error.value && !error2.value && result.value && result2.value) {
          emit('variant-score-updated', {
            score: combinedVariantScore.value,
            variant1: props.variantInput,
            variant2: props.variantInput2,
            score1: primaryScore.value,
            score2: secondaryScore.value,
            isCompoundHet: true,
            geneSummary: annotationSummary.value, // Provide primary variant's gene summary
            prioritizedGeneSymbol: prioritizedGeneSymbol.value, // Use primary prioritized symbol
            frequencyExtracted: frequencyExtracted.value,
            selectedTranscript: selectedTranscript.value,
            caddDefaultUsed: caddDefaultUsed.value,
            prioritizedHgncId: prioritizedHgncId.value,
            transcriptNotice: transcriptNotice.value,
            // Optionally include second variant's data if needed by parent
            secondVariantData: {
              geneSummary: annotationSummary2.value,
              prioritizedGeneSymbol: prioritizedGeneSymbol2.value,
              frequencyExtracted: frequencyExtracted2.value,
              selectedTranscript: selectedTranscript2.value,
              caddDefaultUsed: caddDefaultUsed2.value,
              prioritizedHgncId: prioritizedHgncId2.value,
              transcriptNotice: transcriptNotice2.value,
            },
          });
        }
      } else {
        // For single variant, ensure data is loaded and no error
        if (!error.value && result.value) {
          emit('variant-score-updated', {
            score: primaryScore.value,
            variant: props.variantInput,
            geneSummary: annotationSummary.value,
            prioritizedGeneSymbol: prioritizedGeneSymbol.value,
            frequencyExtracted: frequencyExtracted.value, // Include frequency data
            selectedTranscript: selectedTranscript.value, // Include selected transcript data
            caddDefaultUsed: caddDefaultUsed.value,
            prioritizedHgncId: prioritizedHgncId.value,
            transcriptNotice: transcriptNotice.value,
          });
        }
      }
    });

    return {
      scoreError,
      refMismatch,
      refMismatch2,
      transcriptNotice,
      transcriptNotice2,
      ensemblSiteUrl,
      caddDefaultUsed,
      caddDefaultUsed2,
      CADD_DEFAULT,
      // UI Control
      activeTab,
      hasSecondVariant,

      // First variant data
      loading,
      error,
      transcriptIds,
      selectedTranscriptId,
      selectedTranscript,
      formattedTranscriptOptions,
      prioritizedTranscript,
      result,
      annotationSummary,
      frequencyExtracted,
      frequencyDisplay,
      scoreSummary,
      prioritizedGeneSymbol,
      prioritizedHgncId,
      isMaxRetriesError,
      showCacheIndicator,
      variantLinks,

      // Second variant data
      loading2,
      error2,
      transcriptIds2,
      selectedTranscriptId2,
      selectedTranscript2,
      formattedTranscriptOptions2,
      prioritizedTranscript2,
      result2,
      annotationSummary2,
      frequencyExtracted2,
      frequencyDisplay2,
      scoreSummary2,
      prioritizedGeneSymbol2,
      prioritizedHgncId2,
      isMaxRetriesError2,
      showCacheIndicator2,

      // Shared utils and config
      visibleAnnotationConfig,
      getImpactColor,
      visibleFrequencyConfig,
      visibleScoreConfig,
      retryStates,
      scoreInterpretationConfig,
      combinedVariantScore,
      // *** Make sure imported utils/configs used in template are returned ***
      generateExternalLink,
      externalDbUrls, // Needed for the link pattern in the template
    };
  },
};
</script>

<style scoped>
.evidence-title {
  padding: 16px 20px;
  font-size: 1.125rem;
  line-height: 1.5;
}
.evidence-body {
  padding: 12px 20px 20px;
}
.evidence-section + .evidence-section {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.section-title {
  margin-bottom: 12px;
  font-size: 0.875rem;
  font-weight: 600;
}
.summary-table {
  width: 100%;
}
.annotation-table {
  width: 100%;
}
.info-col {
  width: 40%;
  vertical-align: top;
}
.value-col {
  width: 60%;
  vertical-align: top;
}
.label-hover {
  cursor: help;
}
.italic-font {
  font-style: italic;
}
.bold-font {
  font-weight: bold;
}
.mt-4 {
  margin-top: 16px;
}
.summary-item {
  margin-bottom: 4px;
  padding: 4px 0;
}

.summary-item.key-score {
  background-color: var(--v-theme-surface-variant);
  padding-left: 8px;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.retry-spinner {
  animation: spin 1.5s linear infinite;
}

.loading-container {
  min-height: 560px;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  width: 100%;
}

.variant-content-container {
  min-height: 560px;
  width: 100%;
}

.cache-indicator {
  font-size: 0.75rem;
}

.variant-title {
  flex: 1;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.external-link {
  color: var(--v-theme-primary);
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: opacity 0.2s ease;
}

.external-link:hover {
  text-decoration: underline;
  opacity: 0.9;
}

.link-icon {
  margin-left: 4px;
  opacity: 0.7;
}

.info-label {
  cursor: help;
}
</style>
