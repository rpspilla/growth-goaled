import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, lt, or } from "drizzle-orm";
import { get } from "@vercel/blob";
import { db, schema } from "@/lib/db";
import type { AdvisorBrief, Company, RecordedCall, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { writeBriefWithAi, type BriefInput } from "@/lib/ai/brief";
import { aiProblemForStaff, isAiConfigError } from "@/lib/ai/config";
import { transcribeRecording, VoiceError } from "@/lib/ai/voice";
import { callBlobPrefix } from "@/lib/calls";
import { clock, toContent, type BriefContent, type ItemState, type Section } from "@/lib/briefs";
import { formatMetric } from "@/lib/metrics";
import { measuredAs } from "@/lib/primary-metrics";
import { primarySlots, recordValue } from "./primary-metrics";
import { postAdvisorNote } from "./chat";
import { today, type Result } from "./projects";

/**
 * Advisor workspace (Dec 3, 2026): recorded calls and the Advisor Brief written after every Rally
 * conversation and uploaded call. A brief only ever proposes; the advisor confirms metric updates,
 * edits or dismisses items, and turns opportunities and next steps into Growth Plan commitments.
 */

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
const clean = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || null;
/** A brief left "generating" this long has died (the function was stopped); it may be started again. */
const STUCK_MS = 6 * 60 * 1000;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export type BriefListItem = AdvisorBrief & { title: string; kind: "conversation" | "call"; at: Date; href: string };

/** The company's briefs (newest interaction first), each with the interaction it belongs to. */
export async function listBriefs(company: Pick<Company, "id">, limit = 20): Promise<BriefListItem[]> {
  const rows = await db
    .select({ b: schema.advisorBriefs, convTitle: schema.conversations.title, convAt: schema.conversations.updatedAt, callTitle: schema.recordedCalls.title, callOn: schema.recordedCalls.heldOn })
    .from(schema.advisorBriefs)
    .leftJoin(schema.conversations, eq(schema.conversations.id, schema.advisorBriefs.conversationId))
    .leftJoin(schema.recordedCalls, eq(schema.recordedCalls.id, schema.advisorBriefs.callId))
    .where(eq(schema.advisorBriefs.companyId, company.id))
    .orderBy(desc(schema.advisorBriefs.updatedAt))
    .limit(limit);
  const base = `/advisor/companies/${company.id}`;
  return rows
    .map(({ b, convTitle, convAt, callTitle, callOn }) =>
      b.callId
        ? { ...b, title: callTitle ?? "Recorded call", kind: "call" as const, at: callOn ? new Date(`${callOn}T12:00:00Z`) : b.createdAt, href: `${base}/calls/${b.callId}` }
        : { ...b, title: convTitle ?? "Rally conversation", kind: "conversation" as const, at: convAt ?? b.createdAt, href: `${base}/conversations/${b.conversationId}` },
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

export async function getBrief(company: Pick<Company, "id">, ref: { conversationId: string } | { callId: string } | { id: string }): Promise<AdvisorBrief | null> {
  const where = "id" in ref ? eq(schema.advisorBriefs.id, ref.id) : "callId" in ref ? eq(schema.advisorBriefs.callId, ref.callId) : eq(schema.advisorBriefs.conversationId, ref.conversationId);
  const [b] = await db.select().from(schema.advisorBriefs).where(and(where, eq(schema.advisorBriefs.companyId, company.id))).limit(1);
  return b ?? null;
}

export async function listCalls(company: Pick<Company, "id">, limit = 50): Promise<RecordedCall[]> {
  return db.select().from(schema.recordedCalls).where(eq(schema.recordedCalls.companyId, company.id)).orderBy(desc(schema.recordedCalls.heldOn), desc(schema.recordedCalls.createdAt)).limit(limit);
}

export async function getCall(company: Pick<Company, "id">, callId: string): Promise<RecordedCall | null> {
  const [c] = await db.select().from(schema.recordedCalls).where(and(eq(schema.recordedCalls.id, callId), eq(schema.recordedCalls.companyId, company.id))).limit(1);
  return c ?? null;
}

// ---------------------------------------------------------------------------
// Writing a brief
// ---------------------------------------------------------------------------

async function latestMessageAt(conversationId: string): Promise<Date | null> {
  const [m] = await db
    .select({ at: schema.conversationMessages.createdAt })
    .from(schema.conversationMessages)
    .where(eq(schema.conversationMessages.conversationId, conversationId))
    .orderBy(desc(schema.conversationMessages.createdAt))
    .limit(1);
  return m?.at ?? null;
}

/** True when a brief can be (re)started now: none yet, failed, out of date, or stuck. */
export function briefNeedsWriting(b: Pick<AdvisorBrief, "status" | "coversUntil" | "startedAt"> | null, newest: Date | null, now = new Date()): boolean {
  if (!b) return true;
  if (b.status === "generating") return !b.startedAt || now.getTime() - b.startedAt.getTime() > STUCK_MS;
  if (b.status === "failed") return false; // retried explicitly, so a broken key doesn't loop on every visit
  return Boolean(newest && (!b.coversUntil || newest > b.coversUntil));
}

/**
 * Marks a conversation's brief as being written when it's missing or out of date (new messages
 * since), and returns its id so the caller can write it in the background; null when nothing to do.
 */
export async function claimConversationBrief(company: Pick<Company, "id">, conversationId: string, opts: { force?: boolean } = {}): Promise<string | null> {
  const [conv] = await db.select({ id: schema.conversations.id }).from(schema.conversations).where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.companyId, company.id))).limit(1);
  if (!conv) return null;
  const newest = await latestMessageAt(conv.id);
  if (!newest) return null;
  const existing = await getBrief(company, { conversationId: conv.id });
  if (!existing) {
    const [b] = await db.insert(schema.advisorBriefs).values({ companyId: company.id, conversationId: conv.id, status: "generating", startedAt: new Date() }).onConflictDoNothing().returning({ id: schema.advisorBriefs.id });
    return b?.id ?? null;
  }
  if (!(opts.force && existing.status !== "generating") && !briefNeedsWriting(existing, newest)) return null;
  // Claim it atomically so two visits don't both write it.
  const [claimed] = await db
    .update(schema.advisorBriefs)
    .set({ status: "generating", startedAt: new Date(), error: null })
    .where(and(eq(schema.advisorBriefs.id, existing.id), or(eq(schema.advisorBriefs.status, "ready"), eq(schema.advisorBriefs.status, "failed"), lt(schema.advisorBriefs.startedAt, new Date(Date.now() - STUCK_MS)))))
    .returning({ id: schema.advisorBriefs.id });
  return claimed?.id ?? null;
}

