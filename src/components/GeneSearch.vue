<!-- src/components/GeneSearch.vue -->
<template>
  <form class="gene-search-form" @submit.prevent="search">
    <div class="form-heading">
      <h2>Find a gene</h2>
      <p>Search the gene index by symbol or HGNC identifier.</p>
    </div>
    <v-autocomplete
      v-model="searchQuery"
      :items="filteredItems"
      label="Gene symbol or HGNC ID"
      :loading="isLoading"
      variant="outlined"
      @update:search="onTextInput"
      @click:clear="onClear"
      id="gene-search-input"
      clearable
      item-title="title"
      item-value="value"
      auto-select-first
      no-filter
      autocomplete="off"
      :menu-props="{ maxHeight: '300px' }"
      hint="For example: PKD1, HGNC:9008, or 9008."
      persistent-hint
    />
    <v-alert v-if="error" type="error" variant="tonal" class="my-4">{{
      error.message
    }}</v-alert>
    <v-btn
      type="submit"
      color="primary"
      min-height="48"
      class="mt-5"
      append-icon="mdi-arrow-right"
      >Look up gene</v-btn
    >
    <div class="form-examples">
      <h3>Explore kidney disease genes</h3>
      <div class="example-list">
        <router-link :to="{ name: 'GeneView', params: { symbol: 'PKD1' } }"
          >PKD1</router-link
        ><router-link :to="{ name: 'GeneView', params: { symbol: 'COL4A5' } }"
          >COL4A5</router-link
        >
      </div>
    </div>
  </form>
</template>

<script>
import { ref, onMounted, onBeforeUnmount, computed, inject } from 'vue';
import { logService } from '@/services/logService';
import { useRouter } from 'vue-router';
import { fetchGeneSearchIndices, normalizeGeneSymbol } from '@/api/geneApi.js';
import { API_CACHE_KEY } from '@/composables/useApiCache';

// Match quality, best first. `auto-select-first` picks bucket 0, so an exact
// symbol or identifier must always rank ahead of a partial match.
const MATCH_RANKS = 7;
const SUGGESTION_LIMIT = 10;

/**
 * Rank one autocomplete item against the query, or -1 when it does not match.
 * The query is never tested against the identifier the other way round:
 * `'COL4A5'.includes('5')` made A1BG (HGNC:5) match almost every query.
 * @param {Object} item - Autocomplete item with symbol, hgncId and display.
 * @param {string} query - Lower-cased search text.
 * @param {string} hgncQuery - Search text with any `hgnc:` prefix removed.
 * @returns {number} Match rank, lower is better, or -1 for no match.
 */
function rankItem(item, query, hgncQuery) {
  const symbol = item.symbol ? item.symbol.toLowerCase() : '';
  const hgncId =
    item.hgncId === null || item.hgncId === undefined
      ? ''
      : String(item.hgncId);
  const display = item.display ? item.display.toLowerCase() : '';

  if (symbol && symbol === query) return 0;
  if (hgncId && hgncId === hgncQuery) return 1;
  if (symbol && symbol.startsWith(query)) return 2;
  if (hgncId && hgncId.startsWith(hgncQuery)) return 3;
  if (symbol && symbol.includes(query)) return 4;
  if (hgncId && hgncId.includes(hgncQuery)) return 5;
  if (display && display.includes(query)) return 6;
  return -1;
}

