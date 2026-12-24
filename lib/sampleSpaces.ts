import type { SampleSpaceOption } from '@/components/StudioWorkspacePanel';

/**
 * Curated sample balcony/courtyard spaces and starter prompts.
 * Shown only inside the Technical Console so tech users can inspect,
 * copy prompts, or launch a sample directly in Studio Preview.
 */
export const SAMPLE_SPACES: SampleSpaceOption[] = [
  {
    id: 'balcony',
    label: 'Apartment Balcony',
    subtitle: 'Compact concrete railing & tiled floor',
    imagePath: '/images/sample_balcony_before_1796476649148.jpg',
    defaultPrompt:
      'Give this balcony a thick tropical look with hanging pots along the railing, plus a few clean minimalist stone-pot layouts, warm lanterns, and itemized costs.',
  },
  {
    id: 'courtyard',
    label: 'Urban Courtyard',
    subtitle: 'Partial shade stone patio wall',
    imagePath: '/images/sample_courtyard_before_1796476650586.jpg',
    defaultPrompt:
      'Show styles from a lush tropical wall with hanging ferns and terracotta planters to a clean architectural look with sleek pots, pebble borders, and full plant care.',
  },
];
