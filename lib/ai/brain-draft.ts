import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AI_MODEL, anthropic } from "./config";
import { e2eEnabled } from "@/lib/e2e";
import { BRAIN_TYPES, EXPERTISE } from "@/lib/cro";

export const brainDraftSchema = z.object({
  type: z.enum(BRAIN_TYPES),
  title: z.string(),
  content: z.string(),
  expertise: z.array(z.string()),
  tags: z.array(z.string()),
});
export type BrainDraft = z.infer<typeof brainDraftSchema>;

export type BrainDraftInput = {
  advisor: string;
  company: { name: string; stage: string | null; industry: string | null };
  /** The discussion up to and including the answer being added, oldest first. */
  turns: { role: "advisor" | "rally"; content: string }[];
  /** Names of the content dropped into the discussion. */
  sources: string[];
};

export class BrainDraftError extends Error {}

const SYSTEM = `You turn one point in a private discussion between a Growth Goaled advisor (a CRO) and Rally into one record for the CRO Brain: the library of CRO intelligence Rally draws on when advising every founder.

Write the record as the advisor's own reusable guidance, in their voice ("I…", or plain imperative), so another founder in a similar situation benefits:
- Capture the decision or perspective reached at the LAST Rally answer, and above all what the ADVISOR said, decided or corrected; the advisor's view wins over Rally's where they differ.
- Say when it applies (stage, situation, signals), what to do, why, and when it doesn't apply or what would change the call.
- Choose the type: decision_framework (how to choose between options), perspective (a stance or opinion), principle (a rule of thumb), lesson_learned (what happened and what to do differently), diagnostic_framework (how to find the real problem), scenario (a situation and the right response).
- Anonymise completely: no company, product, person or customer names, no URLs, and no exact confidential figures (say "about a third", "low single digits", "roughly $2M ARR" instead). Never mention that it came from a discussion or a document.
- Title: a short, specific statement of the guidance (under 100 characters).
- Content: 80 to 250 words, plain text, short paragraphs or "- " bullets.
- expertise: 1 to 3 from this list only: ${EXPERTISE.join(", ")}.
- tags: 2 to 5 short lowercase keywords.`;

/** Drafts a CRO Brain record from the discussion so far, for the advisor to review before it's saved. */
export async function draftBrainRecord(input: BrainDraftInput): Promise<BrainDraft> {
  if (e2eEnabled()) return fakeBrainDraft(input);
  const transcript = input.turns.map((t) => `${t.role === "advisor" ? `ADVISOR (${input.advisor})` : "RALLY"}:\n${t.content}`).join("\n\n---\n\n");
  const response = await anthropic().beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 3000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { effort: "low", format: betaZodOutputFormat(brainDraftSchema) },
    messages: [
      {
        role: "user",
        content: `COMPANY (do not name it in the record): ${input.company.name}; stage ${input.company.stage ?? "unknown"}; vertical ${input.company.industry ?? "unknown"}.\nCONTENT DISCUSSED (do not name it in the record): ${input.sources.join("; ") || "none"}\n\nDISCUSSION:\n${transcript}`,
      },
    ],
  });
  const parsed = brainDraftSchema.safeParse(response.parsed_output);
  if (response.stop_reason === "refusal" || !parsed.success) throw new BrainDraftError("Rally couldn't draft a record from this answer. Write it yourself, or try again.");
  return parsed.data;
}

export function fakeBrainDraft(input: BrainDraftInput): BrainDraft {
  const advisorSaid = [...input.turns].reverse().find((t) => t.role === "advisor")?.content ?? "";
  return {
    type: "decision_framework",
    title: `Test mode: ${advisorSaid}`.slice(0, 100),
    content: `Test mode record. ${input.company.name} said: ${advisorSaid}`,
    expertise: ["pricing", "not-a-real-area"],
    tags: ["test"],
  };
}
