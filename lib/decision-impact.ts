/**
 * Decision Impact (Rally Beta, Dec 2026): when the founder faces a consequential decision, a small
 * card under Rally's answer shows the value at stake — what getting it right is worth and what getting
 * it wrong costs. Everything else (how comparable companies approach it, what to do, what Rally still
 * needs to know) stays in the conversation itself, which keeps gathering what's needed to get it right
 * (Dec 1, 2026: the card was cut down to the value at stake only).
 *
 * The model proposes; this module decides what's shown. Enforced in code, not just asked of the model:
 * - a card is shown only with a real estimate: an upside or downside, and the assumptions behind it
 *   (kept with the card for the record and for Rally's next turns, not displayed);
 * - when the stakes can't be estimated yet, there's no card;
 * - the same decision isn't shown again in a conversation unless the stakes changed.
 */

/** What's stored on the answer (conversation_messages.impact) and rendered by DecisionImpactCard. */
export type DecisionImpact = {
  decision: string;
  stake: { upside: string | null; downside: string | null; assumptions: string[] };
};

/** The model's proposal (lib/ai/impact's output, snake_case). */
export type ImpactProposal = {
  decision: string;
  estimable: boolean;
  upside: string;
  downside: string;
  assumptions: string[];
};

const clip = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Turns the model's proposal into what's shown, or null when nothing should be. `shown` is the
 * impacts already displayed in this conversation (oldest first).
 */
export function impactFrom(p: ImpactProposal | null | undefined, shown: DecisionImpact[] = []): DecisionImpact | null {
  if (!p || !p.estimable) return null;
  const decision = clip(p.decision, 200);
  const upside = clip(p.upside, 200);
  const downside = clip(p.downside, 200);
  const assumptions = p.assumptions.map((a) => clip(a, 200)).filter(Boolean).slice(0, 4);
  // An estimate only stands with its assumptions.
  if (!decision || !(upside || downside) || !assumptions.length) return null;
  const impact: DecisionImpact = { decision, stake: { upside: upside || null, downside: downside || null, assumptions } };
  return repeats(impact, shown) ? null : impact;
}

/** The same decision, shown before, with the same stakes. */
export function repeats(impact: DecisionImpact, shown: DecisionImpact[]): boolean {
  const prev = [...shown].reverse().find((s) => norm(s.decision) === norm(impact.decision));
  if (!prev) return false;
  return norm(prev.stake?.upside ?? "") === norm(impact.stake.upside ?? "") && norm(prev.stake?.downside ?? "") === norm(impact.stake.downside ?? "");
}

/** For the model: the decisions already shown in this conversation, so it doesn't repeat them. */
export function shownLine(shown: DecisionImpact[]): string {
  if (!shown.length) return "";
  const list = shown.map((s) => `"${s.decision}" (upside ${s.stake?.upside ?? "n/a"}; downside ${s.stake?.downside ?? "n/a"})`);
  return `VALUE AT STAKE ALREADY SHOWN in this conversation: ${list.join("; ")}. Don't estimate these again unless new information materially changes the stakes.`;
}
