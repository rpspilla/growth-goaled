import { FUNDING_STAGES } from "@/lib/intake";

/**
 * The portfolio overview's columns, left to right, and how an inline edit to each is read.
 * Pure: the server action (lib/data/portfolio-fields.ts) saves what these return.
 */

export const PORTFOLIO_FIELDS = ["stage", "arr", "growth", "funding", "engagementType", "equity", "gpContact", "nextStep"] as const;
export type PortfolioField = (typeof PORTFOLIO_FIELDS)[number];
export const isPortfolioField = (v: unknown): v is PortfolioField => typeof v === "string" && (PORTFOLIO_FIELDS as readonly string[]).includes(v);

export const STAGE_OPTIONS = FUNDING_STAGES;

export const ENGAGEMENT_TYPES = { advisory: "Advisory", fractional: "Fractional", project: "Project" } as const;
export type EngagementType = keyof typeof ENGAGEMENT_TYPES;
export const isEngagementType = (v: unknown): v is EngagementType => typeof v === "string" && v in ENGAGEMENT_TYPES;

export type EquityUnit = "shares" | "percent";
export type Equity = { value: number; unit: EquityUnit };

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** A plain number with an optional k / M / B suffix ("1.2M", "850,000", "$4.2m"). */
export function parseAmount(raw: string): number | null {
  const m = raw
    .replace(/[$,\s]/g, "")
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)(k|m|mm|b|bn)?$/);
  if (!m) return null;
  const scale = m[2] === "k" ? 1e3 : m[2] === "m" || m[2] === "mm" ? 1e6 : m[2] === "b" || m[2] === "bn" ? 1e9 : 1;
  const v = Number(m[1]) * scale;
  return Number.isFinite(v) ? v : null;
}

/** "5%" or "2.5 percent" → a percent; "120,000", "120k shares" → a share count. Empty → null (cleared). */
export function parseEquity(raw: string): Parsed<Equity | null> {
  const text = raw.trim().toLowerCase();
  if (!text) return { ok: true, value: null };
  const isPercent = /%|percent|pct/.test(text);
  const n = parseAmount(text.replace(/%|percent|pct|shares?|sh\b/g, ""));
  if (n === null) return { ok: false, error: "Enter a share count (e.g. 120,000) or a percent (e.g. 2.5%)." };
  if (isPercent) {
    if (n > 100) return { ok: false, error: "A percent can't be more than 100." };
    return { ok: true, value: { value: n, unit: "percent" } };
  }
  if (!Number.isInteger(n)) return { ok: false, error: "A share count is a whole number. For a percent, add %." };
  return { ok: true, value: { value: n, unit: "shares" } };
}

export function formatEquity(e: { value: number | null; unit: EquityUnit | null }): string | null {
  if (e.value == null || !e.unit) return null;
  if (e.unit === "percent") return `${+e.value.toFixed(4)}%`;
  return `${Math.round(e.value).toLocaleString("en-US")} shares`;
}

/** YoY growth as a percent, e.g. "72" or "72%". Negative growth is allowed. */
export function parseGrowth(raw: string): Parsed<number> {
  const m = raw.replace(/[%\s]/g, "").match(/^([-+]?\d+(?:\.\d+)?)$/);
  if (!m) return { ok: false, error: "Enter the growth as a percent, e.g. 72." };
  const v = Number(m[1]);
  if (v > 1000 || v < -100) return { ok: false, error: "That percentage looks out of range." };
  return { ok: true, value: v };
}

/** Short free text (GP contact, next step). Empty → null. */
export function parseText(raw: string, max: number): Parsed<string | null> {
  const t = raw.trim();
  if (t.length > max) return { ok: false, error: `Keep this under ${max} characters.` };
  return { ok: true, value: t || null };
}