/**
 * Claims the briefs of recent conversations that have none yet or have new messages (up to `max`),
 * so opening the company brings every recent interaction's brief up to date in the background.
 */
export async function claimRecentBriefs(company: Pick<Company, "id">, opts: { days?: number; max?: number } = {}): Promise<string[]> {
  const since = new Date(Date.now() - (opts.days ?? 30) * 86_400_000);
  const recent = await db
    .select({ id: schema.conversations.id, updatedAt: schema.conversations.updatedAt })
    .from(schema.conversations)
    .where(and(eq(schema.conversations.companyId, company.id), gte(schema.conversations.updatedAt, since)))
    .orderBy(desc(schema.conversations.updatedAt))
    .limit(opts.max ?? 5);
  const claimed: string[] = [];
  for (const c of recent) {
    const id = await claimConversationBrief(company, c.id);
    if (id) claimed.push(id);
  }
  return claimed;
}

async function conversationSource(conversationId: string): Promise<{ title: string; text: string; until: Date | null }> {
  const [conv] = await db.select().from(schema.conversations).where(eq(schema.conversations.id, conversationId)).limit(1);
  const messages = await db.select().from(schema.conversationMessages).where(eq(schema.conversationMessages.conversationId, conversationId)).orderBy(schema.conversationMessages.createdAt);
  const recIds = messages.flatMap((m) => (m.recommendationId ? [m.recommendationId] : []));
  const recs = recIds.length ? await db.select().from(schema.recommendations).where(inArray(schema.recommendations.id, recIds)) : [];
  const card = new Map(recs.map((r) => [r.id, r.card]));
  const who = { user: "Founder", assistant: "Rally (AI CRO)", advisor: "Advisor" } as const;
  const text = messages
    .map((m) => {
      const c = m.recommendationId ? card.get(m.recommendationId) : undefined;
      return `${who[m.role]}: ${m.content}${c ? `\n[Decision card] ${c.takeaway} Recommendation: ${c.recommendation}` : ""}`;
    })
    .join("\n\n");
  return { title: conv?.title ?? "Rally conversation", text, until: messages.at(-1)?.createdAt ?? null };
}

