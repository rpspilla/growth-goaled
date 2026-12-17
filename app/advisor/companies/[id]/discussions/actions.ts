"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getManagedCompany } from "@/lib/data/companies";
import {
  addFileSource,
  addLibrarySource,
  addLinkSource,
  addTextSource,
  createDiscussion,
  deleteDiscussion,
  removeSource,
  renameDiscussion,
  sendDiscussionMessage,
  type Result,
} from "@/lib/data/discussions";
import { draftFromDiscussion, saveFromDiscussion } from "@/lib/data/brain-from-discussion";
import { detectConflicts } from "@/lib/data/cro";
import type { BrainDraft } from "@/lib/ai/brain-draft";
import { createAsset, deleteAsset, editAssetText, reviseAsset } from "@/lib/data/assets";
import { revokeShare, shareAsset } from "@/lib/data/shares";
import { readBrandFromSite, saveBrand } from "@/lib/data/company-site";

/** Advisor discussions (Dec 17, 2026): advisor-only. Every action checks the advisor manages the company. */

const uuid = z.uuid();
const NOT_FOUND = { ok: false as const, error: "That discussion wasn't found." };

async function managed(companyId: string, discussionId?: string) {
  const user = await requireRole(["advisor", "admin"]);
  if (!uuid.safeParse(companyId).success || (discussionId !== undefined && !uuid.safeParse(discussionId).success)) return null;
  const company = await getManagedCompany(user, companyId);
  return company ? { user, company } : null;
}
const path = (companyId: string, discussionId?: string) => `/advisor/companies/${companyId}/${discussionId ? `discussions/${discussionId}` : "rally"}`;
const refresh = (companyId: string, discussionId: string) => {
  revalidatePath(path(companyId, discussionId));
  revalidatePath(path(companyId));
};

/** Starts a discussion and opens it. */
export async function startDiscussionAction(companyId: string): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx) redirect("/advisor/portfolio");
  const id = await createDiscussion(ctx.user, ctx.company);
  revalidatePath(path(companyId));
  redirect(path(companyId, id));
}

export async function addFileAction(companyId: string, discussionId: string, file: { pathname: string; filename: string }): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx) return NOT_FOUND;
  const parsed = z.object({ pathname: z.string().min(1).max(1000), filename: z.string().min(1).max(300) }).safeParse(file);
  if (!parsed.success) return { ok: false, error: "That upload looks incomplete. Try again." };
  const r = await addFileSource(ctx.user, ctx.company, discussionId, parsed.data);
  if (r.ok) refresh(companyId, discussionId);
  return r.ok ? { ok: true } : r;
}

export async function addLinkAction(companyId: string, discussionId: string, url: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx) return NOT_FOUND;
  const r = await addLinkSource(ctx.user, ctx.company, discussionId, String(url ?? "").slice(0, 2000));
  if (r.ok) refresh(companyId, discussionId);
  return r.ok ? { ok: true } : r;
}

export async function addLibraryAction(companyId: string, discussionId: string, resourceId: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || (resourceId !== "brand" && !uuid.safeParse(resourceId).success)) return NOT_FOUND;
  const r = await addLibrarySource(ctx.user, ctx.company, discussionId, resourceId);
  if (r.ok) refresh(companyId, discussionId);
  return r.ok ? { ok: true } : r;
}

export async function addTextAction(companyId: string, discussionId: string, text: string, name?: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx) return NOT_FOUND;
  const r = await addTextSource(ctx.user, ctx.company, discussionId, String(text ?? ""), name ? String(name) : null);
  if (r.ok) refresh(companyId, discussionId);
  return r.ok ? { ok: true } : r;
}

export async function removeSourceAction(companyId: string, discussionId: string, sourceId: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || !uuid.safeParse(sourceId).success) return NOT_FOUND;
  if (!(await removeSource(ctx.company, discussionId, sourceId))) return { ok: false, error: "That content was already removed." };
  refresh(companyId, discussionId);
  return { ok: true };
}

export async function sendDiscussionMessageAction(companyId: string, discussionId: string, message: string, retry = false): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx) return NOT_FOUND;
  const r = await sendDiscussionMessage(ctx.user, ctx.company, discussionId, String(message ?? ""), { retry: Boolean(retry) });
  refresh(companyId, discussionId);
  return r;
}

export async function renameDiscussionAction(companyId: string, discussionId: string, title: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx) return NOT_FOUND;
  const r = await renameDiscussion(ctx.company, discussionId, String(title ?? ""));
  if (r.ok) refresh(companyId, discussionId);
  return r;
}

/** Deletes several of this company's discussions from the Rally list (and everything dropped into or built from them). */
export async function deleteDiscussionsAction(companyId: string, discussionIds: string[]): Promise<Result<{ deleted: number }>> {
  const ctx = await managed(companyId);
  if (!ctx) return NOT_FOUND;
  const ids = (Array.isArray(discussionIds) ? discussionIds : []).filter((d) => uuid.safeParse(d).success).slice(0, 200);
  if (!ids.length) return { ok: false, error: "Choose the discussions to delete." };
  let deleted = 0;
  for (const id of ids) if (await deleteDiscussion(ctx.company, id)) deleted++;
  revalidatePath(path(companyId));
  return { ok: true, deleted };
}

