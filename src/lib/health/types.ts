/** Health: meals with macros, workouts, weight, supplements, and daily targets. */

export interface Macros {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
}

export interface FoodEntry extends Macros {
  id: string;
  /** e.g. "Chicken breast, grilled". */
  name: string;
  /** e.g. "200 g" or "1 cup". */
  amount: string | null;
  meal: "breakfast" | "lunch" | "dinner" | "snack" | null;
  /** Where the macros came from: "you", "label", "USDA FoodData Central", "estimate". */
  source: string | null;
  at: number;
}

export interface Workout {
  id: string;
  /** e.g. "Push day", "Run". */
  name: string;
  minutes: number | null;
  /** Free text: sets x reps x weight, distance, pace, RPE. */
  details: string | null;
  at: number;
}

export interface Supplement {
  id: string;
  name: string;
  dose: string | null;
  /** e.g. "morning", "with dinner". */
  timing: string | null;
}

export interface Day {
  food: FoodEntry[];
  workouts: Workout[];
  /** Supplement ids taken that day. */
  taken: string[];
  weight: number | null;
  notes: string | null;
}

export type Targets = Macros;

export interface HealthData {
  targets: Targets;
  /** Unit for weight, e.g. "lb". */
  weightUnit: string;
  supplements: Supplement[];
  /** By local date, YYYY-MM-DD. */
  days: Record<string, Day>;
}

export interface DaySummary {
  date: string;
  totals: Macros;
  workouts: number;
  weight: number | null;
}

export interface HealthState {
  today: string;
  date: string;
  day: Day;
  totals: Macros;
  targets: Targets;
  weightUnit: string;
  supplements: Supplement[];
  /** Last 7 days, oldest first. */
  week: DaySummary[];
}

export const MACRO_KEYS = ["calories", "protein", "carbs", "fat", "fiber"] as const;
export type MacroKey = (typeof MACRO_KEYS)[number];