async function companyContextFor(company: Company, excludeBriefId: string): Promise<BriefInput["company"]> {
  const [slots, open, recent] = await Promise.all([
    primarySlots(company),
    db.select({ title: schema.commitments.title, owner: schema.commitments.owner }).from(schema.commitments).where(and(eq(schema.commitments.companyId, company.id), eq(schema.commitments.status, "open"))).limit(20),
    db.select({ id: schema.advisorBriefs.id, content: schema.advisorBriefs.content }).from(schema.advisorBriefs).where(and(eq(schema.advisorBriefs.companyId, company.id), isNotNull(schema.advisorBriefs.content))).orderBy(desc(schema.advisorBriefs.updatedAt)).limit(6),
  ]);
  return {
    name: company.name,
    stage: company.stage,
    industry: company.industry,
    summary: company.advisorSummary,
    confirmed: slots.flatMap((s) => (s.current ? [`${s.label}: ${s.current.measuredAs} ${s.current.formatted}${s.current.period ? ` (${s.current.period})` : ""}`] : [])),
    commitments: open.map((c) => `${c.title} (${c.owner})`),
    known: recent.filter((r) => r.id !== excludeBriefId).flatMap((r) => (r.content?.learned ?? []).filter((l) => l.state !== "dismissed").map((l) => l.text)).slice(0, 20),
  };
}

/** Keeps what the advisor already acted on when a brief is rewritten (new messages in the conversation). */
export function mergeBrief(fresh: BriefContent, previous: BriefContent | null | undefined): BriefContent {
  if (!previous) return fresh;
  const keep = <T extends { state: ItemState }>(section: T[], text: (x: T) => string, next: T[]) => {
    const acted = section.filter((x) => x.state !== "open");
    const seen = new Set(acted.map((x) => text(x).toLowerCase()));
    return [...acted, ...next.filter((x) => !seen.has(text(x).toLowerCase()))];
  };
  return {
    summary: fresh.summary,
    learned: keep(previous.learned, (x) => x.text, fresh.learned),
    clarify: keep(previous.clarify, (x) => x.text, fresh.clarify),
    opportunities: keep(previous.opportunities, (x) => x.title, fresh.opportunities),
    nextSteps: keep(previous.nextSteps, (x) => x.text, fresh.nextSteps),
    metricUpdates: keep(previous.metricUpdates, (x) => `${x.metric}:${x.value}:${x.period ?? ""}`, fresh.metricUpdates),
    setAside: fresh.setAside,
  };
}

/** Writes (or rewrites) a brief that was claimed. Never throws: failures are stored on the brief. */
export async function writeBrief(briefId: string): Promise<void> {
  const [brief] = await db.select().from(schema.advisorBriefs).where(eq(schema.advisorBriefs.id, briefId)).limit(1);
  if (!brief) return;
  const [company] = await db.select().from(schema.companies).where(eq(schema.companies.id, brief.companyId)).limit(1);
  if (!company) return;
  try {
    let source: { title: string; text: string; until: Date | null; kind: "call" | "conversation" };
    if (brief.callId) {
      const call = await getCall(company, brief.callId);
      if (!call?.transcript) throw new Error("The call has no transcript yet.");
      source = { title: call.title, text: call.transcript, until: null, kind: "call" };
    } else if (brief.conversationId) {
      source = { ...(await conversationSource(brief.conversationId)), kind: "conversation" };
    } else return;
    if (!source.text.trim()) throw new Error("There's nothing in this interaction to brief on yet.");
    const result = await writeBriefWithAi({ kind: source.kind, title: source.title, source: source.text, company: await companyContextFor(company, brief.id) });
    const content = mergeBrief(toContent(result.output, source.text, randomUUID), brief.content);
    await db
      .update(schema.advisorBriefs)
      .set({ status: "ready", content, coversUntil: source.until, error: null, model: result.model, tokensIn: result.tokensIn, tokensOut: result.tokensOut, reviewedAt: null })
      .where(eq(schema.advisorBriefs.id, brief.id));
    await track("brief_written", { companyId: company.id, props: { kind: source.kind, metricUpdates: content.metricUpdates.length, setAside: content.setAside.length } });
  } catch (err) {
    console.error("[briefs] Writing the brief failed", err);
    const message = isAiConfigError(err) ? aiProblemForStaff(err) : err instanceof Error ? err.message.slice(0, 500) : "Writing the brief failed.";
    await db.update(schema.advisorBriefs).set({ status: "failed", error: message }).where(eq(schema.advisorBriefs.id, brief.id));
  }
}

