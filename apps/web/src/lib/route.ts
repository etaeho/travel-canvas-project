export type Screen = 'prefs' | 'trip' | 'picks' | 'plan';
const SCREENS: Screen[] = ['prefs', 'trip', 'picks', 'plan'];

/** '#plan' → 'plan'. Anything else → null. */
export function parseRoute(hash: string): Screen | null {
  const name = hash.replace(/^#\/?/, '');
  return SCREENS.find((s) => s === name) ?? null;
}

/**
 * The screen to show for an address.
 * No saved taste → the taste screen. The itinerary needs a made plan and answers that still hold.
 */
export function resolveScreen(
  wanted: Screen | null,
  state: { hasPrefs: boolean; planned: boolean; canPlan: boolean },
): Screen {
  if (!state.hasPrefs) return 'prefs';
  const planReady = state.planned && state.canPlan;
  if (wanted === null) return planReady ? 'plan' : 'trip';
  if (wanted === 'plan' && !planReady) return 'trip';
  return wanted;
}
