"use server";

import { approveGrowthPlan } from "@/lib/data/plan";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getManagedCompany } from "@/lib/data/companies";
import { saveAdvisorSummary, setHealth } from "@/lib/data/portfolio";
import { updateDataItem, type UpdateResult } from "@/lib/data/readiness";
import { activateWithoutPayment } from "@/lib/data/use-cases";
import { approveAssessment } from "@/lib/data/assessments";
import { getDeliverable } from "@/lib/data/deliverables";
import { isComingSoon, isUseCaseId } from "@/lib/use-cases";
import { clearOverride, setOverride } from "@/lib/data/benchmark-library";
import { chooseFigure, enterFigure, type FigureResult } from "@/lib/data/figures";
import { parseFigure } from "@/lib/figures";
import { isMetricKey } from "@/lib/metrics";
import { createDataRequest, deleteDataRequest, setCurrentPlan } from "@/lib/data/data-requests";
import { clearBusinessUpdate, setBusinessUpdateDate } from "@/lib/data/business-metrics";
import { createContract, createContractFromFile, readContractFile, removeContract, updateContract, updateContractDetails } from "@/lib/data/contracts";
import { after } from "next/server";
import { postAdvisorNote } from "@/lib/data/chat";
import { adoptAnswer, createCorrection } from "@/lib/data/cro";
import { processDocument } from "@/lib/data/documents";
import { db, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { cancelTeammateInvite, inviteTeammate, removeTeammate, type TeamResult } from "@/lib/data/team";

async function managed(companyId: string) {
  const user = await requireRole(["advisor", "admin"]);
  const id = z.uuid().safeParse(companyId);
  const company = id.success ? await getManagedCompany(user, id.data) : null;
  return company ? { user, company } : null;
}
const refresh = (id: string) => {
  revalidatePath(`/advisor/companies/${id}`, "layout");
  revalidatePath("/advisor/portfolio");
};

export async function updateHealth(companyId: string, health: string): Promise<void> {
  const ctx = await managed(companyId);
  const h = z.enum(["good", "watch", "critical"]).nullable().parse(health || null);
  if (ctx && (await setHealth(ctx.user, ctx.company, h))) refresh(companyId);
}

export async function updateSummary(companyId: string, text: string): Promise<{ ok: boolean }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false };
  const ok = await saveAdvisorSummary(ctx.user, ctx.company, z.string().max(4000).parse(text));
  refresh(companyId);
  return { ok };
}

/** Advisor review of a founder's data item: set quality (including Validated) or a follow-up request. */
export async function reviewItem(companyId: string, itemKey: string, patch: { quality?: "validated" | "unverified" | "estimated"; followUp?: string | null }): Promise<UpdateResult> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Not found." };
  const result = await updateDataItem(ctx.user, ctx.company, z.string().max(64).parse(itemKey), patch);
  if (result.ok) {
    refresh(companyId);
    revalidatePath("/data", "layout");
  }
  return result;
}

