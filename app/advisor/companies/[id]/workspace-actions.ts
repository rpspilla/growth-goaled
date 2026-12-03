"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getManagedCompany } from "@/lib/data/companies";
import { parseFigure } from "@/lib/figures";
import { isMetricKey } from "@/lib/metrics";
import { slotOf } from "@/lib/primary-metrics";
import { confirmValue, dismissValue, recordValue } from "@/lib/data/primary-metrics";
import { setCommitmentStatus } from "@/lib/data/commitments";
import {
  claimCallRetry,
  claimConversationBrief,
  createCall,
  createPlanItem,
  decideMetricUpdate,
  processCall,
  saveTranscript,
  startAdvisorConversation,
  updateBriefItem,
  updateSummaryText,
  writeBrief,
} from "@/lib/data/briefs";

/** Advisor workspace actions (Dec 3, 2026): metric review, recorded calls, Advisor Briefs and Growth Plan items. */

type Result = { ok: true } | { ok: false; error: string };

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
const NOT_FOUND: Result = { ok: false, error: "Not found." };
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// ---------------------------------------------------------------------------
// Primary metrics
// ---------------------------------------------------------------------------

export async function reviewValueAction(companyId: string, dataPointId: string, decision: "confirm" | "dismiss"): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(dataPointId).success) return NOT_FOUND;
  const r = decision === "confirm" ? await confirmValue(ctx.user, ctx.company, dataPointId) : await dismissValue(ctx.user, ctx.company, dataPointId);
  if (r.ok) refresh(companyId);
  return r;
}

/** Enter a confirmed value by hand, or edit an unconfirmed one before confirming it (replaces). */
export async function enterValueAction(companyId: string, _prev: Result | null, form: FormData): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx) return NOT_FOUND;
  const metric = str(form, "metric");
  if (!isMetricKey(metric) || !slotOf(metric)) return { ok: false, error: "Pick what the figure measures." };
  const value = parseFigure(str(form, "value"));
  if (value === null) return { ok: false, error: "Enter the figure as a number, e.g. $1.2M or 104%." };
  const replaces = str(form, "replaces");
  const note = str(form, "source").slice(0, 200);
  const r = await recordValue(ctx.user, ctx.company, {
    metric,
    value,
    period: str(form, "period") || null,
    source: note ? `${note} (entered by the advisor)` : "Entered by the advisor",
    replaces: z.uuid().safeParse(replaces).success ? replaces : null,
  });
  if (r.ok) refresh(companyId);
  return r.ok ? { ok: true } : r;
}

// ---------------------------------------------------------------------------
// Rally
// ---------------------------------------------------------------------------

/** Starts a new Rally conversation with the founder (the advisor's message first). */
export async function startConversationAction(companyId: string, _prev: Result | null, form: FormData): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx) return NOT_FOUND;
  const r = await startAdvisorConversation(ctx.user, ctx.company, { title: str(form, "title"), message: str(form, "message") }, process.env.APP_URL ?? "https://app.growthgoaled.com");
  if (!r.ok) return r;
  refresh(companyId);
  redirect(`/advisor/companies/${companyId}/conversations/${r.id}`);
}

// ---------------------------------------------------------------------------
// Recorded calls
// ---------------------------------------------------------------------------

const recordingSchema = z.object({ blobUrl: z.string().min(1).max(2000), pathname: z.string().min(1).max(1000), filename: z.string().min(1).max(300), mime: z.string().max(100).nullable(), size: z.number().int().nonnegative() });
const callSchema = z.object({
  title: z.string().max(200),
  heldOn: z.string().max(10),
  recording: recordingSchema.nullable(),
  transcript: z.string().max(400_000).nullable(),
  transcriptSource: z.enum(["pasted", "file"]).nullable(),
});

/** Registers an uploaded call, then transcribes it and writes its brief after the response. */
export async function uploadCallAction(companyId: string, input: z.infer<typeof callSchema>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ctx = await managed(companyId);
  if (!ctx) return { ok: false, error: "Not found." };
  const parsed = callSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something about that upload wasn't right. Try again." };
  const r = await createCall(ctx.user, ctx.company, parsed.data);
  if (!r.ok) return r;
  after(() => processCall(r.id));
  refresh(companyId);
  return { ok: true, id: r.id };
}

export async function retryCallAction(companyId: string, callId: string): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(callId).success) return NOT_FOUND;
  if (!(await claimCallRetry(ctx.company, callId))) return { ok: false, error: "This call is still being processed." };
  after(() => processCall(callId));
  refresh(companyId);
  return { ok: true };
}