/**
 * The advisor opens a new Rally conversation with the founder: a thread that starts with the
 * advisor's message. The founder is emailed and replies in Rally; the AI CRO follows the advisor's lead.
 */
export async function startAdvisorConversation(advisor: Pick<User, "id" | "name" | "email">, company: Pick<Company, "id" | "name">, input: { title: string; message: string }, appUrl: string): Promise<Result<{ id: string }>> {
  const title = clean(input.title, 120);
  if (!title) return { ok: false, error: "Give the conversation a subject." };
  if (!clean(input.message, 4000)) return { ok: false, error: "Write the first message." };
  const [conv] = await db.insert(schema.conversations).values({ companyId: company.id, userId: advisor.id, topic: "other", title, croId: null }).returning({ id: schema.conversations.id });
  const sent = await postAdvisorNote(advisor, company, conv!.id, input.message, appUrl);
  if (!sent.ok) {
    await db.delete(schema.conversations).where(eq(schema.conversations.id, conv!.id));
    return sent;
  }
  await track("conversation_started", { userId: advisor.id, companyId: company.id, props: { topic: "other", by: "advisor" } });
  return { ok: true, id: conv!.id };
}

// ---------------------------------------------------------------------------
// Recorded calls
// ---------------------------------------------------------------------------


export type CallInput = {
  title: string;
  heldOn: string;
  recording?: { blobUrl: string; pathname: string; filename: string; mime: string | null; size: number } | null;
  transcript?: string | null;
  transcriptSource?: "pasted" | "file" | null;
};

export const MAX_TRANSCRIPT_CHARS = 400_000;

/** The uploaded blob sits under this company's call folder (the URL's path is the pathname the upload token allowed). */
export function uploadBelongs(rec: { blobUrl: string; pathname: string }, companyId: string): boolean {
  if (rec.blobUrl.startsWith("e2e://")) return rec.pathname.startsWith(callBlobPrefix(companyId));
  try {
    return rec.pathname.startsWith(callBlobPrefix(companyId)) && decodeURIComponent(new URL(rec.blobUrl).pathname) === `/${rec.pathname}`;
  } catch {
    return false;
  }
}

/** Registers an uploaded call (a recording, or a transcript pasted or from a file). The caller processes it in the background. */
export async function createCall(user: Pick<User, "id">, company: Pick<Company, "id">, input: CallInput): Promise<Result<{ id: string }>> {
  const title = clean(input.title, 160);
  if (!title) return { ok: false, error: "Give the call a name." };
  if (!isDay(input.heldOn) || input.heldOn > today()) return { ok: false, error: "Pick the date the call took place." };
  const transcript = clean(input.transcript, MAX_TRANSCRIPT_CHARS);
  const rec = input.recording ?? null;
  if (!rec && !transcript) return { ok: false, error: "Add the recording, or paste the transcript." };
  if (rec && !uploadBelongs(rec, company.id)) return { ok: false, error: "That upload doesn't belong to this company." };
  const [row] = await db
    .insert(schema.recordedCalls)
    .values({
      companyId: company.id,
      title,
      heldOn: input.heldOn,
      blobUrl: rec?.blobUrl ?? null,
      filename: rec?.filename.slice(0, 200) ?? null,
      mime: rec?.mime ?? null,
      size: rec?.size ?? null,
      transcript,
      transcriptSource: transcript ? (input.transcriptSource ?? "pasted") : null,
      status: "uploaded",
      uploadedBy: user.id,
    })
    .returning({ id: schema.recordedCalls.id });
  await track("call_uploaded", { userId: user.id, companyId: company.id, props: { recording: Boolean(rec), transcript: Boolean(transcript) } });
  return { ok: true, id: row!.id };
}

