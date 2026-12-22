// src/composables/useTour.js
import { shallowRef, ref, onUnmounted } from 'vue';
import { useSettingsStore } from '@/stores/settingsStore';

const SKIP_LABEL = 'Skip Tour';
const POPOVER_CLASS = 'nc-tour-popover';

/**
 * Declarative description of the guided tour.
 *
 * `element` is a CSS selector for the highlighted target; a step without one is
 * shown centred on the screen. Steps marked `optional` are only included when
 * their target is present, so page-specific steps never point at nothing.
 */
const TOUR_STEPS = [
  {
    id: 'welcome',
    title: 'Welcome to NC-Scorer!',
    description:
      '<p>This quick tour will guide you through the main features of the application to help you get started.</p>',
  },
  {
    id: 'app-logo',
    element: '.app-logo',
    side: 'bottom',
    title: 'NC-Scorer Logo',
    description:
      '<p>Click on the logo to navigate to the home page from anywhere in the application.</p>',
  },
  {
    id: 'menu-items',
    element: '.header-actions',
    side: 'bottom',
    title: 'Navigation Menu',
    description:
      '<p>These menu items help you navigate through different sections of the application:</p><ul><li>Genes - Browse all gene scores</li><li>Batch - Process multiple variants</li><li>Docs - View documentation</li></ul>',
  },
  {
    id: 'cache-toggle',
    element: '.header-actions',
    side: 'bottom',
    title: 'API Cache Toggle',
    description:
      '<p>Toggle API caching on/off with this button.</p><p>When enabled, repeated API calls use cached data for faster performance. When disabled, fresh data is fetched from the API each time.</p>',
  },
  {
    id: 'theme-toggle',
    element: '.theme-toggle',
    side: 'bottom',
    title: 'Theme Toggle',
    description:
      '<p>You can switch between light and dark themes by clicking this button.</p>',
  },
  {
    id: 'search-tabs',
    element: '.v-tabs',
    side: 'bottom',
    optional: true,
    title: 'Search Options',
    description:
      '<p>NC-Scorer provides several ways to search:</p><ul><li><strong>Scoring Search</strong>: Find and score genetic variants</li><li><strong>Variant Search</strong>: Look up specific variants</li><li><strong>Gene Search</strong>: Explore genes of interest</li></ul>',
  },
  {
    id: 'variant-input',
    element: '#scoring-variant-input',
    side: 'bottom',
    optional: true,
    title: 'Enter a Variant',
    description:
      '<p>Type a variant in either VCF or HGVS format here.</p><p>Example: <code>NM_033380.3:c.1871G>A</code></p>',
  },
  {
    id: 'inheritance-pattern',
    element: '#inheritance-pattern-select',
    side: 'bottom',
    optional: true,
    title: 'Inheritance Pattern',
    description:
      '<p>Select the inheritance pattern for your variant (e.g., Denovo, Dominant, Recessive).</p><p>This affects how the variant is scored.</p>',
  },
  {
    id: 'segregation-probability',
    element: '#segregation-probability-input',
    side: 'bottom',
    optional: true,
    title: 'Segregation p-value',
    description:
      '<p>For family studies, enter the segregation p-value (0-1). A lower value means stronger evidence that the variant co-segregates with disease.</p><p>This field only appears for inheritance patterns that use segregation evidence.</p>',
  },
  {
    id: 'search-button',
    element: '.scoring-search-card button[type="submit"]',
    side: 'bottom',
    optional: true,
    title: 'Start Your Search',
    description:
      "<p>Once you've entered your variant details, click Calculate score to analyze and score the variant.</p>",
  },
  {
    id: 'combined-score',
    element: '.combined-score-card',
    side: 'bottom',
    optional: true,
    title: 'Nephro Candidate Score (NCS)',
    description:
      '<p>This is the final combined score for your variant. It ranges from 0-10, with higher scores indicating variants of greater interest.</p><p>The score is calculated based on gene relevance, variant impact, and inheritance pattern.</p>',
  },
  {
    id: 'gene-card',
    element: '.gene-card',
    side: 'left',
    optional: true,
    title: 'Gene Details',
    description:
      '<p>This card shows information about the gene containing your variant.</p><p>The <strong>Nephro Candidate Gene Score</strong> is a key component of the final NCS score.</p>',
  },
  {
    id: 'variant-card',
    element: '.variant-card',
    side: 'right',
    optional: true,
    title: 'Variant Details',
    description:
      '<p>This card displays annotations and frequency data for your variant.</p><p>The <strong>Nephro Variant Score</strong> is another key component of the final NCS score.</p>',
  },
  {
    id: 'inheritance-card',
    element: '.inheritance-card',
    side: 'left',
    optional: true,
    title: 'Inheritance Parameters',
    description:
      '<p>This card shows your selected inheritance pattern and segregation p-value.</p><p>The <strong>Inheritance Score</strong> is the third key component of the final NCS score.</p>',
  },
  {
    id: 'footer-links',
    element: '.v-footer',
    side: 'top',
    title: 'Additional Resources',
    description:
      '<p>Find more information in these links:</p><ul><li>GitHub repository for the source code</li><li>Documentation for detailed usage guides</li><li>License information</li></ul>',
  },
];

