import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowMount, mount } from '@vue/test-utils';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import ScoringSearch from '@/components/ScoringSearch.vue';
import VariantSearch from '@/components/VariantSearch.vue';

const { push, route } = vi.hoisted(() => ({
  push: vi.fn(),
  route: { params: {}, query: {} },
}));
const mountForm = () =>
  shallowMount(ScoringSearch, {
    global: {
      stubs: {
        VTextField: true,
        VSelect: true,
        VAlert: true,
        VBtn: true,
        RouterLink: true,
      },
    },
  });
vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
  useRoute: () => route,
}));

describe('Scoring search submission', () => {
  it('uses edited field values when a researcher submits a compound assessment', async () => {
    const wrapper = mount(ScoringSearch, {
      global: {
        plugins: [createVuetify({ components })],
        stubs: { RouterLink: true },
      },
    });
    await wrapper.find('#scoring-variant-input').setValue('12-88101183-T-C');
    const selects = wrapper.findAllComponents(components.VSelect);
    selects[0].vm.$emit('update:modelValue', 'GRCh37');
    selects[1].vm.$emit(
      'update:modelValue',
      'Compound heterozygous (confirmed)',
    );
    await wrapper.vm.$nextTick();
    const fields = wrapper.findAllComponents(components.VTextField);
    const second = fields.find((field) =>
      field.props('label')?.includes('Second'),
    );
    await second.find('input').setValue('12-88077263-C-A');
    await wrapper.find('#segregation-probability-input').setValue('0.2');
    await wrapper.find('form').trigger('submit');
    expect(push).toHaveBeenCalledWith({
      name: 'ScoringView',
      params: { variantInput: '12-88101183-T-C' },
      query: {
        inheritance: 'Compound heterozygous (confirmed)',
        assembly: 'GRCh37',
        segregation: '0.2',
        variant2: '12-88077263-C-A',
      },
    });
    wrapper.unmount();
  });
  beforeEach(() => {
    push.mockClear();
    route.query = {};
  });
  it('allows missing segregation without shifting assembly into a positional field', () => {
    const wrapper = mountForm();
    wrapper.vm.variantInput = '1-55051215-G-GA';
    wrapper.vm.inheritance = 'Inherited dominant';
    wrapper.vm.segregation = '';
    wrapper.vm.assembly = 'GRCh37';
    wrapper.vm.searchScoring();
    expect(push).toHaveBeenCalledWith({
      name: 'ScoringView',
      params: { variantInput: '1-55051215-G-GA' },
      query: {
        inheritance: 'Inherited dominant',
        segregation: '',
        assembly: 'GRCh37',
      },
    });
    wrapper.unmount();
  });
  it('preserves suspected compound inheritance when editing an existing search', () => {
    route.query = {
      variant2: '12-88077263-C-A',
      inheritance: 'Compound heterozygous (suspected)',
    };
    const wrapper = mountForm();
    expect(wrapper.vm.inheritance).toBe('Compound heterozygous (suspected)');
    wrapper.unmount();
  });
  it('prefills a differently spelled inheritance label from a link', () => {
    route.query = { inheritance: 'homozygous recessive' };
    const wrapper = mountForm();
    expect(wrapper.vm.inheritance).toBe('Homozygous recessive');
    expect(wrapper.vm.error).toBe(null);
    wrapper.unmount();
  });
  it('says so when the inheritance label of an edited search is not recognised', () => {
    route.query = { inheritance: 'X-linked' };
    const wrapper = mountForm();
    expect(wrapper.vm.inheritance).toBe('Unknown');
    expect(wrapper.vm.error).toContain('"X-linked"');
    wrapper.unmount();
  });
  it('does not prefill an unprovided segregation probability as complete evidence', () => {
    const wrapper = mountForm();
    expect(wrapper.vm.segregation).toBe('');
    wrapper.unmount();
  });
  it.each([
    {
      first: '',
      second: '',
      inheritance: 'Inherited dominant',
      segregation: '',
    },
    {
      first: '1-55051215-G-GA',
      second: '',
      inheritance: 'Compound heterozygous (confirmed)',
      segregation: '',
    },
    {
      first: '1-55051215-G-GA',
      second: '',
      inheritance: 'Inherited dominant',
      segregation: '2',
    },
  ])(
    'blocks invalid input before navigating: %o',
    async ({ first, second, inheritance, segregation }) => {
      const wrapper = mountForm();
      Object.assign(wrapper.vm, {
        variantInput: first,
        variantInput2: second,
        inheritance,
        segregation,
      });
      await wrapper.find('form').trigger('submit');
      expect(push).not.toHaveBeenCalled();
      expect(wrapper.vm.error).toBeTruthy();
      wrapper.unmount();
    },
  );
  it('preserves both compound variants and entered segregation in named URL fields', async () => {
    const wrapper = mountForm();
    Object.assign(wrapper.vm, {
      variantInput: '12-88101183-T-C',
      variantInput2: '12-88077263-C-A',
      inheritance: 'Compound heterozygous (confirmed)',
      segregation: '0.5',
      assembly: 'GRCh38',
    });
    await wrapper.find('form').trigger('submit');
    expect(push).toHaveBeenCalledWith({
      name: 'ScoringView',
      params: { variantInput: '12-88101183-T-C' },
      query: {
        inheritance: 'Compound heterozygous (confirmed)',
        segregation: '0.5',
        assembly: 'GRCh38',
        variant2: '12-88077263-C-A',
      },
    });
    wrapper.unmount();
  });
  it('ignores a stale segregation value when the inheritance pattern does not use it', async () => {
    const wrapper = mountForm();
    Object.assign(wrapper.vm, {
      variantInput: '1-55051215-G-GA',
      inheritance: 'Denovo',
      segregation: '2',
    });
    await wrapper.find('form').trigger('submit');
    expect(push.mock.lastCall[0].query.segregation).toBe('');
    wrapper.unmount();
  });
  it('preselects GRCh37 for a lowercase assembly in the URL', () => {
    route.query = { assembly: 'grch37' };
    const wrapper = mountForm();
    expect(wrapper.vm.assembly).toBe('GRCh37');
    wrapper.unmount();
  });
  it('accepts segregation p-values finer than two decimals', () => {
    route.query = { inheritance: 'Inherited dominant' };
    const wrapper = mountForm();
    // Any numeric step makes the browser refuse p = 0.001 before submit runs.
    expect(
      wrapper.find('#segregation-probability-input').attributes('step'),
    ).toBe('any');
    wrapper.unmount();
  });
  it('normalizes query arrays when editing an assessment', () => {
    route.query = {
      variant2: ['12-88077263-C-A'],
      assembly: ['GRCh37'],
      segregation: ['0.3'],
    };
    const wrapper = mountForm();
    expect(wrapper.vm.assembly).toBe('GRCh37');
    expect(wrapper.vm.segregation).toBe('0.3');
    wrapper.unmount();
  });
});