/** Saves a corrected transcript and rewrites the brief from it (items already acted on are kept). */
export async function saveTranscriptAction(companyId: string, callId: string, _prev: Result | null, form: FormData): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(callId).success) return NOT_FOUND;
  const r = await saveTranscript(ctx.company, callId, str(form, "transcript"));
  if (!r.ok) return r;
  after(() => processCall(callId));
  refresh(companyId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Advisor Briefs
// ---------------------------------------------------------------------------

/** (Re)writes a conversation's brief now: the "Refresh brief" / "Try again" button. */
export async function refreshConversationBriefAction(companyId: string, conversationId: string): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(conversationId).success) return NOT_FOUND;
  const id = await claimConversationBrief(ctx.company, conversationId, { force: true });
  if (!id) return { ok: false, error: "The brief is already being written." };
  after(() => writeBrief(id));
  refresh(companyId);
  return { ok: true };
}

const sectionSchema = z.enum(["learned", "clarify", "opportunities", "nextSteps"]);

export async function briefItemStateAction(companyId: string, briefId: string, section: string, itemId: string, state: "open" | "confirmed" | "dismissed"): Promise<Result> {
  const ctx = await managed(companyId);
  const s = sectionSchema.safeParse(section);
  if (!ctx || !s.success || !z.uuid().safeParse(briefId).success) return NOT_FOUND;
  const r = await updateBriefItem(ctx.user, ctx.company, briefId, s.data, z.string().max(64).parse(itemId), { state: z.enum(["open", "confirmed", "dismissed"]).parse(state) });
  if (r.ok) refresh(companyId);
  return r;
}

export async function briefItemTextAction(companyId: string, briefId: string, section: string, itemId: string, text: string): Promise<Result> {
  const ctx = await managed(companyId);
  const s = sectionSchema.safeParse(section);
  if (!ctx || !s.success || !z.uuid().safeParse(briefId).success) return NOT_FOUND;
  const r = await updateBriefItem(ctx.user, ctx.company, briefId, s.data, z.string().max(64).parse(itemId), { text: z.string().max(1000).parse(text) });
  if (r.ok) refresh(companyId);
  return r;
}

export async function briefSummaryAction(companyId: string, briefId: string, text: string): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(briefId).success) return NOT_FOUND;
  const r = await updateSummaryText(ctx.user, ctx.company, briefId, z.string().max(2000).parse(text));
  if (r.ok) refresh(companyId);
  return r;
}

/** Confirm (as heard, or edited), or dismiss, a metric update proposed by a brief. */
export async function metricUpdateAction(companyId: string, briefId: string, itemId: string, _prev: Result | null, form: FormData): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(briefId).success) return NOT_FOUND;
  const decision = str(form, "decision");
  if (decision === "dismiss") {
    const r = await decideMetricUpdate(ctx.user, ctx.company, briefId, z.string().max(64).parse(itemId), { kind: "dismiss" });
    if (r.ok) refresh(companyId);
    return r;
  }
  const rawValue = str(form, "value");
  const value = rawValue ? parseFigure(rawValue) : undefined;
  if (value === null) return { ok: false, error: "Enter the figure as a number, e.g. $1.2M or 104%." };
  const period = form.has("period") ? str(form, "period") || null : undefined;
  const r = await decideMetricUpdate(ctx.user, ctx.company, briefId, z.string().max(64).parse(itemId), { kind: "confirm", value, period });
  if (r.ok) refresh(companyId);
  return r;
}

// ---------------------------------------------------------------------------
// Growth Plan
// ---------------------------------------------------------------------------

/** A Growth Plan commitment from a brief item (prefilled) or typed in on the Growth Plan. */
export async function createPlanItemAction(companyId: string, from: { briefId: string; section: string; itemId: string } | null, _prev: Result | null, form: FormData): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx) return NOT_FOUND;
  const projectChoice = str(form, "project");
  const project = projectChoice && projectChoice !== "new" ? ({ kind: "existing", id: projectChoice } as const) : ({ kind: "new", name: str(form, "projectName") } as const);
  if (project.kind === "existing" && !z.uuid().safeParse(project.id).success) return { ok: false, error: "Pick a project." };
  const src = from ? z.object({ briefId: z.uuid(), section: z.enum(["opportunities", "nextSteps", "clarify", "learned"]), itemId: z.string().max(64) }).safeParse(from) : null;
  if (src && !src.success) return NOT_FOUND;
  const r = await createPlanItem(ctx.user, ctx.company, {
    project,
    title: str(form, "title"),
    owner: str(form, "owner"),
    dueOn: str(form, "dueOn") || null,
    measure: str(form, "measure") || null,
    from: src?.data ?? null,
  });
  if (r.ok) refresh(companyId);
  return r.ok ? { ok: true } : r;
}

/** Tick a Growth Plan action done, drop it, or reopen it. */
export async function commitmentStatusAction(companyId: string, commitmentId: string, status: "open" | "done" | "dropped"): Promise<Result> {
  const ctx = await managed(companyId);
  if (!ctx || !z.uuid().safeParse(commitmentId).success) return NOT_FOUND;
  const r = await setCommitmentStatus(ctx.user, ctx.company, commitmentId, z.enum(["open", "done", "dropped"]).parse(status));
  if (r.ok) refresh(companyId);
  return r;
}
