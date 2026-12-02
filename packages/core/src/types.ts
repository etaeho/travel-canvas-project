export type Category = 'stay' | 'meal' | 'cafe' | 'sight' | 'activity' | 'bar';

/** Shared with the data team. Do not rename fields. */
export interface Place {
  id: string;
  name: string;
  category: Category;
  lat: number | null;
  lng: number | null;
  address: string | null;
  /** days: 0=Sun..6=Sat, times 'HH:MM' */
  hours: { days: number[]; open: string; close: string }[] | null;
  /** weekly closed days, 0=Sun..6=Sat */
  closedDays: number[];
  stayMinutes: number | null;
  /** KRW */
  costPerPerson: number | null;
  tags: string[];
  elderNote: string | null;
  verification: {
    status: 'verified' | 'partial' | 'unverified';
    checkedAt: string | null;
    sources: string[];
    notes: string | null;
  };
}

export interface Prefs {
  /** null = no limit this trip */
  maxWalkMin: number | null;
  /** null = no limit this trip */
  maxWaitMin: number | null;
  hasCar: boolean;
  likes: string[];
  mood: string[];
}

export type TravelMode = 'walk' | 'car';

export interface TravelEstimate {
  minutes: number;
  meters: number;
  mode: TravelMode;
  /** 'estimate' for a straight-line estimate, otherwise the travel table's source */
  source: string;
}

/**
 * Driving times from a route service. Keys are 'idA|idB'. A pair is stored once and read in
 * both directions.
 */
export interface TravelTable {
  source: string;
  minutes: Record<string, number>;
  meters?: Record<string, number>;
}

export interface PlanOptions {
  travelTable?: TravelTable;
}

export interface TripRequest {
  city: string;
  /** 'YYYY-MM-DD' */
  startDate: string;
  endDate: string;
  party: { count: number; withElder: boolean };
  budgetPerPerson: number | null;
  stayId: string | null;
  /** place ids */
  mustVisit: string[];
  fixed: { placeId: string; date: string; start: string; end: string }[];
  /** 'HH:MM'. The first day starts then. Default 09:30. */
  arriveAt?: string;
  /** 'HH:MM'. The last day must end by then. Default 20:30. */
  leaveBy?: string;
}

export interface Leg extends TravelEstimate {
  /** true only for a walking leg longer than the effective maxWalkMin */
  overLimit: boolean;
}

export interface Alternative {
  placeId: string;
  name: string;
  /** Korean, one line */
  reason: string;
  delta: {
    walkMinutes: number;
    driveMinutes: number;
    costPerPerson: number;
    /** true when that part could not be computed. The number is then not a real difference. */
    unknown: { travel: boolean; cost: boolean };
  };
}

export type ItemStatus = 'ok' | 'closed' | 'afterHours' | 'unverified';

export interface PlanItem {
  placeId: string;
  name: string;
  category: Category;
  /** 'HH:MM' */
  start: string;
  end: string;
  /** the user's must-visit (or the user's chosen stay) */
  mine: boolean;
  /** user-fixed time */
  fixed: boolean;
  legFromPrev: Leg | null;
  /**
   * closed: the place does not open that day. afterHours: it opens that day, but not at this time.
   */
  status: ItemStatus;
  alternatives: Alternative[];
}

/** How the day's order was chosen. Used by explainOrder. */
export interface OrderStats {
  /** walk + drive minutes of the chosen order */
  travelMinutes: number;
  walkMinutes: number;
  driveMinutes: number;
  /** travel minutes of the worst comparable order that was considered */
  worstTravelMinutes: number;
  /** number of orders evaluated */
  considered: number;
  method: 'exhaustive' | 'heuristic';
  /** a night-view place was moved to the evening, changing the order */
  nightMoved: boolean;
  /** ids of night-view places that day that still start before 17:00 */
  nightDaytime: string[];
}

export interface PlanDay {
  date: string;
  items: PlanItem[];
  order: OrderStats;
}

export interface Plan {
  days: PlanDay[];
  totals: {
    walkMinutes: number;
    driveMinutes: number;
    costPerPerson: number;
    /** legs whose time is a straight-line estimate, not a route-service value */
    estimatedLegs: number;
  };
  /** Korean, short */
  warnings: string[];
}

/** What swapItem needs to recalculate a plan. Pass the same values planTrip got. */
export interface PlanContext {
  request: TripRequest;
  prefs: Prefs;
  places: Place[];
  travelTable?: TravelTable;
}

export interface CostBreakdown {
  /** KRW per person. A stay is counted once per night. */
  byCategory: Record<Category, number>;
  /** places in the plan whose price is not known; they add 0 */
  unknownPlaceIds: string[];
  /** per person; equals plan.totals.costPerPerson */
  total: number;
  /** total x party.count */
  totalForParty: number;
}