/** Pilot activation without payment, recorded with who and why (HANDOFF §13.6). */
export async function activateForCompany(companyId: string, useCase: string, note: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Not found." };
  if (!isUseCaseId(useCase)) return { ok: false, error: "Unknown use case." };
  if (isComingSoon(useCase)) return { ok: false, error: "This question is coming soon and can't be granted yet." };
  const reason = z.string().trim().max(500).safeParse(note);
  if (!reason.success || !reason.data) return { ok: false, error: "Add a short note saying why (e.g. pilot, partner deal)." };
  await activateWithoutPayment(ctx.user, ctx.company, useCase, reason.data);
  refresh(companyId);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Marks the founder's assessment version reviewed; the founder sees "Reviewed by …". */
export async function approveAssessmentAction(companyId: string, deliverableId: string, comment: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Not found." };
  const id = z.uuid().safeParse(deliverableId);
  const d = id.success ? await getDeliverable(id.data) : null;
  if (!d || d.companyId !== ctx.company.id) return { ok: false, error: "Not found." };
  const ok = await approveAssessment(ctx.user, d.id, z.string().max(2000).parse(comment));
  if (!ok) return { ok: false, error: "This version can't be marked reviewed." };
  refresh(companyId);
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * An advisor's benchmark choice for one metric of one of their companies: "auto" (the matching
 * service decides), "none" (don't benchmark it), or a published record id. Used from the next brief on.
 */
export async function setBenchmarkChoice(companyId: string, metric: string, choice: string, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Not allowed." };
  const r =
    choice === "auto"
      ? await clearOverride(ctx.user, ctx.company, metric)
      : await setOverride(ctx.user, ctx.company, metric, choice === "none" ? null : z.uuid().parse(choice), z.string().max(1000).parse(reason));
  if (r.ok) refresh(companyId);
  return r;
}

/** The advisor settles a figure that disagrees across sources (founders aren't asked; see lib/figures.ts figureRank). */
export async function chooseFigureForCompany(companyId: string, metric: string, dataPointId: string): Promise<FigureResult> {
  const ctx = await managed(companyId);
  const id = z.uuid().safeParse(dataPointId);
  if (!ctx || !id.success || !isMetricKey(metric)) return { ok: false, error: "That figure isn't available." };
  const result = await chooseFigure(ctx.user, ctx.company, metric, id.data);
  if (result.ok) refresh(companyId);
  return result;
}

export async function enterFigureForCompany(companyId: string, metric: string, raw: string): Promise<FigureResult> {
  const ctx = await managed(companyId);
  if (!ctx || !isMetricKey(metric)) return { ok: false, error: "That figure isn't available." };
  const value = typeof raw === "string" ? parseFigure(raw) : null;
  if (value === null) return { ok: false, error: "Enter a number, e.g. 4,200,000 or 94." };
  const result = await enterFigure(ctx.user, ctx.company, metric, value);
  if (result.ok) refresh(companyId);
  return result;
}

/** Invites someone into this company as a member (they sign in with the link). */
export async function inviteCompanyMemberAction(companyId: string, email: string): Promise<TeamResult> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Company not found." };
  const r = await inviteTeammate(ctx.user, ctx.company.id, typeof email === "string" ? email : "");
  refresh(ctx.company.id);
  return r;
}

export async function cancelCompanyInviteAction(companyId: string, inviteId: string): Promise<TeamResult> {
  const ctx = await managed(companyId);
  const id = z.uuid().safeParse(inviteId);
  if (!ctx || !id.success) return { ok: false, error: "Invite not found." };
  const r = await cancelTeammateInvite(ctx.user, ctx.company.id, id.data);
  refresh(ctx.company.id);
  return r;
}

export async function removeCompanyMemberAction(companyId: string, userId: string): Promise<TeamResult> {
  const ctx = await managed(companyId);
  const id = z.uuid().safeParse(userId);
  if (!ctx || !id.success) return { ok: false, error: "Person not found." };
  const r = await removeTeammate(ctx.user, ctx.company.id, id.data);
  refresh(ctx.company.id);
  return r;
}

const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** The advisor names the plan the company is working on (shown on the founder's Overview and Performance). */
export async function setCurrentPlanAction(companyId: string, formData: FormData): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx) return;
  await setCurrentPlan(ctx.company, z.string().max(200).catch("").parse(formData.get("plan") ?? ""));
  refresh(companyId);
  revalidatePath("/overview");
  revalidatePath("/performance");
}

export type DataRequestState = { ok?: boolean; error?: string; note?: string };

/** Ask the founder for files or figures: recorded and emailed with a link straight to the upload page. */
export async function requestDataAction(companyId: string, _prev: DataRequestState, formData: FormData): Promise<DataRequestState> {
  const ctx = await managed(companyId);
  if (!ctx) return { error: "Company not found." };
  const items = formData.getAll("items").filter((v): v is string => typeof v === "string").map((v) => v.slice(0, 200));
  const other = formData.get("other");
  if (typeof other === "string" && other.trim()) items.push(other.trim().slice(0, 200));
  const message = formData.get("message");
  const r = await createDataRequest(ctx.user, ctx.company, { items, message: typeof message === "string" ? message.slice(0, 2000) : null }, appUrl());
  refresh(companyId);
  if (!r.ok) return { error: r.error };
  return { ok: true, note: r.recipients === 0 ? "Saved. Nobody at the company has an account yet, so no email went out." : r.emailed === r.recipients ? `Emailed ${r.recipients === 1 ? "the founder" : `${r.recipients} people`} with a link to upload.` : `Saved, but the email didn't go out (${r.emailed} of ${r.recipients} sent). Share the Performance page link with them.` };
}

