import {
  mergePrefs,
  planTrip,
  swapItem,
  type Place,
  type Plan,
  type PlanContext,
  type Prefs,
  type TravelTable,
} from '@needed/core';
import type { Pin } from './conflicts';
import { buildRequest, type Draft } from './draft';
import type { AppliedSwap } from './session';

export interface Built {
  plan: Plan;
  ctx: PlanContext;
  /** swaps that are part of the plan */
  applied: AppliedSwap[];
  /** swaps that no longer fit the new plan and were left out */
  dropped: AppliedSwap[];
}

/**
 * Makes the plan from the answers, then takes the same alternatives again, in order.
 * A swap is taken again only when the planner still offers it for that place on that day.
 * All planning is done by @needed/core.
 * pins: 맞지 않는 꼭 갈 곳에 사용자가 고른 날. 지금 고른 곳의 것만 넘긴다.
 */
export function buildPlan(
  draft: Draft,
  prefs: Prefs,
  swaps: AppliedSwap[],
  places: Place[],
  travelTable?: TravelTable,
  pins: Pin[] = [],
): Built {
  const request = buildRequest(draft);
  const picked = new Set(draft.picks.map((p) => p.placeId));
  const pinned = pins.filter((p) => picked.has(p.placeId));
  if (pinned.length > 0) request.pinned = pinned;
  const effective = mergePrefs(prefs, draft.overrides).effective;
  const ctx: PlanContext = { request, prefs: effective, places, ...(travelTable ? { travelTable } : {}) };
  let plan = planTrip(request, effective, places, travelTable ? { travelTable } : undefined);
  const applied: AppliedSwap[] = [];
  const dropped: AppliedSwap[] = [];
  for (const swap of swaps) {
    const dayIndex = plan.days.findIndex((d) => d.date === swap.date);
    const itemIndex = plan.days[dayIndex]?.items.findIndex((i) => i.placeId === swap.fromPlaceId) ?? -1;
    const item = plan.days[dayIndex]?.items[itemIndex];
    const offered = item && !item.mine && !item.fixed && item.alternatives.some((a) => a.placeId === swap.toPlaceId);
    if (!offered) {
      dropped.push(swap);
      continue;
    }
    try {
      plan = swapItem(plan, dayIndex, itemIndex, swap.toPlaceId, ctx);
      applied.push(swap);
    } catch {
      dropped.push(swap);
    }
  }
  return { plan, ctx, applied, dropped };
}
