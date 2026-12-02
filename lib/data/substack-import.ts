import "server-only";
import { and, eq, like } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { extractFromPost } from "@/lib/ai/substack";
import { linkTitleFor, postKeyOf, postsFromFeed, publicationOrigin, recordSourceKey, SubstackError, type SubstackPost } from "@/lib/substack";
import { croForUser, listCroProfiles } from "./cro";

/**
 * Importing a CRO's Substack posts (Dec 2, 2026): each post becomes the pieces of advisory knowledge in
 * it (lib/ai/substack), saved as intelligence records attributed to the CRO, linked to the post and
 * submitted for review — nothing reaches founders until validated. A post already imported for that
 * CRO is skipped, so importing the export and then the feed (or the same file twice) adds nothing twice.
 * The browser sends posts a few at a time so each request stays short.
 */

export type PostOutcome = { key: string; title: string; status: "imported" | "no_knowledge" | "already" | "failed"; records: number; recordIds: string[] };
export type BatchResult = { ok: true; outcomes: PostOutcome[] } | { ok: false; error: string };

/** Posts per request: extraction runs in parallel, so a batch takes about as long as its longest post. */
export const BATCH_SIZE = 3;

/** Admins import for any CRO; a CRO only for themselves. */
async function allowedCro(actor: Pick<User, "id" | "role">, croId: string): Promise<{ ok: true; cro: { id: string; name: string } } | { ok: false; error: string }> {
  const [profiles, mine] = await Promise.all([listCroProfiles(), croForUser(actor.id)]);
  const cro = profiles.find((p) => p.id === croId);
  if (!cro) return { ok: false, error: "That CRO wasn't found." };
  if (actor.role !== "admin" && mine?.id !== cro.id) return { ok: false, error: mine ? "You can only import your own posts." : "Your login isn't linked to a CRO profile yet. Ask an admin." };
  return { ok: true, cro: { id: cro.id, name: cro.name } };
}

/** The posts (by key) already imported for a CRO. */
export async function importedPostKeys(actor: Pick<User, "id" | "role">, croId: string): Promise<string[] | null> {
  const allowed = await allowedCro(actor, croId);
  if (!allowed.ok) return null;
  const rows = await db
    .select({ sourceKey: schema.croIntelligence.sourceKey })
    .from(schema.croIntelligence)
    .where(and(eq(schema.croIntelligence.primaryCroId, croId), like(schema.croIntelligence.sourceKey, "substack:%")));
  return [...new Set(rows.map((r) => postKeyOf(r.sourceKey)).filter((k): k is string => Boolean(k)))];
}

const sourceLabel = (p: SubstackPost) => `Substack: "${p.title.slice(0, 150)}"${p.url ? ` (${p.url})` : ""}${p.date ? `, ${p.date.slice(0, 10)}` : ""}`;

/** Import one batch of posts for a CRO. */
export async function importSubstackPosts(actor: Pick<User, "id" | "role">, input: { croId: string; posts: SubstackPost[] }): Promise<BatchResult> {
  const allowed = await allowedCro(actor, input.croId);
  if (!allowed.ok) return allowed;
  const cro = allowed.cro;
  const already = new Set(await importedPostKeys(actor, cro.id));
  const outcomes = await Promise.all(
    input.posts.slice(0, BATCH_SIZE).map(async (post): Promise<PostOutcome> => {
      const base = { key: post.key, title: post.title };
      if (already.has(post.key)) return { ...base, status: "already", records: 0, recordIds: [] };
      let extracted;
      try {
        extracted = await extractFromPost(post, cro.name);
      } catch (err) {
        console.error("[substack] Extraction failed", post.key, err);
        return { ...base, status: "failed", records: 0, recordIds: [] };
      }
      if (!extracted.length) return { ...base, status: "no_knowledge", records: 0, recordIds: [] };
      const recordIds: string[] = [];
      for (const [i, r] of extracted.entries()) {
        const [row] = await db
          .insert(schema.croIntelligence)
          .values({
            type: r.type,
            category: "Substack",
            title: r.title,
            content: r.content,
            tags: [...new Set([...r.tags, "substack"])],
            stages: r.stages,
            expertise: r.expertise,
            primaryCroId: cro.id,
            classification: "individual",
            source: sourceLabel(post),
            sourceKey: recordSourceKey(post.key, i + 1),
            sourceUrl: post.url,
            sourceTitle: linkTitleFor(post, r.title),
            evidence: r.evidence,
            status: "submitted",
            modes: ["individual", "collective"],
            createdBy: actor.id,
          })
          .onConflictDoNothing()
          .returning({ id: schema.croIntelligence.id });
        if (!row) continue; // imported by a parallel request meanwhile
        await db.insert(schema.croIntelligenceContributors).values({ recordId: row.id, croId: cro.id, stance: "author" });
        recordIds.push(row.id);
      }
      // Records from the same post point at each other.
      if (recordIds.length > 1) for (const id of recordIds) await db.update(schema.croIntelligence).set({ relatedIds: recordIds.filter((x) => x !== id) }).where(eq(schema.croIntelligence.id, id));
      return { ...base, status: recordIds.length ? "imported" : "already", records: recordIds.length, recordIds };
    }),
  );
  const imported = outcomes.filter((o) => o.status === "imported");
  if (imported.length) await track("cro_substack_imported", { userId: actor.id, props: { croId: cro.id, posts: imported.length, records: imported.reduce((n, o) => n + o.records, 0) } });
  return { ok: true, outcomes };
}

const FEED_MAX_BYTES = 8 * 1024 * 1024;

/** The posts in a publication's public feed (recent posts; paid ones up to the paywall). */
export async function fetchSubstackFeed(address: string): Promise<{ ok: true; origin: string; posts: SubstackPost[] } | { ok: false; error: string }> {
  const origin = publicationOrigin(address);
  if (!origin) return { ok: false, error: "Enter your publication's address, e.g. yourname.substack.com." };
  let res: Response;
  try {
    res = await fetch(`${origin}/feed`, { headers: { accept: "application/rss+xml, application/xml, text/xml" }, redirect: "follow", signal: AbortSignal.timeout(20_000) });
  } catch {
    return { ok: false, error: `${origin.replace("https://", "")} couldn't be reached. Check the address and try again.` };
  }
  if (!res.ok) return { ok: false, error: `${origin.replace("https://", "")} didn't return a feed (${res.status}). Check it's your publication's address.` };
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > FEED_MAX_BYTES) return { ok: false, error: "That feed is too large to read." };
  const xml = await res.text();
  if (xml.length > FEED_MAX_BYTES) return { ok: false, error: "That feed is too large to read." };
  try {
    return { ok: true, origin, posts: postsFromFeed(xml) };
  } catch (err) {
    if (err instanceof SubstackError) return { ok: false, error: err.message };
    throw err;
  }
}
