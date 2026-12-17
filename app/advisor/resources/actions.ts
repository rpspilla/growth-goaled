"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { addResource, removeResource, setStandard, updateResource } from "@/lib/data/resources";

/** Resource library actions (Dec 17, 2026): advisors and admins. */

type Result = { ok: true } | { ok: false; error: string };
const refresh = () => revalidatePath("/advisor/resources");
const id = z.uuid();

export async function addResourceAction(input: { pathname: string; filename: string; category: string; title?: string; description?: string; standard?: boolean }): Promise<Result> {
  const user = await requireRole(["advisor", "admin"]);
  const parsed = z
    .object({ pathname: z.string().min(1).max(1000), filename: z.string().min(1).max(300), category: z.string().max(40), title: z.string().max(400).optional(), description: z.string().max(2000).optional(), standard: z.boolean().optional() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "That upload looks incomplete. Try again." };
  const r = await addResource(user, parsed.data);
  if (r.ok) refresh();
  return r.ok ? { ok: true } : r;
}

export async function updateResourceAction(resourceId: string, input: { title: string; description: string; category: string }): Promise<Result> {
  const user = await requireRole(["advisor", "admin"]);
  if (!id.safeParse(resourceId).success) return { ok: false, error: "That file wasn't found." };
  const r = await updateResource(user, resourceId, { title: String(input.title ?? ""), description: String(input.description ?? ""), category: String(input.category ?? "") });
  if (r.ok) refresh();
  return r;
}

export async function setStandardAction(resourceId: string, standard: boolean): Promise<Result> {
  const user = await requireRole(["advisor", "admin"]);
  if (!id.safeParse(resourceId).success) return { ok: false, error: "That file wasn't found." };
  const r = await setStandard(user, resourceId, Boolean(standard));
  if (r.ok) refresh();
  return r;
}

export async function removeResourceAction(resourceId: string): Promise<Result> {
  const user = await requireRole(["advisor", "admin"]);
  if (!id.safeParse(resourceId).success) return { ok: false, error: "That file wasn't found." };
  const r = await removeResource(user, resourceId);
  if (r.ok) refresh();
  return r;
}
