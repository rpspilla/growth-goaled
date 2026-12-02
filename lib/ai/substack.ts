import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { EXPERTISE, STAGES } from "@/lib/cro";
import { e2eEnabled } from "@/lib/e2e";
import type { SubstackPost } from "@/lib/substack";
import { AI_MODEL, anthropic } from "./config";

/**
 * Substack import (Dec 2, 2026): one of a CRO's own posts → the separate pieces of advisory knowledge in
 * it, as intelligence records attributed to them. Records, not whole articles, because Rally retrieves
 * by matching a founder's question to each record's title, tags and expertise: one focused idea per
 * record is what lets the right part of a post come up in the right conversation.
 */

export const EXTRACT_TYPES = ["principle", "decision_framework", "diagnostic_framework", "perspective", "lesson_learned", "case_study", "benchmark"] as const;
export type ExtractedRecord = {
  type: (typeof EXTRACT_TYPES)[number];
  title: string;
  content: string;
  tags: string[];
  expertise: string[];
  stages: string[];
  evidence: "opinion" | "experience" | "case_evidence" | "data";
};

const outputSchema = z.object({
  records: z.array(
    z.object({
      type: z.enum(EXTRACT_TYPES),
      title: z.string(),
      content: z.string(),
      tags: z.array(z.string()),
      expertise: z.array(z.string()),
      stages: z.array(z.string()),
      evidence: z.enum(["opinion", "experience", "case_evidence", "data"]),
    }),
  ),
});

const system = (croName: string) => `You turn a post that ${croName}, a Chief Revenue Officer, wrote on their Substack into knowledge records for Rally, an AI advisor that answers Seed and Series A B2B founders the way ${croName} would. Rally finds records by matching a founder's question to each record's title, tags and expertise, then reasons from the record's content. Your records decide whether ${croName}'s thinking comes up when a founder needs it.

Extract every distinct piece of advisory knowledge in the post: how ${croName} decides, diagnoses, prioritises or warns, with their reasoning.
- One idea per record, self-contained: a founder reading only that record understands what to do or how to decide, when it applies, and why. Fewer, richer records beat many thin ones; don't repeat an idea across records. Usually 1–5 records; up to 8 for a long, dense post.
- No records (an empty list) when the post has no advisory knowledge: announcements, event recaps without lessons, personal news, link roundups.
- title: the founder situation or question it answers, plainly, under 90 characters ("When to hire your first AE instead of a VP of Sales", "Telling a pipeline problem from a conversion problem").
- content: 80–350 words in ${croName}'s voice and terms (first person where the post uses it). Keep their specific thresholds, numbers, sequences, examples and caveats exactly as written. Use only what the post says: never add advice, numbers or examples of your own, and don't generalise beyond what they claim.
- type: decision_framework (how to choose between options), diagnostic_framework (how to tell what's wrong), perspective (their view or stance on a question), lesson_learned (what experience taught them), case_study (a specific company or situation and its outcome), benchmark (a figure or range they use as a bar), principle (a core belief that shapes much of their advice; at most one per post, only if the post states one).
- tags: 3–8 short lower-case phrases a founder would actually use when asking about this ("first ae", "vp of sales", "founder-led sales", "pipeline coverage", "pricing increase").
- expertise: from this list only: ${EXPERTISE.join(", ")}.
- stages: from ${STAGES.join(", ")} only when the post says which stage it applies to; otherwise empty.
- evidence: data (backed by numbers they measured or cite), case_evidence (from named or specific companies and what happened), experience (from what they've done or seen), opinion (their view, not tied to specific evidence).`;

const clean = (s: string, n: number) => s.trim().replace(/\s+\n/g, "\n").slice(0, n);

/** Records extracted from one post; checked and trimmed before they're saved. */
export async function extractFromPost(post: SubstackPost, croName: string): Promise<ExtractedRecord[]> {
  if (e2eEnabled()) return fakeExtract(post);
  const response = await anthropic().beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: system(croName),
    output_config: { effort: "medium", format: betaZodOutputFormat(outputSchema) },
    messages: [
      {
        role: "user",
        content: `POST: ${post.title}${post.subtitle ? `\nSUBTITLE: ${post.subtitle}` : ""}${post.date ? `\nPUBLISHED: ${post.date.slice(0, 10)}` : ""}${post.paid ? "\n(Paid post.)" : ""}\n\n${post.text}`,
      },
    ],
  });
  if (response.stop_reason !== "end_turn") throw new Error(`Extraction stopped early (${response.stop_reason})`);
  const parsed = outputSchema.parse(response.parsed_output);
  return tidy(parsed.records);
}

const EXPERTISE_SET = new Set<string>(EXPERTISE);
const STAGE_BY_LOWER = new Map(STAGES.map((s) => [s.toLowerCase(), s]));

/** Only known expertise and stages, no empty or duplicate tags, sane lengths, at most 8 records. */
export function tidy(records: ExtractedRecord[]): ExtractedRecord[] {
  return records
    .map((r) => ({
      ...r,
      title: clean(r.title, 200),
      content: clean(r.content, 8000),
      tags: [...new Set(r.tags.map((t) => t.trim().toLowerCase()).filter((t) => t && t.length <= 60))].slice(0, 10),
      expertise: [...new Set(r.expertise.map((e) => e.trim().toLowerCase()).filter((e) => EXPERTISE_SET.has(e)))],
      stages: [...new Set(r.stages.map((s) => STAGE_BY_LOWER.get(s.trim().toLowerCase())).filter((s): s is (typeof STAGES)[number] => Boolean(s)))],
    }))
    .filter((r) => r.title && r.content.length >= 40)
    .slice(0, 8);
}

/** Test stand-in: one record per post, two for long ones; none for "no-knowledge" posts. */
export function fakeExtract(post: SubstackPost): ExtractedRecord[] {
  if (/no-knowledge/.test(post.key)) return [];
  const base: ExtractedRecord = { type: "perspective", title: `Test mode: ${post.title}`, content: `Test mode record from "${post.title}". ${post.text.slice(0, 200)}`, tags: ["test mode", "first ae"], expertise: ["sales hiring"], stages: [], evidence: "experience" };
  return post.text.length > 2000 ? [base, { ...base, type: "decision_framework", title: `Test mode: deciding — ${post.title}` }] : [base];
}
