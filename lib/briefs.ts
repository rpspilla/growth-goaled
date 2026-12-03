import { z } from "zod";
import { formatMetric, type MetricKey } from "@/lib/metrics";
import { PRIMARY_METRICS, slotOf, type PrimaryKey } from "@/lib/primary-metrics";

/**
 * The Advisor Brief (Dec 3, 2026): what the advisor needs after every Rally conversation and every
 * uploaded call, in four short sections, plus the metric updates heard in it. Pure: the shape the
 * model returns, the checks run on it in code, and the shape stored on advisor_briefs.content.
 *
 * Nothing here changes company data. Proposed metric updates stay in the brief until the advisor
 * confirms, edits or dismisses each one; only a confirmation creates an accepted data point.
 */

/** Metrics a brief may propose, each tied to one of the three primary metrics. Revenue and ARR stay apart. */
export const BRIEF_METRICS = ["arr", "revenue", "arr_growth", "mom_growth", "nrr", "grr"] as const satisfies readonly MetricKey[];
export type BriefMetric = (typeof BRIEF_METRICS)[number];

export const LEARNED_KINDS = ["goal", "challenge", "priority", "decision", "risk", "fact"] as const;
export const HELP_KINDS = ["strategy", "introduction", "decision", "execution"] as const;

export const HELP_LABEL: Record<(typeof HELP_KINDS)[number], string> = {
  strategy: "Strategic guidance",
  introduction: "Introduction",
  decision: "Help with a decision",
  execution: "Support execution",
};
export const KIND_LABEL: Record<(typeof LEARNED_KINDS)[number], string> = {
  goal: "Goal",
  challenge: "Challenge",
  priority: "Priority",
  decision: "Decision",
  risk: "Risk",
  fact: "Update",
};

const at = z.string().regex(/^\d{1,2}:\d{2}(:\d{2})?$/).nullable().describe("Where in the recording, as mm:ss or h:mm:ss; null for a written conversation");
const quote = z.string().max(400).nullable().describe("The founder's words this comes from, copied exactly from the source; null if none");

/** What the model returns. */
export const briefOutputSchema = z.object({
  summary: z.string().max(600).describe("Two or three sentences: what this interaction was about and where it left things"),
  learned: z
    .array(z.object({ kind: z.enum(LEARNED_KINDS), text: z.string().max(300), quote, at }))
    .max(6)
    .describe("New, relevant information about the company, founder, business or priorities. Not things already known"),
  clarify: z.array(z.object({ text: z.string().max(300) })).max(5).describe("Missing information, conflicting figures or assumptions to confirm"),
  opportunities: z
    .array(z.object({ title: z.string().max(120), detail: z.string().max(400), help: z.enum(HELP_KINDS) }))
    .max(4)
    .describe("Specific places the advisor could help"),
  nextSteps: z
    .array(z.object({ text: z.string().max(200), owner: z.enum(["advisor", "founder"]), dueInDays: z.number().int().min(1).max(90).nullable() }))
    .max(5)
    .describe("Short, actionable follow-ups"),
  metricUpdates: z
    .array(
      z.object({
        metric: z.enum(BRIEF_METRICS),
        value: z.number().describe("In dollars for arr/revenue (1.2M → 1200000); in percent for growth and retention (94% → 94)"),
        period: z.string().max(40).nullable().describe("The period the value applies to as said, e.g. 'Oct 2026', 'Q3 2026', 'FY2026'; null if not said"),
        definition: z.string().max(200).nullable().describe("How the founder defined it, if they did (e.g. 'MRR × 12', 'gross, excluding services')"),
        quote: z.string().max(400).describe("The exact words the figure comes from, copied from the source"),
        at,
        basis: z.enum(["stated", "inferred"]).describe("stated: the founder said this figure; inferred: worked out from what they said"),
      }),
    )
    .max(6)
    .describe("Only Revenue, Revenue Growth and Retention figures actually mentioned. Empty when none were"),
});
export type BriefOutput = z.infer<typeof briefOutputSchema>;

export type ItemState = "open" | "confirmed" | "dismissed" | "added";

export type LearnedItem = BriefOutput["learned"][number] & { id: string; state: ItemState };
export type ClarifyItem = BriefOutput["clarify"][number] & { id: string; state: ItemState };
export type OpportunityItem = BriefOutput["opportunities"][number] & { id: string; state: ItemState; commitmentId?: string };
export type NextStepItem = BriefOutput["nextSteps"][number] & { id: string; state: ItemState; commitmentId?: string };
export type MetricUpdateItem = BriefOutput["metricUpdates"][number] & { id: string; slot: PrimaryKey; state: ItemState; dataPointId?: string };

export type BriefContent = {
  summary: string;
  learned: LearnedItem[];
  clarify: ClarifyItem[];
  opportunities: OpportunityItem[];
  nextSteps: NextStepItem[];
  metricUpdates: MetricUpdateItem[];
  /** Figures the model proposed that failed the checks in code (kept so the advisor can see why). */
  setAside: { metric: string; value: number; reason: string }[];
};