/** Clears one update (or "all") from the founder's business metrics. */
export async function clearBusinessUpdateAction(companyId: string, key: string): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx || typeof key !== "string" || key.length > 60) return;
  await clearBusinessUpdate(ctx.user, ctx.company, key);
  refresh(companyId);
  revalidatePath("/performance");
  revalidatePath("/overview");
}

const contractInput = z.object({
  title: z.string().max(200),
  status: z.enum(["draft", "active", "ended"]),
  billingCycle: z.enum(["one_time", "monthly", "quarterly", "annual"]),
  amount: z.string().max(20),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")),
  nextBillingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")),
  notes: z.string().max(2000),
  pathname: z.string().max(500).nullable(),
  filename: z.string().max(200).nullable(),
});

/** Adds a contract (and its signed file, uploaded first) to the company's record. */
export async function createContractAction(companyId: string, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Company not found." };
  const p = contractInput.safeParse(raw);
  if (!p.success) return { ok: false, error: "Check the contract details." };
  const amount = p.data.amount.replace(/[$,\s]/g, "");
  if (amount && !(Number(amount) >= 0)) return { ok: false, error: "The amount doesn't look right." };
  const r = await createContract(ctx.user, ctx.company, {
    title: p.data.title,
    status: p.data.status,
    billingCycle: p.data.billingCycle,
    amountCents: amount ? Math.round(Number(amount) * 100) : null,
    startDate: p.data.startDate || null,
    endDate: p.data.endDate || null,
    nextBillingDate: p.data.nextBillingDate || null,
    notes: p.data.notes || null,
    pathname: p.data.pathname,
    filename: p.data.filename,
  });
  refresh(companyId);
  return r.ok ? { ok: true } : r;
}

export async function updateContractAction(companyId: string, contractId: string, change: "billed" | "active" | "ended"): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(contractId).success) return;
  await updateContract(ctx.company, contractId, change === "billed" ? { billed: true } : { status: change });
  refresh(companyId);
}

export async function removeContractAction(companyId: string, contractId: string): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(contractId).success) return;
  await removeContract(ctx.company, contractId);
  refresh(companyId);
}

/** Removes a data request (or "all" of them) from the advisor's list and the founder's Performance page. */
export async function deleteDataRequestAction(companyId: string, requestId: string): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx || (requestId !== "all" && !z.uuid().safeParse(requestId).success)) return;
  await deleteDataRequest(ctx.company, requestId);
  refresh(companyId);
  revalidatePath("/performance");
}

/** Admins only: change the date a business update was entered. */
export async function setBusinessUpdateDateAction(companyId: string, key: string, formData: FormData): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx || ctx.user.role !== "admin" || typeof key !== "string" || key.length > 60) return;
  const day = formData.get("day");
  if (typeof day !== "string") return;
  await setBusinessUpdateDate(ctx.company, key, day);
  refresh(companyId);
  revalidatePath("/performance");
  revalidatePath("/overview");
}

/** A contract file dropped onto the company: saved now, read in the background to fill in its details. */
export async function uploadContractAction(companyId: string, pathname: string, filename: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Company not found." };
  if (typeof pathname !== "string" || typeof filename !== "string" || pathname.length > 500) return { ok: false, error: "That upload isn't valid." };
  const r = await createContractFromFile(ctx.user, ctx.company, { pathname, filename });
  if (r.ok) after(() => readContractFile(r.id));
  refresh(companyId);
  return r.ok ? { ok: true } : r;
}

/** Reads a contract again (e.g. after a failed read). */
export async function rereadContractAction(companyId: string, contractId: string): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(contractId).success) return;
  const updated = await db.update(schema.contracts).set({ readStatus: "reading", readError: null }).where(and(eq(schema.contracts.id, contractId), eq(schema.contracts.companyId, ctx.company.id))).returning({ id: schema.contracts.id });
  if (updated.length) after(() => readContractFile(contractId));
  refresh(companyId);
}

