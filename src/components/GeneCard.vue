<!-- src/components/GeneCard.vue -->
<template>
  <v-card class="gene-card">
    <v-card-title tag="h2" class="d-flex flex-wrap align-center evidence-title">
      <!-- Gene Title -->
      <div class="gene-title" :title="symbol">
        Gene Details for "{{ symbol }}"
      </div>

      <!-- Indicators (Retry/Cache) -->
      <div class="d-flex flex-nowrap ml-auto">
        <!-- Retry count badge -->
        <v-badge
          v-if="retryStates.gene.attempts > 0"
          color="warning"
          :content="retryStates.gene.attempts"
          :title="`Retried ${retryStates.gene.attempts} times due to network issues`"
          offset-x="5"
          offset-y="5"
          class="mr-1"
        >
          <v-icon size="small" color="warning">mdi-refresh</v-icon>
        </v-badge>
        <!-- Spinning icon when retry is in progress -->
        <v-tooltip
          v-if="retryStates.gene.inProgress"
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
        <!-- Cache indicator -->
        <v-fade-transition>
          <v-chip
            v-if="showCacheIndicator"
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
      <!-- Loading State -->
      <div v-if="loading" class="loading-container">
        <v-skeleton-loader
          class="mx-auto"
          :type="scoreInterpretationConfig.skeletonLoaders.gene.type"
          :loading="loading"
        ></v-skeleton-loader>
      </div>
      <!-- Error State -->
      <div v-else-if="error">
        <v-alert type="error" dismissible>
          <template v-if="isMaxRetriesError">
            Failed to load gene data after multiple attempts. There might be a
            temporary issue with external services. Please try again later.
          </template>
          <template v-else>{{ error }}</template>
        </v-alert>
      </div>

      <section v-else aria-label="Gene evidence">
        <v-table class="gene-info-table">
          <tbody>
            <DataDisplayRow
              v-for="(item, key) in filteredGeneData"
              :key="key"
              :config="{
                label: item.label,
                description: item.description,
                style: item.style,
                font: item.font,
                isKeyScore: item.isKeyScore,
                scoreType: item.scoreType,
                colorThresholds: item.colorThresholds,
              }"
              :value="item.value"
              :rawValue="item.rawValue"
              :defaultValue="'NA'"
            />
          </tbody>
        </v-table>
      </section>
    </v-card-text>
  </v-card>
</template>

<script>
// Script section remains unchanged - no logic changes needed for styling
import {
  ref,
  onMounted,
  onBeforeUnmount,
  computed,
  inject,
  watchEffect,
} from 'vue';
import { fetchGeneDetails } from '@/api/geneApi.js';
import { logService } from '@/services/logService';
import { geneDetailsConfig } from '@/config/geneDetailsConfig.js';
import { formatValue } from '@/utils/format.js';
import useRetryState from '@/composables/useRetryState.js';
import DataDisplayRow from '@/components/DataDisplayRow.vue';
import { scoreInterpretationConfig } from '@/config/scoreInterpretationConfig.js';
import { API_CACHE_KEY } from '@/composables/useApiCache';
import { parseUnitScore } from '@/utils/scoringUtils.js';

/**
 * One rendered row of the gene evidence table, derived from a gene field and
 * its display configuration.
 * @typedef {Object} GeneEvidenceRow
 * @property {string} [label] - Row label.
 * @property {string} [description] - Tooltip text.
 * @property {string|number} value - Formatted field value.
 * @property {*} rawValue - Unformatted value, which the colour thresholds
 *   compare against.
 * @property {import('@/types.js').ColorThresholds} [colorThresholds] - Bounds
 *   that map the value to a chip colour.
 * @property {string} [style] - Presentation style ('chip', 'text', ...).
 * @property {string} [font] - Font treatment ('bold', 'italic').
 * @property {boolean} isKeyScore - Whether the field is highlighted as a score.
 * @property {string|null} scoreType - Which score the field shows.
 */

