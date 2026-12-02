import type { Category, Place, Plan } from '@needed/core';
import { CATEGORY_LABEL, CATEGORY_ORDER } from './format';

export interface CostRow {
  category: Category;
  label: string;
  /** sum of the known costs, KRW per person */
  sum: number;
  /** names with a known cost */
  known: string[];
  /** names whose cost is not known */
  unknown: string[];
}

export interface CostView {
  rows: CostRow[];
  unknownCount: number;
  /** false when the rows do not add up to the plan's own total. Then only the plan's total is shown. */
  matchesPlan: boolean;
}

/**
 * Groups the plan's costs by category for display. The total itself always comes from plan.totals.
 * A stay shows at the end of one day and the start of the next. It is listed once.
 */
export function costView(plan: Plan, places: Place[]): CostView {
  const byId = new Map(places.map((p) => [p.id, p]));
  const rows = new Map<Category, CostRow>();
  const unknownSeen = new Set<string>();
  plan.days.forEach((day, d) =>
    day.items.forEach((item, i) => {
      if (item.category === 'stay' && i === 0 && d > 0) return;
      const row = rows.get(item.category) ?? {
        category: item.category,
        label: CATEGORY_LABEL[item.category],
        sum: 0,
        known: [],
        unknown: [],
      };
      const cost = byId.get(item.placeId)?.costPerPerson ?? null;
      if (cost === null) {
        // One place, one line: a stay of several nights is still one unknown.
        if (!unknownSeen.has(item.placeId)) row.unknown.push(item.name);
        unknownSeen.add(item.placeId);
      } else {
        row.sum += cost;
        row.known.push(item.name);
      }
      rows.set(item.category, row);
    }),
  );
  const list = CATEGORY_ORDER.flatMap((c) => rows.get(c) ?? []);
  return {
    rows: list,
    unknownCount: list.reduce((s, r) => s + r.unknown.length, 0),
    matchesPlan: list.reduce((s, r) => s + r.sum, 0) === plan.totals.costPerPerson,
  };
}

/** Legs whose time could not be calculated. The first stop of a day has no leg and is not counted. */
export function unknownLegCount(plan: Plan): number {
  return plan.days.reduce(
    (s, day) => s + day.items.filter((item, i) => i > 0 && item.legFromPrev === null).length,
    0,
  );
}

export interface BudgetLine {
  text: string;
  over: boolean;
}

/**
 * Compares the known costs with the budget. null when no budget was given.
 * While any cost is unknown it never says how much is left.
 */
export function budgetLine(
  total: number,
  budget: number | null,
  unknownCount: number,
  won: (n: number) => string,
): BudgetLine | null {
  if (budget === null) return null;
  if (total > budget) {
    const head = unknownCount > 0 ? '아는 값만으로도 ' : '';
    return { text: `${head}예산 ${won(budget)}을 ${won(total - budget)} 넘습니다.`, over: true };
  }
  if (unknownCount > 0) {
    return {
      text: `예산은 ${won(budget)}입니다. 값을 모르는 곳이 ${unknownCount}곳이라 남는 돈은 셈하지 못합니다.`,
      over: false,
    };
  }
  return { text: `예산 ${won(budget)} 중 ${won(budget - total)} 남습니다.`, over: false };
}
