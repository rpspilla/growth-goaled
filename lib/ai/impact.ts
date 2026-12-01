import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { e2eEnabled } from "@/lib/e2e";
import { shownLine, type DecisionImpact, type ImpactProposal } from "@/lib/decision-impact";
import { contextBlock, type ChatInput } from "./chat";
import { AI_MODEL, anthropic } from "./config";

/**
 * Decision Impact (lib/decision-impact): the value at stake, in its own small call run alongside the chat turn. It's kept
 * out of the chat turn's output format on purpose: adding it there made that format too large for
 * structured outputs (Dec 1, 2026: every turn failed with "compiled grammar is too large"). Separate,
 * a failure here can never stop the founder getting an answer; the card is just left out.
 */
const impactOutputSchema = z.object({
  impact: z
    .object({ decision: z.string(), estimable: z.boolean(), upside: z.string(), downside: z.string(), assumptions: z.array(z.string()) })
    .nullable(),
});

const SYSTEM = `You are Rally (by Growth Goaled), an experienced CRO advising founders of Seed and Series A B2B SaaS companies. Another part of Rally writes the reply to the founder's latest message and keeps gathering what's needed. Your only job: when that message puts a consequential business decision in front of the founder, estimate the value at stake; otherwise impact is null.

When to give it: only for a consequential business decision with material implications, e.g. when to hire the first salesperson or VP Sales, changing ICP or target market, sales comp structure, raising or cutting prices, investing in a new acquisition channel, expanding the sales team, addressing churn, whether they're ready to raise, growth vs cash efficiency. impact null for routine, tactical or informational questions, and while the decision itself is still unclear. Most turns get null.

Fields:
- decision: the decision as one plain question ("Should you hire your first AE now or keep founder-led sales?").
- upside: what getting it right is worth; downside: what getting it wrong costs. Ranges, never false precision, one short line each ("$250K–$500K incremental ARR in 12 months", "$100K–$150K in hiring cost and 2 quarters of lost focus", "6–9 months of runway"). Use time, runway, CAC efficiency or retention when money isn't defensible.
- assumptions: the key assumptions behind the estimate (each short; at least one).
- estimable: false when COMPANY CONTEXT and the conversation don't yet give enough to estimate honestly; then leave upside and downside empty. Rally's reply asks for what's missing.

Numbers: build every figure from COMPANY CONTEXT or what the founder said in this conversation (ARR, stage, team size, cash, ACV, business model). Never invent a figure to fill the card, and never present an estimate as a historical result.`;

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
    estimable: true,
    upside: "Test mode: $100K–$200K incremental ARR",
    downside: "Test mode: $60K–$90K in hiring costs",
    assumptions: ["Test mode assumption: deal size as stated"],
  };
}