export default {
  name: 'GeneCard',
  components: {
    DataDisplayRow,
  },
  props: {
    symbol: {
      type: String,
      required: true,
    },
  },
  setup(props, { emit }) {
    const geneData = ref(/** @type {import('@/types.js').GeneDetails} */ ({}));
    const loading = ref(true);
    const error = ref(null);
    const isMaxRetriesError = ref(false);
    const fromCache = ref(false);
    const showCacheIndicator = ref(false);
    const measuredScore = computed(() => parseUnitScore(geneData.value?.ngs));
    const scoreError = computed(() =>
      !loading.value && !error.value && measuredScore.value === null
        ? 'Gene score is missing or invalid. Try the assessment again; a measured score between 0 and 1 is required.'
        : '',
    );

    // Get shared retry state from parent or create a new one
    const injectedRetryState = inject('retryState', null);
    const { retryStates } = injectedRetryState || useRetryState();

    // The retry state is shared, so an abandoned request must not write to it.
    const controller = new AbortController();
    const { signal } = controller;
    onBeforeUnmount(() => controller.abort());

    // Inject API cache instance
    const apiCache = inject(API_CACHE_KEY, null);

    // Compute gene details formatted by the configuration.
    const filteredGeneData = computed(() => {
      /** @type {Object<string, GeneEvidenceRow>} */
      const formattedData = {};
      if (geneData.value) {
        Object.entries(geneData.value).forEach(([key, value]) => {
          const config = geneDetailsConfig[key];
          if (config && config.visibility) {
            formattedData[key] = {
              label: config.label,
              description: config.description,
              value: formatValue(value, config),
              rawValue: value,
              colorThresholds: config.colorThresholds,
              style: config.style,
              font: config.font,
              isKeyScore: config.isKeyScore || false, // Pass the isKeyScore flag
              scoreType: config.scoreType || null, // Pass the scoreType for styling
            };
          }
        });
      }
      return formattedData;
    });

    // scoreInterpretationConfig is available directly in the template

    onMounted(async () => {
      try {
        // Reset retry state before making the API call
        retryStates.gene.reset();
        retryStates.gene.component = 'GeneCard';

        // Create a shared state object to track retries
        const retryState = retryStates.gene;

        const result = await fetchGeneDetails(props.symbol, {
          signal,
          apiCache,
          onRetry: (err, attempt) => {
            if (signal.aborted) return;
            retryState.attempts = attempt;
            retryState.inProgress = true;
            logService.warn(
              `Retry attempt ${attempt} for gene ${props.symbol}: ${err.message}`,
            );
          },
          onSuccess: (attempts) => {
            if (signal.aborted) return;
            retryState.inProgress = false;
            if (attempts > 0) {
              logService.info(
                `Successfully fetched gene ${props.symbol} after ${attempts} retries.`,
              );
            }
          },
        });

        if (signal.aborted) return;

        // Handle the new response format with source information
        geneData.value = result.data;

        // Set cache indicator if data was from cache
        if (result.source && result.source.fromCache) {
          fromCache.value = true;
          showCacheIndicator.value = true;

          // Auto-hide the indicator after 3 seconds
          setTimeout(() => {
            showCacheIndicator.value = false;
          }, 3000);
        }
      } catch (err) {
        if (signal.aborted) return;
        retryStates.gene.inProgress = false;
        logService.error(`Error fetching gene ${props.symbol}:`, err); // Log error
        // fetchGeneDetails retries three times before giving up.
        if (retryStates.gene.attempts >= 3) {
          isMaxRetriesError.value = true;
          error.value = `Maximum retry attempts reached for gene ${props.symbol}.`;
        } else {
          isMaxRetriesError.value = false;
          error.value =
            err.message || `Error fetching gene data for ${props.symbol}.`;
        }
      } finally {
        loading.value = false;
      }
    });

    // Watch for changes in the gene data and emit them to parent component
    watchEffect(() => {
      if (!loading.value) {
        emit('gene-score-updated', {
          score: error.value ? null : measuredScore.value,
          error: error.value || scoreError.value || null,
          symbol: props.symbol,
          formattedData: filteredGeneData.value,
        });
      }
    });

    return {
      scoreError,
      loading,
      error,
      filteredGeneData,
      retryStates,
      scoreInterpretationConfig,
      isMaxRetriesError,
      showCacheIndicator,
      fromCache,
    };
  },
};
</script>

<style scoped>
/* Styles remain unchanged */
.evidence-title {
  padding: 16px 20px;
  font-size: 1.125rem;
  line-height: 1.5;
}
.evidence-body {
  padding: 12px 20px 20px;
}
.gene-info-table {
  width: 100%;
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
  min-height: 360px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
}

.cache-indicator {
  font-size: 0.75rem;
}

.gene-title {
  flex: 1;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}
/* Ensure tables within cards don't add extra padding/background */
.v-card .v-table {
  background-color: transparent;
}
.v-card > .v-table > .v-table__wrapper > table > tbody > tr > td {
  font-size: 0.875rem;
}
.v-card > .v-table > .v-table__wrapper > table > tbody > tr:hover {
  background: transparent !important;
}
</style>