async function recordingBytes(blobUrl: string): Promise<Uint8Array> {
  const blob = await get(blobUrl, { access: "private" });
  if (!blob?.stream) throw new Error("The recording is no longer available.");
  return new Uint8Array(await new Response(blob.stream).arrayBuffer());
}

/**
 * Accept → transcribe → brief: transcribes the recording when there's no transcript yet, then
 * writes the call's Advisor Brief. Never throws; a failure is stored on the call (and can be retried).
 */
export async function processCall(callId: string, deps: { bytes?: (url: string) => Promise<Uint8Array> } = {}): Promise<void> {
  const [call] = await db.select().from(schema.recordedCalls).where(eq(schema.recordedCalls.id, callId)).limit(1);
  if (!call) return;
  try {
    if (!call.transcript) {
      if (!call.blobUrl) throw new Error("There's no recording or transcript for this call.");
      await db.update(schema.recordedCalls).set({ status: "transcribing", error: null }).where(eq(schema.recordedCalls.id, call.id));
      const bytes = await (deps.bytes ?? recordingBytes)(call.blobUrl);
      const t = await transcribeRecording({ filename: call.filename ?? "call.mp3", type: call.mime ?? "audio/mpeg", bytes }, clock);
      await db.update(schema.recordedCalls).set({ transcript: t.text, transcriptSource: "recording", durationSeconds: t.seconds }).where(eq(schema.recordedCalls.id, call.id));
    }
    await db.update(schema.recordedCalls).set({ status: "analyzing", error: null }).where(eq(schema.recordedCalls.id, call.id));
    const [b] = await db
      .insert(schema.advisorBriefs)
      .values({ companyId: call.companyId, callId: call.id, status: "generating", startedAt: new Date() })
      .onConflictDoUpdate({ target: schema.advisorBriefs.callId, set: { status: "generating", startedAt: new Date(), error: null } })
      .returning({ id: schema.advisorBriefs.id });
    await writeBrief(b!.id);
    const [after] = await db.select({ status: schema.advisorBriefs.status, error: schema.advisorBriefs.error }).from(schema.advisorBriefs).where(eq(schema.advisorBriefs.id, b!.id)).limit(1);
    await db
      .update(schema.recordedCalls)
      .set(after?.status === "ready" ? { status: "ready", error: null } : { status: "failed", error: after?.error ?? "Writing the brief failed." })
      .where(eq(schema.recordedCalls.id, call.id));
  } catch (err) {
    console.error("[calls] Processing failed", err);
    const message = err instanceof VoiceError ? err.message : err instanceof Error ? err.message.slice(0, 500) : "Processing the call failed.";
    await db.update(schema.recordedCalls).set({ status: "failed", error: message }).where(eq(schema.recordedCalls.id, call.id));
  }
}

/** Starts a failed or stuck call again; true when the caller should process it. */
export async function claimCallRetry(company: Pick<Company, "id">, callId: string): Promise<boolean> {
  const call = await getCall(company, callId);
  if (!call) return false;
  const stuck = (call.status === "transcribing" || call.status === "analyzing" || call.status === "uploaded") && Date.now() - call.updatedAt.getTime() > STUCK_MS;
  if (call.status !== "failed" && !stuck) return false;
  await db.update(schema.recordedCalls).set({ status: "uploaded", error: null }).where(eq(schema.recordedCalls.id, call.id));
  return true;
}

