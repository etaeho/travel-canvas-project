import { isMorningStay } from './plan';
import type { Category, CostBreakdown, Plan, PlanContext } from './types';

/**
 * Where the per-person cost goes. Adds up to plan.totals.costPerPerson.
 * A stay is counted once per night. Places without a price add 0 and are listed.
 */
export function costBreakdown(plan: Plan, ctx: PlanContext): CostBreakdown {
  const byId = new Map(ctx.places.map((p) => [p.id, p]));
  const byCategory: Record<Category, number> = {
    stay: 0,
    meal: 0,
    cafe: 0,
    sight: 0,
    activity: 0,
    bar: 0,
  };
  const unknown = new Set<string>();
  plan.days.forEach((day, d) =>
    day.items.forEach((item, i) => {
      if (isMorningStay(item, i, d)) return;
      const cost = byId.get(item.placeId)?.costPerPerson ?? null;
      if (cost === null) unknown.add(item.placeId);
      else byCategory[item.category] += cost;
    }),
  );
  const total = Object.values(byCategory).reduce((sum, n) => sum + n, 0);
  return {
    byCategory,
    unknownPlaceIds: [...unknown],
    total,
    totalForParty: total * ctx.request.party.count,
  };
}