describe('segregation evidence wording', () => {
  it('labels the segregation field as a p-value and states the direction', async () => {
    const wrapper = mount(ScoringSearch, {
      global: {
        plugins: [createVuetify({ components })],
        stubs: { RouterLink: true },
      },
    });
    wrapper
      .findAllComponents(components.VSelect)[1]
      .vm.$emit('update:modelValue', 'Inherited dominant');
    await wrapper.vm.$nextTick();
    const field = wrapper
      .findAllComponents(components.VTextField)
      .find((item) => item.props('id') === 'segregation-probability-input');
    expect(field.props('label')).toBe('Segregation p-value (optional)');
    expect(field.props('hint')).toContain(
      'Lower values mean stronger segregation evidence',
    );
    expect(field.props('hint')).not.toMatch(/probability/i);
    wrapper.unmount();
  });

  it('demonstrates real segregation evidence in the dominant examples', () => {
    const wrapper = mountForm();
    const dominant = wrapper.vm.examples.filter(
      (example) => example.to.query.inheritance === 'Inherited dominant',
    );
    expect(dominant).toHaveLength(2);
    expect(dominant.map((example) => example.to.query.segregation)).toEqual([
      '0.03',
      '0.001',
    ]);
    for (const example of dominant) {
      // A p-value of 0.95 demonstrates no segregation evidence at all.
      expect(Number(example.to.query.segregation)).toBeLessThanOrEqual(0.05);
      expect(example.detail).toContain('p =');
    }
    wrapper.unmount();
  });

  it('keeps the segregation query parameter name so saved links stay valid', async () => {
    const wrapper = mountForm();
    Object.assign(wrapper.vm, {
      variantInput: '1-55051215-G-GA',
      inheritance: 'Inherited dominant',
      segregation: '0.03',
    });
    await wrapper.find('form').trigger('submit');
    expect(push.mock.lastCall[0].query.segregation).toBe('0.03');
    wrapper.unmount();
  });
});

describe('variant lookup submission', () => {
  it('submits the variant and assembly chosen through the rendered controls', async () => {
    push.mockClear();
    const wrapper = mount(VariantSearch, {
      global: {
        plugins: [createVuetify({ components })],
        stubs: { RouterLink: true },
      },
    });
    await wrapper.find('#variant-search-input').setValue('16-2140953-G-A');
    wrapper
      .findComponent(components.VSelect)
      .vm.$emit('update:modelValue', 'GRCh37');
    await wrapper.find('form').trigger('submit');
    expect(push).toHaveBeenCalledWith({
      name: 'VariantView',
      params: { variantInput: '16-2140953-G-A', assembly: 'GRCh37' },
    });
    wrapper.unmount();
  });
  it('blocks empty input and submits a valid variant with the selected assembly', async () => {
    push.mockClear();
    const wrapper = shallowMount(VariantSearch, {
      global: {
        stubs: {
          VTextField: true,
          VSelect: true,
          VAlert: true,
          VBtn: true,
          RouterLink: true,
        },
      },
    });
    await wrapper.find('form').trigger('submit');
    expect(push).not.toHaveBeenCalled();
    expect(wrapper.vm.error).toBeTruthy();
    wrapper.vm.variantInput = '1-55051215-G-GA';
    wrapper.vm.assembly = 'GRCh37';
    await wrapper.find('form').trigger('submit');
    expect(wrapper.vm.error).toBe(null);
    expect(push).toHaveBeenCalledWith({
      name: 'VariantView',
      params: { variantInput: '1-55051215-G-GA', assembly: 'GRCh37' },
    });
    wrapper.unmount();
  });
});
