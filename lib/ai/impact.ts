import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { e2eEnabled } from "@/lib/e2e";
import { shownLine, type DecisionImpact, type ImpactProposal } from "@/lib/decision-impact";
import { contextBlock, type ChatInput } from "./chat";
import { AI_MODEL, anthropic } from "./config";

/**
 * Decision Impact (lib/decision-impact): its own small call, run alongside the chat turn. It's kept
 * out of the chat turn's output format on purpose: adding it there made that format too large for
 * structured outputs (Dec 1, 2026: every turn failed with "compiled grammar is too large"). Separate,
 * a failure here can never stop the founder getting an answer; the card is just left out.
 */
const impactOutputSchema = z.object({
  impact: z
    .object({
      decision: z.string(),
      value_at_stake: z.object({ estimable: z.boolean(), upside: z.string(), downside: z.string(), assumptions: z.array(z.string()), missing: z.string() }),
      comparables: z.object({ observation: z.string(), basis: z.enum(["sourced", "directional"]), source_id: z.string() }),
      rallys_take: z.string(),
      how_to_improve: z.array(z.string()),
    })
    .nullable(),
});

const SYSTEM = `You are Rally (by Growth Goaled), an experienced CRO advising founders of Seed and Series A B2B SaaS companies. Another part of Rally writes the reply to the founder's latest message. Your only job: decide whether that message puts a consequential business decision in front of the founder and, if so, fill in the Decision Impact card (impact); otherwise impact is null.

Numbers: only use figures that appear in COMPANY CONTEXT or that the founder states in this conversation. Never invent company figures, benchmarks or statistics.

The card's fields:
- Give it only when the founder faces a consequential business decision with material implications: e.g. when to hire the first salesperson or VP Sales, changing ICP or target market, sales comp structure, raising or cutting prices, investing in a new acquisition channel, expanding the sales team, addressing churn, whether they're ready to raise, growth vs cash efficiency. impact null for routine, tactical or informational questions, and while you still don't know what the decision is. Most turns get null.
- The card sits under Rally's reply (written separately) and supplements it; keep every field short and scannable.
- decision: the decision as one plain question to the founder ("Should you hire your first AE now or keep founder-led sales?").
- value_at_stake: upside = what getting it right is worth, downside = what getting it wrong costs, as ranges, never false precision ("$250K–$500K incremental ARR in 12 months", "6–9 months of runway", "2–3 quarters of lost pipeline"). Use time, runway, CAC efficiency or retention when money isn't defensible. Build every number from COMPANY CONTEXT figures or what the founder said (ARR, stage, team size, cash, ACV, business model), and list the key assumptions behind it in assumptions (each one short; required for any estimate). Never invent a figure to fill the card: if there isn't enough to estimate, set estimable false, leave upside and downside empty, and say in missing what would make it estimable ("ACV and current win rate").
- comparables: one or two sentences on how comparable companies (same stage, model, revenue, team size) approach this decision. basis "sourced" only when it rests on a CRO INTELLIGENCE record or COMPENSATION DATA you were given this turn: put the record's id (or the compensation source name exactly as given) in source_id. Otherwise basis "directional", source_id "", and no percentages, counts or survey-style statistics: describe the common pattern qualitatively ("Most seed-stage SaaS teams prove a repeatable founder-led motion before hiring a sales leader").
- rallys_take: one specific, actionable recommendation for this company (what to do, and when or on what trigger), not generic advice.
- how_to_improve: one to three specific things the founder could share to get better guidance on this decision, most valuable first, each a short phrase naming the data or answer and why it helps ("Win rate on your last 20 deals: shows whether a new AE could close at your rate"). Only things not already in COMPANY CONTEXT or this conversation; when the impact isn't estimable, start with what would make it estimable.
- Don't give it again for a decision already shown in this conversation unless new information materially changes the stakes or your take.`;

export type ImpactInput = ChatInput & { impactsShown: DecisionImpact[] };

/** The Decision Impact proposal for the founder's latest message (the last entry of history), or null. */
export async function impactTurn(input: ImpactInput): Promise<ImpactProposal | null> {
  if (e2eEnabled()) return fakeImpact(input);
  const messages: Anthropic.Beta.BetaMessageParam[] = input.history.map((t, i) => {
    const text = t.role === "advisor" ? `ADVISOR${t.author ? ` (${t.author})` : ""}:\n${t.content}` : t.content;
    return { role: t.role === "assistant" ? "assistant" : "user", content: i === 0 ? `${contextBlock(input)}\n\nFOUNDER:\n${text}` : text };
  });
  const last = messages.at(-1);
  if (input.impactsShown.length && last && typeof last.content === "string") last.content += `\n\n${shownLine(input.impactsShown)}`;
  const response = await anthropic().beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    cache_control: { type: "ephemeral" },
    output_config: { effort: "low", format: betaZodOutputFormat(impactOutputSchema) },
    messages,
  });
  if (response.stop_reason !== "end_turn") return null;
  return impactOutputSchema.safeParse(response.parsed_output).data?.impact ?? null;
}

/** End-to-end test stand-in: no card on the first turn, then a card for the conversation's question. */
export function fakeImpact(input: ImpactInput): ImpactProposal | null {
  if (input.history.filter((t) => t.role === "user").length < 2) return null;
  return {
    decision: `Test mode: ${input.topic.starter}`,
    value_at_stake: { estimable: true, upside: "Test mode: $100K–$200K incremental ARR", downside: "Test mode: $60K–$90K in hiring costs", assumptions: ["Test mode assumption: deal size as stated"], missing: "" },
    comparables: { observation: "Test mode: many seed-stage teams fix conversion before adding headcount.", basis: "directional", source_id: "" },
    rallys_take: "Test mode take: fix conversion this quarter, then hire.",
    how_to_improve: ["Test mode: win rate on your last 20 deals", "Test mode: current quota per rep"],
  };
}
