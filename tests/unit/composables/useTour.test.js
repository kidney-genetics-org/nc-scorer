import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import useTour from '@/composables/useTour';
import { useSettingsStore } from '@/stores/settingsStore';

const { driver } = vi.hoisted(() => ({
  driver: vi.fn((config) => {
    const instance = {
      config,
      isRunning: false,
      getConfig: () => config,
      setSteps: vi.fn((steps) => {
        config.steps = steps;
      }),
      drive: vi.fn(() => {
        instance.isRunning = true;
      }),
      // driver.js only reports a teardown while it is running, and names the
      // reason ('done' when the last step was finished).
      destroy: vi.fn((reason) => {
        if (!instance.isRunning) return;
        instance.isRunning = false;
        config.onDestroyed?.(undefined, undefined, { reason });
      }),
      moveNext: vi.fn(),
      movePrevious: vi.fn(),
    };
    return instance;
  }),
}));
vi.mock('driver.js', () => ({ driver }));

const mountTour = (pinia = createPinia()) =>
  mount(
    { setup: useTour, template: '<div />' },
    { global: { plugins: [pinia] } },
  );

const stepIds = (wrapper) =>
  wrapper.vm.tour.getConfig().steps.map((step) => step.data.id);

describe('On-demand tour', () => {
  beforeEach(() => {
    driver.mockClear();
    localStorage.clear();
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });
  it('only creates the tour when requested', async () => {
    const wrapper = mountTour();
    expect(driver).not.toHaveBeenCalled();
    await wrapper.vm.startTour();
    expect(driver).toHaveBeenCalledTimes(1);
    expect(wrapper.vm.tour.drive).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
  it('includes only steps whose page targets exist and refreshes them after navigation', async () => {
    document.body.innerHTML =
      '<div class="v-tabs"></div><input id="scoring-variant-input"><input id="inheritance-pattern-select"><input id="segregation-probability-input"><form class="scoring-search-card"><button type="submit"></button></form><div class="combined-score-card"></div><div class="gene-card"></div><div class="variant-card"></div><div class="inheritance-card"></div>';
    const wrapper = mountTour();
    await wrapper.vm.startTour();
    expect(stepIds(wrapper)).toEqual(
      expect.arrayContaining([
        'search-tabs',
        'variant-input',
        'inheritance-pattern',
        'segregation-probability',
        'search-button',
        'combined-score',
        'gene-card',
        'variant-card',
        'inheritance-card',
      ]),
    );
    document.body.innerHTML = '';
    await wrapper.vm.startTour();
    expect(stepIds(wrapper)).not.toContain('variant-input');
    expect(stepIds(wrapper)).not.toContain('combined-score');
    expect(driver).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
  it('opens on a centred welcome step that offers skipping instead of going back', async () => {
    const wrapper = mountTour();
    await wrapper.vm.startTour();
    const [welcome] = wrapper.vm.tour.getConfig().steps;
    expect(welcome.data.id).toBe('welcome');
    expect(welcome.element).toBeUndefined();
    expect(welcome.popover.showButtons).toEqual(['close', 'next']);
    expect(welcome.popover.title).toContain('Welcome to NC-Scorer');
    wrapper.unmount();
  });
  it('persists cancellation and completion and allows an explicit restart', async () => {
    const pinia = createPinia();
    const wrapper = mountTour(pinia);
    const settings = useSettingsStore(pinia);
    expect(wrapper.vm.shouldShowTour()).toBe(true);
    wrapper.vm.cancelTour();
    wrapper.vm.completeTour();
    expect(settings.tourStatus).toBe('new');
    await wrapper.vm.startTour();
    expect(wrapper.vm.isTourActive).toBe(true);
    wrapper.vm.cancelTour();
    expect(settings.tourStatus).toBe('skipped');
    expect(wrapper.vm.isTourActive).toBe(false);
    expect(wrapper.vm.shouldShowTour()).toBe(false);
    await wrapper.vm.startTour();
    wrapper.vm.completeTour();
    expect(settings.tourStatus).toBe('completed');
    wrapper.vm.restartTour();
    await flushPromises();
    expect(settings.tourStatus).toBe('new');
    expect(wrapper.vm.isTourActive).toBe(true);
    wrapper.unmount();
    expect(settings.tourStatus).toBe('skipped');
  });
  it('separates finishing the last step from dismissing the tour', async () => {
    const pinia = createPinia();
    const wrapper = mountTour(pinia);
    const settings = useSettingsStore(pinia);
    await wrapper.vm.startTour();
    wrapper.vm.tour.destroy('done');
    expect(settings.tourStatus).toBe('completed');
    expect(wrapper.vm.isTourActive).toBe(false);
    await wrapper.vm.startTour();
    wrapper.vm.tour.destroy('escape');
    expect(settings.tourStatus).toBe('skipped');
    expect(wrapper.vm.isTourActive).toBe(false);
    wrapper.unmount();
  });
  it('does not create an overlay when its host unmounts while lazy initialization is pending', async () => {
    const wrapper = mountTour();
    const started = wrapper.vm.startTour();
    wrapper.unmount();
    await started;
    expect(driver).not.toHaveBeenCalled();
  });
});
