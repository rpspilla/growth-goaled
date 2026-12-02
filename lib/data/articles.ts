import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { ActionPlanContent } from "@/lib/db/schema";
import { articlesOf, planReadings, type Article, type PlanReadings } from "@/lib/articles";
import { holdsView } from "@/lib/cro";
import { listCroProfiles, listIntelligence } from "./cro";

/**
 * Article links for founders (lib/articles): under each answer, the articles behind the records that
 * answer drew on; on a plan, the articles matching its milestones. Only validated records count, so a
 * record retired after the answer stops linking its article.
 */

/** For each answer (message id → the record ids it drew on), its articles, in the order the records were used. */
export async function articlesForAnswers(messages: { id: string; intelligenceIds: string[] | null }[]): Promise<Map<string, Article[]>> {
  const ids = [...new Set(messages.flatMap((m) => m.intelligenceIds ?? []))].filter((x) => /^[0-9a-f-]{36}$/.test(x));
  const out = new Map<string, Article[]>();
  if (!ids.length) return out;
  const rows = await db
    .select({ id: schema.croIntelligence.id, sourceUrl: schema.croIntelligence.sourceUrl, sourceTitle: schema.croIntelligence.sourceTitle, primaryCroName: schema.croProfiles.name })
    .from(schema.croIntelligence)
    .leftJoin(schema.croProfiles, eq(schema.croProfiles.id, schema.croIntelligence.primaryCroId))
    .where(and(inArray(schema.croIntelligence.id, ids), eq(schema.croIntelligence.status, "validated"), isNotNull(schema.croIntelligence.sourceUrl)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const m of messages) {
    const articles = articlesOf((m.intelligenceIds ?? []).flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])));
    if (articles.length) out.set(m.id, articles);
  }
  return out;
}

/**
 * Articles for a plan, from what its conversation may draw on: that CRO's records when the founder
 * talks to one CRO, otherwise the records of CROs in the Collective.
 */
export async function readingsForPlan(content: ActionPlanContent | null, conversationCroId: string | null): Promise<PlanReadings | null> {
  if (!content) return null;
  const validated = (await listIntelligence({ status: "validated" })).filter((r) => r.sourceUrl);
  if (!validated.length) return null;
  let eligible = validated;
  if (conversationCroId) eligible = validated.filter((r) => holdsView(r, conversationCroId) && r.modes.includes("individual"));
  else {
    const inCollective = new Set((await listCroProfiles({ published: true })).filter((p) => p.inCollective).map((p) => p.id));
    eligible = validated.filter((r) => r.primaryCroId && inCollective.has(r.primaryCroId) && r.modes.includes("collective"));
  }
  const readings = planReadings(content, eligible);
  return readings.further.length || Object.keys(readings.byStep).length ? readings : null;
}
