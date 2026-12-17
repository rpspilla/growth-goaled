"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getManagedCompany } from "@/lib/data/companies";
import {
  addFileSource,
  addLinkSource,
  addTextSource,
  createDiscussion,
  deleteDiscussion,
  removeSource,
  renameDiscussion,
  sendDiscussionMessage,
  type Result,
} from "@/lib/data/discussions";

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

export async function deleteDiscussionAction(companyId: string, discussionId: string): Promise<void> {
  const ctx = await managed(companyId, discussionId);
  if (ctx) await deleteDiscussion(ctx.company, discussionId);
  revalidatePath(path(companyId));
  redirect(path(companyId));
}