export default {
  name: 'GeneSearch',
  setup() {
    // The gene index is derived from the multi-megabyte gene summary, so
    // without the shared cache every visit to this tab downloads it again.
    // Injected rather than created: a second cache instance would overwrite
    // what the first persisted. Null outside the provider, as before.
    const apiCache = inject(API_CACHE_KEY, null);
    const searchQuery = ref('');
    const router = useRouter();
    const autocompleteItems = ref([]);
    const isLoading = ref(false);
    const error = ref(null);
    const hgncToSymbolMap = ref({});

    // Store the current filter text for manual filtering
    const filterText = ref('');
    // VAutocomplete emits an empty search string on blur, which would discard
    // text the user typed but never selected from the list. Keep the last
    // non-empty value so "Look up gene" still has something to submit.
    const submittableText = ref('');

    // Handle manual text input for filtering
    const onTextInput = (text) => {
      const typed = text ?? '';
      filterText.value = typed;
      if (typed) submittableText.value = typed;
    };

    // Clearing the field must also discard the retained text
    const onClear = () => {
      filterText.value = '';
      submittableText.value = '';
    };

    // Filtered items based on current search query - limited to 10 suggestions
    const filteredItems = computed(() => {
      const query = (filterText.value || '').trim().toLowerCase();
      if (!query) return [];

      // Accept both 'HGNC:9008' and '9008' when matching identifiers
      const hgncQuery = query.startsWith('hgnc:')
        ? query.slice(5).trim()
        : query;

      // Bucket by match quality instead of sorting ~19k matches per keystroke
      const buckets = Array.from({ length: MATCH_RANKS }, () => []);
      for (const item of autocompleteItems.value) {
        const rank = rankItem(item, query, hgncQuery);
        if (rank >= 0 && buckets[rank].length < SUGGESTION_LIMIT) {
          buckets[rank].push(item);
        }
      }

      return buckets.flat().slice(0, SUGGESTION_LIMIT);
    });

    const controller = new AbortController();
    const { signal } = controller;
    onBeforeUnmount(() => controller.abort());

    // Load both symbol and HGNC indices
    const loadIndices = async () => {
      isLoading.value = true;
      try {
        const result = await fetchGeneSearchIndices({ apiCache, signal });
        if (signal.aborted) return;

        hgncToSymbolMap.value = result.hgncToSymbolMap || {};

        // Create properly validated items
        autocompleteItems.value = result.combinedItems.map((item) => ({
          symbol: item.symbol || '',
          hgncId: item.hgncId || '',
          display: item.display || item.symbol || '',
          value: item.symbol || '',
          title: item.display || item.symbol || '',
        }));

        logService.info(
          `Loaded ${result.combinedItems.length} genes for search`,
        );
      } catch (err) {
        if (signal.aborted) return;
        logService.error('Error loading gene search indices:', err);
        error.value = err;
      } finally {
        isLoading.value = false;
      }
    };

    // Extract gene symbol from user input
    const getGeneSymbolFromInput = (input) => {
      if (!input) return null;

      // Handle case when v-autocomplete returns an object
      if (typeof input === 'object' && input !== null) {
        // If it's an autocomplete item object, extract the symbol directly
        if (input.symbol) {
          return input.symbol;
        }
        // If for some reason we have an object without a symbol, try to stringify it
        input = String(input);
      }

      const query = String(input).trim().toUpperCase();

      // Check if it's a display format like "PKD1 (HGNC:9008)"
      const displayMatch = query.match(/^([A-Za-z0-9]+)\s+\(HGNC:[0-9]+\)$/);
      if (displayMatch) {
        // Return the symbol part in the case the published files use
        return normalizeGeneSymbol(displayMatch[1]);
      }

      // Check if it's an HGNC ID with prefix
      if (query.startsWith('HGNC:')) {
        const hgncId = query.substring(5);
        // Mapped symbols already carry the canonical case from the index
        return hgncToSymbolMap.value[hgncId] || query;
      }

      // Check if it's a numeric HGNC ID
      if (/^\d+$/.test(query)) {
        return hgncToSymbolMap.value[query] || query;
      }

      // Otherwise treat it as a gene symbol in the published, case-sensitive case
      return normalizeGeneSymbol(query);
    };

    // Perform search
    const search = () => {
      const input = searchQuery.value || submittableText.value;
      if (!input) return;

      try {
        const symbol = getGeneSymbolFromInput(input);
        if (symbol) {
          logService.info(`Navigating to gene: ${symbol}`);
          router.push({ name: 'GeneView', params: { symbol } });
        }
      } catch (err) {
        logService.error('Error performing search:', err);
        error.value = new Error('An error occurred while searching');
      }
    };

    // Initialize on component mount
    onMounted(loadIndices);

    return {
      searchQuery,
      search,
      autocompleteItems,
      filteredItems,
      isLoading,
      error,
      onTextInput,
      onClear,
    };
  },
};
</script>