export async function deleteDiscussionAction(companyId: string, discussionId: string): Promise<void> {
  const ctx = await managed(companyId, discussionId);
  if (ctx) await deleteDiscussion(ctx.company, discussionId);
  revalidatePath(path(companyId));
  redirect(path(companyId));
}

// ---------------------------------------------------------------------------
// Add to CRO Brain (Dec 17, 2026)
// ---------------------------------------------------------------------------

export async function draftBrainAction(companyId: string, discussionId: string, messageId: string): Promise<Result<{ draft: BrainDraft }>> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || !uuid.safeParse(messageId).success) return NOT_FOUND;
  return draftFromDiscussion(ctx.user, ctx.company, discussionId, messageId);
}

const brainInput = z.object({ type: z.string().max(40), title: z.string().max(400), content: z.string().max(10_000), expertise: z.array(z.string().max(60)).max(10), tags: z.array(z.string().max(60)).max(10) });

export async function saveBrainAction(companyId: string, discussionId: string, messageId: string, input: z.infer<typeof brainInput>): Promise<Result<{ id: string; status: string }>> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || !uuid.safeParse(messageId).success) return NOT_FOUND;
  const parsed = brainInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the record and try again." };
  const r = await saveFromDiscussion(ctx.user, ctx.company, discussionId, messageId, parsed.data);
  if (r.ok) {
    if (r.status === "validated") after(() => detectConflicts(r.id).catch((err) => console.error("[brain] Conflict check failed", err)));
    revalidatePath(path(companyId, discussionId));
    revalidatePath("/advisor/intelligence");
  }
  return r;
}

// ---------------------------------------------------------------------------
// Assets built from the discussion (Dec 17, 2026)
// ---------------------------------------------------------------------------

export async function createAssetAction(companyId: string, discussionId: string, kind: string, brief: string): Promise<Result<{ id: string }>> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx) return NOT_FOUND;
  const r = await createAsset(ctx.user, ctx.company, discussionId, String(kind ?? ""), String(brief ?? ""));
  if (r.ok) revalidatePath(path(companyId, discussionId));
  return r;
}

export async function reviseAssetAction(companyId: string, discussionId: string, assetId: string, change: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || !uuid.safeParse(assetId).success) return NOT_FOUND;
  const r = await reviseAsset(ctx.user, ctx.company, discussionId, assetId, String(change ?? ""));
  if (r.ok) revalidatePath(`${path(companyId, discussionId)}/assets/${assetId}`);
  return r;
}

/** Saves one piece of an asset's text edited in place. No revalidation: the page already shows it. */
export async function editAssetTextAction(companyId: string, discussionId: string, assetId: string, path: (string | number)[], value: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || !uuid.safeParse(assetId).success) return NOT_FOUND;
  return editAssetText(ctx.user, ctx.company, discussionId, assetId, path, value);
}

export async function deleteAssetAction(companyId: string, discussionId: string, assetId: string): Promise<void> {
  const ctx = await managed(companyId, discussionId);
  if (ctx && uuid.safeParse(assetId).success) await deleteAsset(ctx.company, discussionId, assetId);
  revalidatePath(path(companyId, discussionId));
  redirect(path(companyId, discussionId));
}

// ---------------------------------------------------------------------------
// Share from Rally (Dec 17, 2026)
// ---------------------------------------------------------------------------

export async function shareAssetAction(companyId: string, discussionId: string, assetId: string, input: { recipients: string; note?: string }): Promise<Result<{ sent: string[]; failed: string[]; url: string }>> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || !uuid.safeParse(assetId).success) return NOT_FOUND;
  const r = await shareAsset(ctx.user, ctx.company, discussionId, assetId, { recipients: String(input?.recipients ?? "").slice(0, 4000), note: input?.note ? String(input.note) : null }, process.env.APP_URL ?? "https://app.growthgoaled.com");
  if (r.ok) revalidatePath(`${path(companyId, discussionId)}/assets/${assetId}`);
  return r.ok ? { ok: true, sent: r.sent, failed: r.failed, url: r.url } : r;
}

export async function revokeShareAction(companyId: string, discussionId: string, assetId: string, shareId: string): Promise<Result> {
  const ctx = await managed(companyId, discussionId);
  if (!ctx || !uuid.safeParse(assetId).success || !uuid.safeParse(shareId).success) return NOT_FOUND;
  if (!(await revokeShare(ctx.company, discussionId, assetId, shareId))) return { ok: false, error: "That link was already turned off." };
  revalidatePath(`${path(companyId, discussionId)}/assets/${assetId}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Client branding for co-branded assets (Dec 17, 2026)
// ---------------------------------------------------------------------------

export async function saveBrandAction(companyId: string, input: { color: string; logoUrl: string }): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx) return NOT_FOUND;
  const r = await saveBrand(ctx.company, { color: String(input?.color ?? "").slice(0, 20), logoUrl: String(input?.logoUrl ?? "").slice(0, 1000) });
  if (r.ok) revalidatePath(`/advisor/companies/${companyId}`, "layout");
  return r;
}

export async function readBrandAction(companyId: string): Promise<Result<{ color: string | null; logoUrl: string | null }>> {
  const ctx = await managed(companyId);
  if (!ctx) return NOT_FOUND;
  const r = await readBrandFromSite(ctx.company);
  if (r.ok) revalidatePath(`/advisor/companies/${companyId}`, "layout");
  return r;
}
