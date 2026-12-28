import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, shallowMount, flushPromises } from '@vue/test-utils';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import GeneSearch from '@/components/GeneSearch.vue';

const { push, fetchIndices } = vi.hoisted(() => ({
  push: vi.fn(),
  fetchIndices: vi.fn(),
}));
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/api/geneApi', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchGeneSearchIndices: fetchIndices,
}));
const render = () =>
  shallowMount(GeneSearch, {
    global: {
      stubs: {
        VAutocomplete: true,
        VAlert: true,
        VBtn: true,
        RouterLink: true,
      },
    },
  });

describe('Gene search', () => {
  beforeEach(() => {
    push.mockReset();
    fetchIndices.mockResolvedValue({
      hgncToSymbolMap: { 9008: 'PKD1', 28337: 'C9orf72' },
      combinedItems: [
        { symbol: 'PKD1', hgncId: 9008, display: 'PKD1 (HGNC:9008)' },
        { symbol: 'PKD2', hgncId: 9009, display: 'PKD2 (HGNC:9009)' },
        { symbol: 'CEP290', hgncId: 29021, display: 'Centrosomal protein 290' },
        { symbol: 'C9orf72', hgncId: 28337, display: 'C9orf72 (HGNC:28337)' },
        {},
      ],
      symbolsIndex: ['PKD1', 'PKD2', 'CEP290', 'C9orf72'],
      hgncIndex: ['9008', '9009', '29021', '28337'],
    });
  });
  it('submits a typed symbol without requiring selection from the remote index', async () => {
    const wrapper = shallowMount(GeneSearch, {
      global: {
        stubs: {
          VAutocomplete: true,
          VAlert: true,
          VBtn: true,
          RouterLink: true,
        },
      },
    });
    await flushPromises();
    wrapper.vm.onTextInput('pkd1');
    wrapper.vm.search();
    expect(push).toHaveBeenCalledWith({
      name: 'GeneView',
      params: { symbol: 'PKD1' },
    });
    wrapper.unmount();
  });
  it.each([
    ['HGNC:9008', 'PKD1'],
    ['9008', 'PKD1'],
    ['PKD1 (HGNC:9008)', 'PKD1'],
    [{ symbol: 'PKD2' }, 'PKD2'],
    ['HGNC:99999', 'HGNC:99999'],
    ['99999', '99999'],
  ])('resolves selected or entered %j to %s', async (input, symbol) => {
    const wrapper = render();
    await flushPromises();
    wrapper.vm.searchQuery = input;
    await wrapper.find('form').trigger('submit');
    expect(push).toHaveBeenCalledWith({ name: 'GeneView', params: { symbol } });
    wrapper.unmount();
  });
  it.each([
    ['c9orf72', 'C9orf72'],
    ['C9ORF72', 'C9orf72'],
    ['C9orf72', 'C9orf72'],
    ['28337', 'C9orf72'],
    ['HGNC:28337', 'C9orf72'],
    ['C9orf72 (HGNC:28337)', 'C9orf72'],
  ])(
    'navigates to the case-sensitive gene page for %j',
    async (input, symbol) => {
      const wrapper = render();
      await flushPromises();
      wrapper.vm.searchQuery = input;
      await wrapper.find('form').trigger('submit');
      expect(push).toHaveBeenCalledWith({
        name: 'GeneView',
        params: { symbol },
      });
      wrapper.unmount();
    },
  );
  describe('suggestion ranking', () => {
    // Shapes taken from the live index: A1BG is HGNC:5, so its identifier is a
    // substring of almost every query, and several symbols contain a shorter
    // symbol that users actually search for.
    const rankingItems = [
      { symbol: 'A1BG', hgncId: 5, display: 'A1BG (HGNC:5)' },
      { symbol: 'ACADS', hgncId: 90, display: 'ACADS (HGNC:90)' },
      { symbol: 'C3', hgncId: 1318, display: 'C3 (HGNC:1318)' },
      { symbol: 'C3AR1', hgncId: 1319, display: 'C3AR1 (HGNC:1319)' },
      { symbol: 'COL4A5', hgncId: 2207, display: 'COL4A5 (HGNC:2207)' },
      { symbol: 'COL4A6', hgncId: 2208, display: 'COL4A6 (HGNC:2208)' },
      { symbol: 'PKD1', hgncId: 9008, display: 'PKD1 (HGNC:9008)' },
      { symbol: 'PKD1L1', hgncId: 18053, display: 'PKD1L1 (HGNC:18053)' },
      { symbol: 'TTC3', hgncId: 12393, display: 'TTC3 (HGNC:12393)' },
    ];
    const mountRanked = async () => {
      fetchIndices.mockResolvedValue({
        hgncToSymbolMap: Object.fromEntries(
          rankingItems.map((item) => [String(item.hgncId), item.symbol]),
        ),
        combinedItems: rankingItems,
        symbolsIndex: rankingItems.map((item) => item.symbol),
        hgncIndex: rankingItems.map((item) => String(item.hgncId)),
      });
      const wrapper = render();
      await flushPromises();
      return wrapper;
    };

    it.each([
      ['COL4A5', 'COL4A5'],
      ['col4a5', 'COL4A5'],
      ['C3', 'C3'],
      ['PKD1', 'PKD1'],
      ['9008', 'PKD1'],
      ['HGNC:9008', 'PKD1'],
      ['1318', 'C3'],
      ['18053', 'PKD1L1'],
    ])('offers the exact match for %j first', async (query, symbol) => {
      const wrapper = await mountRanked();
      wrapper.vm.onTextInput(query);
      expect(wrapper.vm.filteredItems[0]?.symbol).toBe(symbol);
      wrapper.unmount();
    });

    it('does not match a gene because its identifier is a substring of the query', async () => {
      const wrapper = await mountRanked();
      wrapper.vm.onTextInput('COL4A5');
      const symbols = wrapper.vm.filteredItems.map((item) => item.symbol);
      expect(symbols).not.toContain('A1BG');
      expect(symbols).toEqual(['COL4A5']);
      // 'ACADS' is HGNC:90, a substring of '9008'
      wrapper.vm.onTextInput('9008');
      expect(wrapper.vm.filteredItems.map((item) => item.symbol)).toEqual([
        'PKD1',
      ]);
      wrapper.unmount();
    });

    it('orders prefix matches ahead of inner substring matches', async () => {
      const wrapper = await mountRanked();
      wrapper.vm.onTextInput('C3');
      expect(wrapper.vm.filteredItems.map((item) => item.symbol)).toEqual([
        'C3',
        'C3AR1',
        'TTC3',
      ]);
      wrapper.unmount();
    });

    it('caps the suggestion list at ten entries', async () => {
      fetchIndices.mockResolvedValue({
        hgncToSymbolMap: {},
        combinedItems: Array.from({ length: 40 }, (_unused, index) => ({
          symbol: `GENE${index}`,
          hgncId: index + 1,
          display: `GENE${index} (HGNC:${index + 1})`,
        })),
        symbolsIndex: [],
        hgncIndex: [],
      });
      const wrapper = render();
      await flushPromises();
      wrapper.vm.onTextInput('gene');
      expect(wrapper.vm.filteredItems).toHaveLength(10);
      wrapper.unmount();
    });
  });
  it('filters suggestions by symbol, identifier and display name', async () => {
    const wrapper = render();
    await flushPromises();
    expect(wrapper.vm.filteredItems).toEqual([]);
    for (const query of ['pkd1', '9008', 'HGNC:9008']) {
      wrapper.vm.onTextInput(query);
      expect(wrapper.vm.filteredItems.map((item) => item.symbol)).toContain(
        'PKD1',
      );
    }
    wrapper.vm.onTextInput('centrosomal');
    expect(wrapper.vm.filteredItems.map((item) => item.symbol)).toEqual([
      'CEP290',
    ]);
    wrapper.vm.onTextInput('no match');
    expect(wrapper.vm.filteredItems).toEqual([]);
    wrapper.unmount();
  });
  it('does not navigate from an empty search and keeps manual lookup usable after index failure', async () => {
    fetchIndices.mockRejectedValueOnce(new Error('Index unavailable'));
    const wrapper = render();
    await flushPromises();
    expect(wrapper.vm.isLoading).toBe(false);
    expect(wrapper.vm.error.message).toBe('Index unavailable');
    await wrapper.find('form').trigger('submit');
    expect(push).not.toHaveBeenCalled();
    wrapper.vm.onTextInput('PKD1');
    await wrapper.find('form').trigger('submit');
    expect(push).toHaveBeenCalledWith({
      name: 'GeneView',
      params: { symbol: 'PKD1' },
    });
    wrapper.unmount();
  });
  describe('with the real autocomplete', () => {
    const mountLive = async () => {
      const wrapper = mount(GeneSearch, {
        global: {
          plugins: [createVuetify({ components })],
          stubs: { RouterLink: true },
        },
      });
      await flushPromises();
      return wrapper;
    };

    // These drive the real input and the real clear control rather than
    // emitting VAutocomplete's own events by hand. Hand-emitted events encode
    // one version's emit ordering: under Vuetify 3 typing left the model empty
    // and a bare click:clear was enough, while Vuetify 4 commits the typed text
    // to the model, so a synthetic click:clear left it behind and the search
    // still submitted. Driving the DOM tests the behaviour instead.
    it('submits typed text after the field loses focus', async () => {
      const wrapper = await mountLive();
      const input = wrapper.find('#gene-search-input');
      await input.setValue('PKD1');
      await input.trigger('blur');
      await flushPromises();
      await wrapper.find('form').trigger('submit');
      expect(push).toHaveBeenCalledWith({
        name: 'GeneView',
        params: { symbol: 'PKD1' },
      });
      wrapper.unmount();
    });

    it('does not submit text the user cleared', async () => {
      const wrapper = await mountLive();
      await wrapper.find('#gene-search-input').setValue('PKD1');
      await flushPromises();
      // The clear affordance is a role=button v-icon, not a <button>.
      const clearControl = wrapper.find('.v-field__clearable .v-icon');
      expect(clearControl.exists()).toBe(true);
      await clearControl.trigger('click');
      await flushPromises();
      await wrapper.find('form').trigger('submit');
      expect(push).not.toHaveBeenCalled();
      wrapper.unmount();
    });
  });
  it('aborts the index download when it is unmounted', () => {
    fetchIndices.mockReturnValueOnce(new Promise(() => {}));
    const wrapper = render();
    const { signal } = fetchIndices.mock.lastCall[0];
    expect(signal.aborted).toBe(false);
    wrapper.unmount();
    expect(signal.aborted).toBe(true);
  });
  it('reports a synchronous navigation failure', async () => {
    push.mockImplementationOnce(() => {
      throw new Error('Navigation unavailable');
    });
    const wrapper = render();
    await flushPromises();
    wrapper.vm.searchQuery = 'PKD1';
    await wrapper.find('form').trigger('submit');
    expect(wrapper.vm.error.message).toMatch(/searching/);
    wrapper.unmount();
  });
});