export default function useTour() {
  const tour = shallowRef(null);
  let disposed = false;
  let pendingStart = null;
  // Status requested by cancelTour()/completeTour()/unmount, consumed by the
  // onDestroyed hook so a programmatic end is not misread as a user dismissal.
  let requestedStatus = null;
  const isTourActive = ref(false);
  const settingsStore = useSettingsStore(); // Instantiate the store

  // Helper function now reads from the store
  const shouldShowTour = () => {
    return settingsStore.tourStatus === 'new';
  };
  // Helper function to check if an element exists in the DOM
  const elementExists = (selector) => {
    return document.querySelector(selector) !== null;
  };

  // Steps matching the page as it looks right now
  const buildTourSteps = () =>
    TOUR_STEPS.filter(
      (step) => !step.optional || elementExists(step.element),
    ).map((step, index) => ({
      element: step.element,
      data: { id: step.id },
      popover: {
        title: step.title,
        description: step.description,
        side: step.side,
        align: 'center',
        // The first step has nothing to go back to, so offer skip and next
        // instead of a dead "Back" button.
        showButtons: index === 0 ? ['close', 'next'] : undefined,
      },
    }));

  const settleTour = (status) => {
    isTourActive.value = false;
    settingsStore.setTourStatus(status); // Use store action
  };

  // driver.js reports why it tore down: 'done' means the user reached the end,
  // every other reason ('close', 'escape', 'overlay') is a dismissal.
  const handleDestroyed = (reason) => {
    const status =
      requestedStatus ?? (reason === 'done' ? 'completed' : 'skipped');
    requestedStatus = null;
    settleTour(status);
  };

  // End the tour from code with an explicit status
  const endTour = (status) => {
    if (!tour.value) return;
    requestedStatus = status;
    try {
      tour.value.destroy();
    } finally {
      const unconsumed = requestedStatus;
      requestedStatus = null;
      // destroy() is a no-op while the tour is not running, so record the
      // status here when the hook did not fire.
      if (unconsumed) settleTour(unconsumed);
    }
  };

  // Initialize the driver.js tour; the library and its CSS stay out of the
  // initial bundle until the tour is actually requested.
  const initTour = async () => {
    const [{ driver }] = await Promise.all([
      import('driver.js'),
      import('driver.js/dist/driver.css'),
      import('@/assets/css/tour-custom.css'),
    ]);
    if (disposed) return;
    // Create new tour instance if it doesn't exist
    if (!tour.value) {
      tour.value = driver({
        popoverClass: POPOVER_CLASS,
        nextBtnText: 'Next',
        prevBtnText: 'Back',
        doneBtnText: 'Finish Tour',
        closeBtnLabel: SKIP_LABEL,
        onPopoverRender: (popover) => {
          // The close control is an icon by default; label it like the old
          // "Skip Tour" button so the intent is readable, not just an X.
          popover.closeButton.textContent = SKIP_LABEL;
        },
        onDestroyed: (_element, _step, opts) => handleDestroyed(opts?.reason),
      });
    }
  };

  // Start the tour
  const startTour = async () => {
    pendingStart ||= initTour().finally(() => {
      pendingStart = null;
    });
    await pendingStart;
    if (!disposed && tour.value) {
      // Re-build the steps so they match the current page
      tour.value.setSteps(buildTourSteps());
      isTourActive.value = true;
      tour.value.drive();
    }
  };

  // Cancel the tour
  const cancelTour = () => {
    endTour('skipped');
  };

  // Complete the tour
  const completeTour = () => {
    endTour('completed');
  };

  // Restart the tour manually (for use in settings)
  const restartTour = () => {
    settingsStore.resetTour(); // Use the store action
    startTour();
  };

  // Clean up on component unmount
  onUnmounted(() => {
    disposed = true;
    if (tour.value) {
      endTour('skipped');
      tour.value = null;
    }
  });

  return {
    tour,
    isTourActive,
    startTour,
    cancelTour,
    completeTour,
    shouldShowTour,
    restartTour,
  };
}