export const SECTIONS = ["learned", "clarify", "opportunities", "nextSteps", "metricUpdates"] as const;
export type Section = (typeof SECTIONS)[number];

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9$%.' ]+/g, " ").replace(/\s+/g, " ").trim();

/** The quote really is in the source (whitespace, case and punctuation aside). Short quotes must match whole; long ones by their opening. */
export function quoteFound(source: string, q: string): boolean {
  const n = norm(q);
  if (n.length < 4) return false;
  const hay = norm(source);
  return hay.includes(n.length > 80 ? n.slice(0, 80) : n);
}

/** A value that can't be the metric (a percent retention of 4000, a negative ARR) is set aside, never shown as a proposal. */
export function implausible(metric: BriefMetric, value: number): string | null {
  if (!Number.isFinite(value)) return "Not a number.";
  switch (metric) {
    case "arr":
    case "revenue":
      return value <= 0 ? "Revenue must be above zero." : value > 5e9 ? "Too large for a Seed or Series A company; probably misread." : null;
    case "arr_growth":
    case "mom_growth":
      return value < -100 || value > 2000 ? "Growth outside -100% to 2000%; probably misread." : null;
    case "nrr":
      return value <= 0 || value > 300 ? "Net retention outside 0–300%; probably misread." : null;
    case "grr":
      return value <= 0 || value > 100 ? "Gross retention can't be above 100%." : null;
  }
}

/** Turns the model's answer into stored content: ids, open states, and every figure checked in code against the source. */
export function toContent(out: BriefOutput, source: string, newId: () => string): BriefContent {
  const setAside: BriefContent["setAside"] = [];
  const metricUpdates: MetricUpdateItem[] = [];
  for (const m of out.metricUpdates) {
    const bad = implausible(m.metric, m.value) ?? (quoteFound(source, m.quote) ? null : "The words it came from aren't in the transcript.");
    if (bad) setAside.push({ metric: m.metric, value: m.value, reason: bad });
    else metricUpdates.push({ ...m, id: newId(), slot: slotOf(m.metric)!, state: "open" });
  }
  // A learned item's quote is only kept when it's really in the source.
  const learned = out.learned.map((l) => ({ ...l, quote: l.quote && quoteFound(source, l.quote) ? l.quote : null, id: newId(), state: "open" as const }));
  return {
    summary: out.summary,
    learned,
    clarify: out.clarify.map((c) => ({ ...c, id: newId(), state: "open" })),
    opportunities: out.opportunities.map((o) => ({ ...o, id: newId(), state: "open" })),
    nextSteps: out.nextSteps.map((s) => ({ ...s, id: newId(), state: "open" })),
    metricUpdates,
    setAside,
  };
}

/** Items still waiting for the advisor in a brief. */
export function openCount(c: BriefContent | null | undefined): number {
  if (!c) return 0;
  return c.metricUpdates.filter((m) => m.state === "open").length + c.clarify.filter((x) => x.state === "open").length + c.opportunities.filter((x) => x.state === "open").length;
}

/** "ARR $1.2M (Oct 2026)", for a proposed update. */
export const describeUpdate = (m: Pick<MetricUpdateItem, "metric" | "value" | "period">) => `${PRIMARY_METRICS.find((p) => (p.metrics as readonly string[]).includes(m.metric))?.measuredAs[m.metric] ?? m.metric} ${formatMetric(m.metric, m.value)}${m.period ? ` (${m.period})` : ""}`;

/** Formats seconds as m:ss or h:mm:ss. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** A test-mode brief so pages can be checked without the model. */
export function fakeBriefOutput(source: string): BriefOutput {
  const arr = /\$?\s?(\d+(?:\.\d+)?)\s?(m|million)\b[^.\n]*\bARR\b/i.exec(source) ?? /\bARR\b[^.\n]*?\$?\s?(\d+(?:\.\d+)?)\s?(m|million)\b/i.exec(source);
  return {
    summary: "Test mode: the founder walked through the quarter and where they want help next.",
    learned: [
      { kind: "goal", text: "Wants to raise a Series A within 9 months.", quote: null, at: null },
      { kind: "challenge", text: "Pipeline from outbound has slowed since the summer.", quote: null, at: null },
    ],
    clarify: [{ text: "Is the revenue figure ARR or revenue recognised this quarter?" }],
    opportunities: [{ title: "Rebuild the outbound motion", detail: "Review the last 20 lost deals together and reset the outbound sequence.", help: "execution" }],
    nextSteps: [
      { text: "Send the founder the lost-deal review template", owner: "advisor", dueInDays: 3 },
      { text: "Share the Q3 pipeline export", owner: "founder", dueInDays: 7 },
    ],
    metricUpdates: arr ? [{ metric: "arr", value: Number(arr[1]) * 1_000_000, period: null, definition: null, quote: arr[0].trim(), at: null, basis: "stated" }] : [],
  };
}