/** Corrects or completes a contract's details (what was read, or entered by hand). */
export async function updateContractDetailsAction(companyId: string, contractId: string, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(contractId).success) return { ok: false, error: "Contract not found." };
  const p = contractInput.safeParse({ ...(raw as object), pathname: null, filename: null });
  if (!p.success) return { ok: false, error: "Check the contract details." };
  const amount = p.data.amount.replace(/[$,\s]/g, "");
  if (amount && !(Number(amount) >= 0)) return { ok: false, error: "The amount doesn't look right." };
  const r = await updateContractDetails(ctx.company, contractId, {
    title: p.data.title,
    status: p.data.status,
    billingCycle: p.data.billingCycle,
    amountCents: amount ? Math.round(Number(amount) * 100) : null,
    startDate: p.data.startDate || null,
    endDate: p.data.endDate || null,
    nextBillingDate: p.data.nextBillingDate || null,
    notes: p.data.notes || null,
  });
  refresh(companyId);
  return r;
}

/** Approve the founder's growth project plan: it goes live for them (no plan goes live unreviewed). */
export async function approveGrowthPlanAction(companyId: string, deliverableId: string): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx) return;
  const id = z.uuid().safeParse(deliverableId);
  if (!id.success) return;
  await approveGrowthPlan(ctx.user, ctx.company.id, id.data);
  refresh(companyId);
  revalidatePath("/progress");
  revalidatePath("/advisor/review");
}

/** Read one of the company's files again (e.g. after a fix to how a format is read): its proposed figures are replaced. */
export async function rereadDocumentAction(companyId: string, documentId: string): Promise<void> {
  const ctx = await managed(companyId);
  if (!ctx) return;
  const id = z.uuid().safeParse(documentId);
  if (!id.success) return;
  const [doc] = await db.select({ id: schema.documents.id }).from(schema.documents).where(and(eq(schema.documents.id, id.data), eq(schema.documents.companyId, ctx.company.id))).limit(1);
  if (!doc) return;
  await db.update(schema.documents).set({ status: "analyzing", error: null }).where(eq(schema.documents.id, doc.id));
  after(() => processDocument(doc.id));
  refresh(companyId);
}

/** The advisor's note in one of the company's conversations (any conversation, not only supported plans). */
export async function advisorNoteAction(companyId: string, conversationId: string, _prev: { ok: true } | { ok: false; error: string } | null, form: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "That company isn't available." };
  if (!z.uuid().safeParse(conversationId).success) return { ok: false, error: "Conversation not found." };
  const result = await postAdvisorNote(ctx.user, ctx.company, conversationId, String(form.get("note") ?? ""), process.env.APP_URL ?? "https://app.growthgoaled.com");
  if (result.ok) {
    revalidatePath(`/advisor/companies/${companyId}/conversations/${conversationId}`);
    revalidatePath(`/chat/${conversationId}`);
  }
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

/** Adopt one AI answer as the CRO's own position (edited as they'd say it): a record attributed to them, submitted for review. */
export async function adoptAnswerAction(companyId: string, messageId: string, _prev: { ok: true } | { ok: false; error: string } | null, form: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "That company isn't available." };
  if (!z.uuid().safeParse(messageId).success) return { ok: false, error: "That answer wasn't found." };
  const result = await adoptAnswer(ctx.user, { kind: "message", company: ctx.company, messageId }, { answer: String(form.get("answer") ?? "") });
  if (result.ok) {
    revalidatePath("/advisor/intelligence", "layout");
    revalidatePath("/advisor/quality");
    revalidatePath(`/advisor/companies/${companyId}`, "layout");
  }
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

/** Correct one AI answer: becomes a Correction record (submitted for review) the AI follows once validated. */
export async function correctionAction(companyId: string, messageId: string, _prev: { ok: true } | { ok: false; error: string } | null, form: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "That company isn't available." };
  if (!z.uuid().safeParse(messageId).success) return { ok: false, error: "That answer wasn't found." };
  const result = await createCorrection(ctx.user, ctx.company, messageId, { wrong: String(form.get("wrong") ?? ""), right: String(form.get("right") ?? "") });
  if (result.ok) revalidatePath("/advisor/intelligence", "layout");
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
