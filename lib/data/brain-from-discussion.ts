import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Company, CroIntelligence, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { BRAIN_TYPES, EXPERTISE, INTELLIGENCE_TYPES } from "@/lib/cro";
import { aiProblemForStaff, isAiConfigError } from "@/lib/ai/config";
import { BrainDraftError, draftBrainRecord, type BrainDraft } from "@/lib/ai/brain-draft";
import { croForUser } from "./cro";
import { getDiscussion } from "./discussions";

/**
 * Adding to the CRO Brain from an advisor's Rally discussion (Dec 17, 2026). The advisor reviews a
 * drafted, anonymised record and saves it under their own CRO profile. An admin's save validates it
 * (it trains Rally at once); another advisor's is submitted for a CRO or an admin to validate, as
 * with any record: nothing unvalidated reaches Rally's answers.
 */

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Actor = Pick<User, "id" | "role" | "name" | "email">;

const NO_PROFILE = "Adding to the CRO Brain needs a CRO profile linked to your login. Ask an admin to link one.";

/** Removes the company's name (and its name without a legal suffix) from text going into the shared library. */
export function scrubCompany(text: string, name: string): string {
  const variants = [...new Set([name.trim(), name.replace(/,?\s+(inc|llc|ltd|corp|co)\.?$/i, "").trim()])].filter((v) => v.length >= 3);
  return variants.reduce((t, v) => t.replace(new RegExp(`\\b${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "the company"), text);
}

const cleanList = (xs: string[], max: number) => [...new Set(xs.map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, max).map((x) => x.slice(0, 40));

async function answerIn(company: Pick<Company, "id">, discussionId: string, messageId: string) {
  const view = await getDiscussion(company, discussionId);
  if (!view) return null;
  const index = view.messages.findIndex((m) => m.id === messageId);
  if (index === -1 || view.messages[index]!.role !== "assistant") return null;
  return { view, index };
}

/** A draft record from the discussion up to this Rally answer. Nothing is saved. */
export async function draftFromDiscussion(user: Actor, company: Company, discussionId: string, messageId: string): Promise<Result<{ draft: BrainDraft }>> {
  if (!(await croForUser(user.id))) return { ok: false, error: NO_PROFILE };
  const found = await answerIn(company, discussionId, messageId);
  if (!found) return { ok: false, error: "That answer wasn't found." };
  const { view, index } = found;
  // The answer and what led to it: the last few turns, so the advisor's own decisions are in view.
  const turns = view.messages.slice(Math.max(0, index - 7), index + 1).map((m) => ({ role: m.role === "assistant" ? ("rally" as const) : ("advisor" as const), content: m.content.slice(0, 6000) }));
  try {
    const draft = await draftBrainRecord({
      advisor: user.name || user.email,
      company: { name: company.name, stage: company.stage, industry: company.industry },
      turns,
      sources: view.sources.map((s) => s.name),
    });
    const expertise = draft.expertise.map((e) => e.toLowerCase()).filter((e) => (EXPERTISE as readonly string[]).includes(e));
    return {
      ok: true,
      draft: {
        ...draft,
        title: scrubCompany(draft.title, company.name).slice(0, 200),
        content: scrubCompany(draft.content, company.name).slice(0, 8000),
        expertise: cleanList(expertise, 3),
        tags: cleanList(draft.tags.map((t) => scrubCompany(t, company.name)), 6),
      },
    };
  } catch (err) {
    if (!(err instanceof BrainDraftError)) console.error("[brain] Draft failed", err);
    return { ok: false, error: err instanceof BrainDraftError ? err.message : isAiConfigError(err) ? aiProblemForStaff(err) : "Rally couldn't draft the record just now. Try again, or write it yourself." };
  }
}

export type BrainSaveInput = { type: string; title: string; content: string; expertise: string[]; tags: string[] };

/** Saves the reviewed record under the advisor's CRO profile, linked to the answer it came from. */
export async function saveFromDiscussion(user: Actor, company: Company, discussionId: string, messageId: string, input: BrainSaveInput): Promise<Result<{ id: string; status: CroIntelligence["status"] }>> {
  const mine = await croForUser(user.id);
  if (!mine) return { ok: false, error: NO_PROFILE };
  const found = await answerIn(company, discussionId, messageId);
  if (!found) return { ok: false, error: "That answer wasn't found." };
  if (!(BRAIN_TYPES as readonly string[]).includes(input.type) || !(input.type in INTELLIGENCE_TYPES)) return { ok: false, error: "Pick the record type." };
  const title = scrubCompany(input.title.trim(), company.name).slice(0, 200);
  const content = scrubCompany(input.content.trim(), company.name).slice(0, 8000);
  if (!title) return { ok: false, error: "Give it a title." };
  if (content.length < 20) return { ok: false, error: "Write the guidance itself (a few sentences at least)." };
  const [already] = await db
    .select({ id: schema.croIntelligence.id })
    .from(schema.croIntelligence)
    .where(and(eq(schema.croIntelligence.fromDiscussionMessageId, messageId), eq(schema.croIntelligence.primaryCroId, mine.id)))
    .limit(1);
  if (already) return { ok: false, error: "This answer is already in your CRO Brain. Edit it in the intelligence library." };

  // An admin's review here is the validation; anyone else's record waits for a CRO or an admin.
  const status: CroIntelligence["status"] = user.role === "admin" ? "validated" : "submitted";
  const now = new Date();
  const [rec] = await db
    .insert(schema.croIntelligence)
    .values({
      type: input.type as CroIntelligence["type"],
      category: "From advisor discussions",
      title,
      content,
      tags: cleanList(input.tags, 6),
      expertise: cleanList(input.expertise, 3).filter((e) => (EXPERTISE as readonly string[]).includes(e)),
      stages: company.stage ? [company.stage] : [],
      industries: company.industry ? [company.industry] : [],
      primaryCroId: mine.id,
      classification: "individual",
      source: "Advisor discussion in Rally",
      status,
      evidence: "experience",
      ...(status === "validated" ? { validatedBy: user.id, validatedAt: now, reviewedAt: now } : {}),
      fromDiscussionMessageId: messageId,
      createdBy: user.id,
    })
    .returning({ id: schema.croIntelligence.id });
  await db.insert(schema.croIntelligenceContributors).values({ recordId: rec!.id, croId: mine.id, stance: "author" });
  await track("cro_brain_added_from_discussion", { userId: user.id, companyId: company.id, props: { type: input.type, status } });
  return { ok: true, id: rec!.id, status };
}

/** Which of these discussion answers are already in the CRO Brain, as which record. */
export async function brainRecordsFor(messageIds: string[]): Promise<Map<string, { id: string; status: CroIntelligence["status"]; title: string }>> {
  if (!messageIds.length) return new Map();
  const rows = await db
    .select({ id: schema.croIntelligence.id, status: schema.croIntelligence.status, title: schema.croIntelligence.title, from: schema.croIntelligence.fromDiscussionMessageId })
    .from(schema.croIntelligence)
    .where(and(isNotNull(schema.croIntelligence.fromDiscussionMessageId), inArray(schema.croIntelligence.fromDiscussionMessageId, messageIds)));
  return new Map(rows.map((r) => [r.from!, { id: r.id, status: r.status, title: r.title }]));
}
