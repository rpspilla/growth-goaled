"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { createInvite, inviteInput, resendInvite, revokeInvite, type InviteResult } from "@/lib/data/invites";
import { deleteCompany, type DeleteCompanyResult } from "@/lib/data/delete-company";
import { getManagedCompany } from "@/lib/data/companies";
import { addPortfolioCompany, savePortfolioField, type FieldResult } from "@/lib/data/portfolio-fields";
import { isPortfolioField } from "@/lib/portfolio-fields";

export type InviteFormState = { result?: InviteResult; email?: string };

export async function inviteFounder(_prev: InviteFormState, formData: FormData): Promise<InviteFormState> {
  const user = await requireRole(["advisor", "admin"]);
  const parsed = inviteInput.safeParse({ email: formData.get("email"), companyName: formData.get("companyName") });
  if (!parsed.success) return { result: { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." } };
  const result = await createInvite(user, parsed.data);
  revalidatePath("/advisor/portfolio");
  return { result, email: parsed.data.email };
}

const idInput = z.object({ inviteId: z.uuid() });

export async function resendInviteAction(_prev: InviteFormState, formData: FormData): Promise<InviteFormState> {
  const user = await requireRole(["advisor", "admin"]);
  const { inviteId } = idInput.parse({ inviteId: formData.get("inviteId") });
  const result = await resendInvite(user, inviteId);
  revalidatePath("/advisor/portfolio");
  return { result };
}

export async function revokeInviteAction(formData: FormData): Promise<void> {
  const user = await requireRole(["advisor", "admin"]);
  const { inviteId } = idInput.parse({ inviteId: formData.get("inviteId") });
  await revokeInvite(user, inviteId);
  revalidatePath("/advisor", "layout");
}

export async function deleteCompanyAction(companyId: string, confirmName: string): Promise<DeleteCompanyResult> {
  const user = await requireRole(["advisor", "admin"]);
  const id = z.uuid().safeParse(companyId);
  if (!id.success || typeof confirmName !== "string") return { ok: false, error: "That company wasn't found." };
  const result = await deleteCompany(user, id.data, confirmName);
  if (result.ok) revalidatePath("/advisor", "layout");
  return result;
}

/** Saves one inline edit on the portfolio overview (lib/data/portfolio-fields.ts). */
export async function savePortfolioFieldAction(companyId: string, field: string, value: string): Promise<FieldResult> {
  const user = await requireRole(["advisor", "admin"]);
  const id = z.uuid().safeParse(companyId);
  const company = id.success ? await getManagedCompany(user, id.data) : null;
  if (!company || !isPortfolioField(field) || typeof value !== "string") return { ok: false, error: "That company wasn't found." };
  if (company.isSample) return { ok: false, error: "The sample company can't be edited." };
  const result = await savePortfolioField(user, company, field, value.slice(0, 2000));
  if (result.ok) {
    revalidatePath("/advisor/portfolio");
    revalidatePath(`/advisor/companies/${company.id}`, "layout");
  }
  return result;
}

/** Adds a company to the portfolio without a founder email (Dec 17, 2026). */
export async function addCompanyAction(input: { name: string; website?: string; stage?: string }): Promise<FieldResult & { id?: string }> {
  const user = await requireRole(["advisor", "admin"]);
  const r = await addPortfolioCompany(user, { name: String(input?.name ?? ""), website: input?.website ? String(input.website) : null, stage: input?.stage ? String(input.stage) : null });
  if (r.ok) revalidatePath("/advisor/portfolio");
  return r;
}
