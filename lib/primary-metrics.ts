import { formatMetric, METRICS, type MetricKey } from "@/lib/metrics";
import { sameValue } from "@/lib/figures";

/**
 * The three primary metrics every portfolio company is read by (advisor workspace, Dec 3, 2026):
 * Revenue, Revenue Growth and Retention. Each is backed by stored metrics that keep their own
 * definition: Revenue can be ARR or revenue for a period, and they are never treated as the same
 * number. Pure: picks the current confirmed value, the history, and what's waiting for review.
 */

export const PRIMARY_METRICS = [
  { key: "revenue", label: "Revenue", metrics: ["arr", "revenue"], measuredAs: { arr: "ARR", revenue: "Revenue" } as Record<string, string> },
  { key: "revenue_growth", label: "Revenue Growth", metrics: ["arr_growth", "mom_growth"], measuredAs: { arr_growth: "ARR growth, year over year", mom_growth: "Revenue growth, month over month" } as Record<string, string> },
  { key: "retention", label: "Retention", metrics: ["nrr", "grr"], measuredAs: { nrr: "Net revenue retention", grr: "Gross revenue retention" } as Record<string, string> },
] as const satisfies readonly { key: string; label: string; metrics: readonly MetricKey[]; measuredAs: Record<string, string> }[];

export type PrimaryKey = (typeof PRIMARY_METRICS)[number]["key"];
export const PRIMARY_KEYS = PRIMARY_METRICS.map((p) => p.key) as PrimaryKey[];
export const ALL_PRIMARY_METRICS: MetricKey[] = PRIMARY_METRICS.flatMap((p) => [...p.metrics]);

export const slotOf = (metric: string): PrimaryKey | null => PRIMARY_METRICS.find((p) => (p.metrics as readonly string[]).includes(metric))?.key ?? null;
export const primaryDef = (key: PrimaryKey) => PRIMARY_METRICS.find((p) => p.key === key)!;
export const measuredAs = (metric: MetricKey) => PRIMARY_METRICS.find((p) => (p.metrics as readonly string[]).includes(metric))?.measuredAs[metric] ?? METRICS[metric].label;

/** One stored value of a primary metric, with where it came from. */
export type MetricValue = {
  id: string;
  metric: MetricKey;
  value: number;
  period: string | null;
  status: "proposed" | "accepted" | "rejected";
  origin: "manual" | "extracted" | "calculated";
  confidence: "high" | "medium" | "low";
  /** A filename, "Rally call: …", "Entered by …", "Company profile". */
  source: string;
  /** The words it was read from, and how it was worked out (method). */
  rawText: string | null;
  method: string | null;
  createdAt: Date;
  /** For an accepted value: when it was confirmed (the row's last update). */
  updatedAt: Date;
};

export type ReviewValue = MetricValue & {
  formatted: string;
  /** What it means against the confirmed value: a different figure for the same metric and period, a newer period, or nothing to compare with. */
  relation: "conflicts" | "matches" | "other_period" | "different_measure" | "first_value";
};

export type PrimarySlot = {
  key: PrimaryKey;
  label: string;
  current: (MetricValue & { formatted: string; measuredAs: string; definition: string }) | null;
  /** Earlier confirmed values, newest first. */
  history: (MetricValue & { formatted: string; measuredAs: string })[];
  /** Unconfirmed values (from files, calculations or the founder) waiting for the advisor. */
  toReview: ReviewValue[];
  /** Values set aside before (kept, never deleted). */
  dismissed: (MetricValue & { formatted: string; measuredAs: string })[];
};

const newestFirst = (a: MetricValue, b: MetricValue) => b.updatedAt.getTime() - a.updatedAt.getTime();

/**
 * The confirmed value is the one the advisor (or founder) confirmed most recently; nothing else
 * replaces it. Everything unconfirmed is listed for review and marked by how it relates to it.
 */
export function summarizeSlot(key: PrimaryKey, values: readonly MetricValue[]): PrimarySlot {
  const def = primaryDef(key);
  const mine = values.filter((v) => (def.metrics as readonly string[]).includes(v.metric));
  const accepted = mine.filter((v) => v.status === "accepted").sort(newestFirst);
  const fmt = <T extends MetricValue>(v: T) => ({ ...v, formatted: formatMetric(v.metric, v.value), measuredAs: def.measuredAs[v.metric] ?? METRICS[v.metric].label });
  const current = accepted[0] ? { ...fmt(accepted[0]), definition: METRICS[accepted[0].metric].definition } : null;
  const relation = (v: MetricValue): ReviewValue["relation"] => {
    if (!current) return "first_value";
    if (v.metric !== current.metric) return "different_measure";
    if ((v.period ?? "") !== (current.period ?? "") && v.period && current.period) return "other_period";
    return sameValue(v.value, current.value) ? "matches" : "conflicts";
  };
  return {
    key,
    label: def.label,
    current,
    history: accepted.slice(1).map(fmt),
    toReview: mine
      .filter((v) => v.status === "proposed")
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((v) => ({ ...v, formatted: formatMetric(v.metric, v.value), relation: relation(v) })),
    dismissed: mine.filter((v) => v.status === "rejected").sort(newestFirst).map(fmt),
  };
}

export const RELATION_LABEL: Record<ReviewValue["relation"], string> = {
  conflicts: "Differs from the confirmed value",
  matches: "Agrees with the confirmed value",
  other_period: "A different period",
  different_measure: "Measured differently",
  first_value: "No confirmed value yet",
};
