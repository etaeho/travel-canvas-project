import * as core from '@needed/core';
import type { Plan, PlanContext } from '@needed/core';

/**
 * Things the planning library is adding. Read loosely so the screen works before and after they land.
 */
const extra = core as unknown as {
  costBreakdown?: (plan: Plan, ctx: PlanContext) => { totalForParty?: unknown };
  DAY_START_DEFAULT?: unknown;
  DAY_END_DEFAULT?: unknown;
};

const time = (v: unknown, fallback: string): string => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : fallback);

/** When a day starts and ends if the person gives no time. */
export const DAY_START = time(extra.DAY_START_DEFAULT, '09:30');
export const DAY_END = time(extra.DAY_END_DEFAULT, '20:30');

/** The cost for the whole party, when the planner gives it. null otherwise. */
export function partyTotal(plan: Plan, ctx: PlanContext): number | null {
  try {
    const total = extra.costBreakdown?.(plan, ctx).totalForParty;
    return typeof total === 'number' && Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}
