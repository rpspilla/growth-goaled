/**
 * Decision Impact (Rally Beta, Dec 2026): a compact card under Rally's answer when the founder faces a
 * consequential decision. It shows what's at stake (upside if right, downside if wrong), how comparable
 * companies approach it, Rally's take, and how to improve the guidance: one to three things the founder
 * could share to get sharper advice (Dec 1, 2026: replaces a low/medium/high confidence rating).
 *
 * The model proposes the card; this module decides what is shown. The rules enforced here in code,
 * not just asked of the model:
 * - a comparison is "sourced" only when it points at a record Rally was actually given this turn
 *   (a CRO intelligence record id, or a compensation data source); anything else is "directional";
 * - a directional comparison never carries statistics (percentages, "x in 10"): it's dropped instead;
 * - an estimate of value at stake is shown only with the assumptions behind it;
 * - the same decision isn't shown again in a conversation unless the assessment materially changed.
 */

/** What's stored on the answer (conversation_messages.impact) and rendered by DecisionImpactCard. */
export type DecisionImpact = {
  decision: string;
  stake: {
    /** false: the impact can't yet be reliably estimated; `missing` says what would make it estimable. */
    estimable: boolean;
    upside: string | null;
    downside: string | null;
    assumptions: string[];
    missing: string | null;
  };
  /** null: no reliable comparison to show. */
  peers: { observation: string; basis: "sourced" | "directional"; source: string | null } | null;
  take: string;
  /** How to improve this guidance: 1–3 things the founder could share. Cards stored before Dec 1, 2026 may lack it. */
  improve: string[];
};

/** The model's proposal, as in lib/ai/chat's output schema (snake_case). */
export type ImpactProposal = {
  decision: string;
  value_at_stake: { estimable: boolean; upside: string; downside: string; assumptions: string[]; missing: string };
  comparables: { observation: string; basis: "sourced" | "directional"; source_id: string };
  rallys_take: string;
  how_to_improve: string[];
};

/** What Rally was given this turn that a comparison may cite. */
export type ImpactSources = {
  /** CRO intelligence record id → a display label ("Title · CRO name"). */
  records: Map<string, string>;
  /** Compensation data source names, exactly as given (e.g. "Carta (2026)"). */
  compensation: string[];
};

const clip = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** A statistic presented as research: "62%", "3 in 10", "7 out of 10", "two-thirds of". */
const STATISTIC = /\d\s*%|\d+\s*(?:in|out of)\s*\d+|\b(?:half|two-thirds|three-quarters|a third|a quarter) of\b/i;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Turns the model's proposal into what's shown, or null when nothing should be. `shown` is the
 * impacts already displayed in this conversation (oldest first).
 */
export function impactFrom(p: ImpactProposal | null | undefined, sources: ImpactSources, shown: DecisionImpact[] = []): DecisionImpact | null {
  if (!p) return null;
  const decision = clip(p.decision, 200);
  const take = clip(p.rallys_take, 400);
  if (!decision || !take) return null;

  // Value at stake: an estimate only stands with its assumptions; otherwise say it can't be estimated yet.
  const v = p.value_at_stake;
  const assumptions = v.assumptions.map((a) => clip(a, 200)).filter(Boolean).slice(0, 4);
  const upside = clip(v.upside, 200);
  const downside = clip(v.downside, 200);
  const estimable = v.estimable && assumptions.length > 0 && Boolean(upside || downside);
  const stake: DecisionImpact["stake"] = estimable
    ? { estimable: true, upside: upside || null, downside: downside || null, assumptions, missing: null }
    : { estimable: false, upside: null, downside: null, assumptions: [], missing: clip(v.missing, 200) || null };

  // Comparables: sourced only when the cited source was really given; directional never carries statistics.
  const c = p.comparables;
  const observation = clip(c.observation, 300);
  const id = c.source_id.trim();
  const source = c.basis === "sourced" ? (sources.records.get(id) ?? (sources.compensation.includes(id) ? id : null)) : null;
  const peers: DecisionImpact["peers"] = !observation
    ? null
    : source
      ? { observation, basis: "sourced", source }
      : STATISTIC.test(observation)
        ? null
        : { observation, basis: "directional", source: null };

  // How to improve the guidance: at most three things to share, no duplicates.
  const improve = p.how_to_improve
    .map((x) => clip(x, 200))
    .filter((x, i, all) => x && all.findIndex((y) => norm(y) === norm(x)) === i)
    .slice(0, 3);

  const impact: DecisionImpact = { decision, stake, peers, take, improve };
  return repeats(impact, shown) ? null : impact;
}

/** The same decision, shown before, with nothing material changed (stakes or take). */
export function repeats(impact: DecisionImpact, shown: DecisionImpact[]): boolean {
  const prev = [...shown].reverse().find((s) => norm(s.decision) === norm(impact.decision));
  if (!prev) return false;
  return (
    prev.stake.estimable === impact.stake.estimable &&
    norm(prev.stake.upside ?? "") === norm(impact.stake.upside ?? "") &&
    norm(prev.stake.downside ?? "") === norm(impact.stake.downside ?? "") &&
    norm(prev.take) === norm(impact.take)
  );
}

/** For the model: the decisions already shown in this conversation, so it doesn't repeat them. */
export function shownLine(shown: DecisionImpact[]): string {
  if (!shown.length) return "";
  const list = shown.map((s) => `"${s.decision}" (${s.stake.estimable ? `upside ${s.stake.upside ?? "n/a"}; downside ${s.stake.downside ?? "n/a"}` : "not estimable yet"}; take: ${s.take})`);
  return `DECISION IMPACT ALREADY SHOWN in this conversation: ${list.join("; ")}. Don't give decision_impact for these again unless new information materially changes the stakes or the take.`;
}
