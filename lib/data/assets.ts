import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { chatContext } from "@/lib/chat/context";
import { aiProblemForStaff, isAiConfigError } from "@/lib/ai/config";
import { AssetError, buildAsset } from "@/lib/ai/asset";
import { MAX_BRIEF, isAssetKind, setAssetText, type AssetKind } from "@/lib/assets";
import { croForUser } from "./cro";
import { getDiscussion, modelSources } from "./discussions";

/** Assets built from an advisor discussion (Dec 17, 2026). Scoped to the discussion's company; advisor-only. */

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Staff = Pick<User, "id" | "role" | "name" | "email">;

export async function listAssets(discussionId: string) {
  return db
    .select({ id: schema.discussionAssets.id, kind: schema.discussionAssets.kind, title: schema.discussionAssets.title, version: schema.discussionAssets.version, updatedAt: schema.discussionAssets.updatedAt })
    .from(schema.discussionAssets)
    .where(eq(schema.discussionAssets.discussionId, discussionId))
    .orderBy(asc(schema.discussionAssets.createdAt));
}

export async function getAsset(company: Pick<Company, "id">, discussionId: string, assetId: string) {
  const [row] = await db
    .select({ a: schema.discussionAssets })
    .from(schema.discussionAssets)
    .innerJoin(schema.advisorDiscussions, eq(schema.advisorDiscussions.id, schema.discussionAssets.discussionId))
    .where(and(eq(schema.discussionAssets.id, assetId), eq(schema.discussionAssets.discussionId, discussionId), eq(schema.advisorDiscussions.companyId, company.id)))
    .limit(1);
  return row?.a ?? null;
}

async function inputs(user: Staff, company: Company, discussionId: string) {
  const view = await getDiscussion(company, discussionId);
  if (!view) return null;
  const [{ sources }, context, cro] = await Promise.all([modelSources(view.sources), chatContext(company, { compensation: false }), croForUser(user.id)]);
  return {
    view,
    base: {
      advisor: { name: cro?.name || user.name || user.email, email: user.email, title: cro?.title ?? null },
      company: { name: company.name },
      context,
      sources,
      discussion: view.messages.slice(-30).map((m) => ({ role: m.role === "assistant" ? ("rally" as const) : ("advisor" as const), content: m.content.slice(0, 6000) })),
    },
  };
}

const failure = (err: unknown) => {
  if (!(err instanceof AssetError)) console.error("[asset] Build failed", err);
  return { ok: false as const, error: err instanceof AssetError ? err.message : isAiConfigError(err) ? aiProblemForStaff(err) : "Rally couldn't build it just now. Try again." };
};

/** Builds a new asset from the discussion. */
export async function createAsset(user: Staff, company: Company, discussionId: string, kind: string, rawBrief: string): Promise<Result<{ id: string }>> {
  if (!isAssetKind(kind)) return { ok: false, error: "Choose what to build." };
  const brief = rawBrief.trim();
  if (!brief) return { ok: false, error: "Say what it should cover." };
  if (brief.length > MAX_BRIEF) return { ok: false, error: `Keep the brief under ${MAX_BRIEF.toLocaleString("en-US")} characters.` };
  const ctx = await inputs(user, company, discussionId);
  if (!ctx) return { ok: false, error: "Discussion not found." };
  let built;
  try {
    built = await buildAsset({ ...ctx.base, kind, brief });
  } catch (err) {
    return failure(err);
  }
  const [row] = await db
    .insert(schema.discussionAssets)
    .values({ discussionId, kind: kind as AssetKind, title: built.content.title.slice(0, 200) || "Untitled", brief, content: built.content, model: built.model, createdBy: user.id })
    .returning({ id: schema.discussionAssets.id });
  await db.update(schema.advisorDiscussions).set({ updatedAt: new Date() }).where(eq(schema.advisorDiscussions.id, discussionId));
  await track("discussion_asset_created", { userId: user.id, companyId: company.id, props: { kind, pages: built.content.pages.length } });
  return { ok: true, id: row!.id };
}

/** Rebuilds the asset with one change the advisor asked for. */
export async function reviseAsset(user: Staff, company: Company, discussionId: string, assetId: string, rawRequest: string): Promise<Result> {
  const requestText = rawRequest.trim();
  if (!requestText) return { ok: false, error: "Say what to change." };
  if (requestText.length > MAX_BRIEF) return { ok: false, error: "Keep the change request shorter." };
  const asset = await getAsset(company, discussionId, assetId);
  if (!asset) return { ok: false, error: "That asset wasn't found." };
  const ctx = await inputs(user, company, discussionId);
  if (!ctx) return { ok: false, error: "Discussion not found." };
  let built;
  try {
    built = await buildAsset({ ...ctx.base, kind: asset.kind, brief: asset.brief, revise: { current: asset.content, request: requestText } });
  } catch (err) {
    return failure(err);
  }
  await db
    .update(schema.discussionAssets)
    .set({ content: built.content, title: built.content.title.slice(0, 200) || asset.title, revisions: [...asset.revisions, requestText].slice(-50), version: asset.version + 1, model: built.model, updatedAt: new Date() })
    .where(eq(schema.discussionAssets.id, asset.id));
  await track("discussion_asset_revised", { userId: user.id, companyId: company.id, props: { kind: asset.kind } });
  return { ok: true };
}

/** Saves one piece of text edited in place. Keeps the version: edits are the advisor's own, and Revise builds on them. */
export async function editAssetText(user: Staff, company: Company, discussionId: string, assetId: string, path: unknown, value: unknown): Promise<Result> {
  const asset = await getAsset(company, discussionId, assetId);
  if (!asset) return { ok: false, error: "That asset wasn't found." };
  const r = setAssetText(asset.content, path, value);
  if (!r.ok) return r;
  await db
    .update(schema.discussionAssets)
    .set({ content: r.content, title: r.content.title.slice(0, 200) || asset.title, updatedAt: new Date() })
    .where(eq(schema.discussionAssets.id, asset.id));
  await track("discussion_asset_edited", { userId: user.id, companyId: company.id, props: { kind: asset.kind } });
  return { ok: true };
}

export async function deleteAsset(company: Pick<Company, "id">, discussionId: string, assetId: string): Promise<boolean> {
  const asset = await getAsset(company, discussionId, assetId);
  if (!asset) return false;
  await db.delete(schema.discussionAssets).where(eq(schema.discussionAssets.id, asset.id));
  return true;
}