/** Saves a corrected transcript; the brief is rewritten from it by the caller. */
export async function saveTranscript(company: Pick<Company, "id">, callId: string, text: string): Promise<Result> {
  const t = clean(text, MAX_TRANSCRIPT_CHARS);
  if (!t) return { ok: false, error: "The transcript is empty." };
  const call = await getCall(company, callId);
  if (!call) return { ok: false, error: "That call wasn't found." };
  await db.update(schema.recordedCalls).set({ transcript: t, status: "uploaded", error: null }).where(eq(schema.recordedCalls.id, call.id));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// The advisor's edits
// ---------------------------------------------------------------------------

type AnyItem = { id: string; state: ItemState };

async function mutate(user: Pick<User, "id">, company: Pick<Company, "id">, briefId: string, fn: (c: BriefContent) => string | null): Promise<Result> {
  const brief = await getBrief(company, { id: briefId });
  if (!brief?.content) return { ok: false, error: "That brief wasn't found." };
  const content = structuredClone(brief.content);
  const error = fn(content);
  if (error) return { ok: false, error };
  await db.update(schema.advisorBriefs).set({ content, editedBy: user.id, reviewedAt: new Date() }).where(eq(schema.advisorBriefs.id, brief.id));
  return { ok: true };
}

const find = (c: BriefContent, section: Section, itemId: string) => (c[section] as AnyItem[]).find((x) => x.id === itemId);

export type ItemPatch = { text?: string; state?: "open" | "confirmed" | "dismissed" };

/** Edit an item's words, or confirm / dismiss / reopen it. */
export async function updateBriefItem(user: Pick<User, "id">, company: Pick<Company, "id">, briefId: string, section: Exclude<Section, "metricUpdates">, itemId: string, patch: ItemPatch): Promise<Result> {
  const r = await mutate(user, company, briefId, (c) => {
    const item = find(c, section, itemId) as (AnyItem & { text?: string; title?: string; detail?: string }) | undefined;
    if (!item) return "That item wasn't found.";
    if (item.state === "added" && patch.state) return "That item is already in the Growth Plan.";
    if (patch.text !== undefined) {
      const t = clean(patch.text, 400);
      if (!t) return "Write something, or dismiss it instead.";
      if (section === "opportunities") item.title = t.slice(0, 120);
      else item.text = t;
    }
    if (patch.state) item.state = patch.state;
    return null;
  });
  if (r.ok) await track("brief_item_updated", { userId: user.id, companyId: company.id, props: { section, state: patch.state ?? "edited" } });
  return r;
}

export async function updateSummaryText(user: Pick<User, "id">, company: Pick<Company, "id">, briefId: string, text: string): Promise<Result> {
  return mutate(user, company, briefId, (c) => {
    const t = clean(text, 600);
    if (!t) return "The summary can't be empty.";
    c.summary = t;
    return null;
  });
}

/**
 * Confirms a metric update heard in an interaction, as heard or as edited by the advisor: it becomes
 * an accepted data point with the quote and where it was said. Dismissing keeps it in the brief only.
 */
export async function decideMetricUpdate(
  user: Pick<User, "id">,
  company: Pick<Company, "id">,
  briefId: string,
  itemId: string,
  decision: { kind: "dismiss" } | { kind: "confirm"; value?: number; period?: string | null },
): Promise<Result> {
  const brief = await getBrief(company, { id: briefId });
  const item = brief?.content?.metricUpdates.find((m) => m.id === itemId);
  if (!brief || !item) return { ok: false, error: "That update wasn't found." };
  if (item.state !== "open") return { ok: false, error: "That update was already reviewed." };
  if (decision.kind === "dismiss") {
    const r = await mutate(user, company, briefId, (c) => ((c.metricUpdates.find((m) => m.id === itemId)!.state = "dismissed"), null));
    if (r.ok) await track("metric_update_dismissed", { userId: user.id, companyId: company.id, props: { metric: item.metric, via: "brief" } });
    return r;
  }
  const edited = decision.value !== undefined && decision.value !== item.value;
  let where: string;
  if (brief.callId) {
    const call = await getCall(company, brief.callId);
    where = `Recorded call: ${call?.title ?? "call"}${item.at ? ` at ${item.at}` : ""}`;
  } else {
    const [conv] = brief.conversationId ? await db.select({ title: schema.conversations.title }).from(schema.conversations).where(eq(schema.conversations.id, brief.conversationId)).limit(1) : [];
    where = `Rally conversation: ${conv?.title ?? "conversation"}`;
  }
  const saved = await recordValue(user, company, {
    metric: item.metric,
    value: decision.value ?? item.value,
    period: decision.period !== undefined ? decision.period : item.period,
    source: `${where}${edited ? ", edited by the advisor" : ""}`,
    quote: item.quote,
    basis: edited ? "entered" : item.basis,
  });
  if (!saved.ok) return saved;
  return mutate(user, company, briefId, (c) => {
    const m = c.metricUpdates.find((x) => x.id === itemId)!;
    m.state = "confirmed";
    m.dataPointId = saved.id;
    if (decision.value !== undefined) m.value = decision.value;
    if (decision.period !== undefined) m.period = decision.period;
    return null;
  });
}

// ---------------------------------------------------------------------------
// Growth Plan items
// ---------------------------------------------------------------------------

export type PlanItemInput = {
  project: { kind: "new"; name: string } | { kind: "existing"; id: string };
  title: string;
  owner: string;
  dueOn: string | null;
  measure: string | null;
  /** The brief item it comes from, marked "added" with a link to the commitment. */
  from?: { briefId: string; section: "opportunities" | "nextSteps" | "clarify" | "learned"; itemId: string } | null;
};

/** Creates a Growth Plan commitment (in a new or open growth project), from a brief item or typed in. */
export async function createPlanItem(user: Pick<User, "id">, company: Pick<Company, "id">, input: PlanItemInput): Promise<Result<{ commitmentId: string; projectId: string }>> {
  const title = clean(input.title, 300);
  const owner = clean(input.owner, 80);
  if (!title) return { ok: false, error: "Say what will be done." };
  if (!owner) return { ok: false, error: "Say who owns it." };
  if (input.dueOn && !isDay(input.dueOn)) return { ok: false, error: "Pick a valid due date." };

  let brief: AdvisorBrief | null = null;
  if (input.from) {
    brief = await getBrief(company, { id: input.from.briefId });
    const item = brief?.content ? find(brief.content, input.from.section, input.from.itemId) : undefined;
    if (!item) return { ok: false, error: "That brief item wasn't found." };
    if (item.state === "added") return { ok: false, error: "That item is already in the Growth Plan." };
  }

  let projectId: string;
  if (input.project.kind === "existing") {
    const [p] = await db.select({ id: schema.growthProjects.id, status: schema.growthProjects.status }).from(schema.growthProjects).where(and(eq(schema.growthProjects.id, input.project.id), eq(schema.growthProjects.companyId, company.id))).limit(1);
    if (!p) return { ok: false, error: "That project wasn't found." };
    if (p.status !== "open") return { ok: false, error: "That project is completed; pick another or start a new one." };
    projectId = p.id;
  } else {
    const name = clean(input.project.name, 120);
    if (!name) return { ok: false, error: "Name the new project." };
    const [p] = await db.insert(schema.growthProjects).values({ companyId: company.id, name, startedOn: today(), conversationId: brief?.conversationId ?? null, createdBy: user.id }).returning({ id: schema.growthProjects.id });
    projectId = p!.id;
    await track("growth_project_created", { userId: user.id, companyId: company.id, props: { from: "brief" } });
  }
  const [{ next } = { next: 0 }] = await db.select({ next: schema.commitments.position }).from(schema.commitments).where(eq(schema.commitments.projectId, projectId)).orderBy(desc(schema.commitments.position)).limit(1);
  const [c] = await db
    .insert(schema.commitments)
    .values({ companyId: company.id, projectId, conversationId: brief?.conversationId ?? null, title, owner, dueOn: input.dueOn || null, measure: clean(input.measure, 300), position: next + 1, createdBy: user.id })
    .returning({ id: schema.commitments.id });
  if (input.from && brief) {
    const from = input.from;
    await mutate(user, company, brief.id, (content) => {
      const item = find(content, from.section, from.itemId) as (AnyItem & { commitmentId?: string }) | undefined;
      if (item) Object.assign(item, { state: "added", commitmentId: c!.id });
      return null;
    });
  }
  await track("growth_plan_item_created", { userId: user.id, companyId: company.id, props: { from: input.from?.section ?? "typed", newProject: input.project.kind === "new" } });
  return { ok: true, commitmentId: c!.id, projectId };
}

/** Plain-language "where it came from" for a proposed metric update. */
export const updateLabel = (m: { metric: Parameters<typeof measuredAs>[0]; value: number; period: string | null }) => `${measuredAs(m.metric)} ${formatMetric(m.metric, m.value)}${m.period ? ` (${m.period})` : ""}`;
