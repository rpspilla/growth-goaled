/** Advisor workspace (Dec 3, 2026): uploaded calls → transcript → Advisor Brief → confirmed metrics and Growth Plan items (PGlite; model and speech stubbed). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown>, brief: null as unknown, briefCalls: 0, fail: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});
vi.mock("@/lib/email", () => ({ sendEmail: async () => ({ ok: true }) }));
vi.mock("@/lib/ai/brief", async () => {
  const { fakeBriefOutput } = await import("@/lib/briefs");
  return {
    writeBriefWithAi: async (input: { source: string }) => {
      h.briefCalls++;
      if (h.fail) throw new Error("model down");
      return { output: h.brief ?? fakeBriefOutput(input.source), model: "test-model", tokensIn: 1, tokensOut: 1 };
    },
  };
});
vi.mock("@/lib/ai/voice", async (original) => {
  const actual = await original<typeof import("@/lib/ai/voice")>();
  return {
    ...actual,
    transcribeRecording: async () => ({ text: "[0:04] Speaker 1: We're at $3.1 million ARR now and net retention is 112%.", seconds: 1800 }),
  };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { briefNeedsWriting, claimConversationBrief, createCall, createPlanItem, decideMetricUpdate, getBrief, listBriefs, mergeBrief, processCall, startAdvisorConversation, updateBriefItem, writeBrief } from "@/lib/data/briefs";
import { confirmValue, dismissValue, primarySlots } from "@/lib/data/primary-metrics";
import { nextAction, workspace } from "@/lib/data/workspace";
import type { BriefContent } from "@/lib/briefs";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let advisor: User;
let co: Company;
let other: Company;

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const instance = drizzle(new PGlite(), { schema: await import("@/lib/db/schema") });
  await migrate(instance, { migrationsFolder: "drizzle" });
  h.db = instance as unknown as Record<string | symbol, unknown>;
}, 60_000);

beforeEach(async () => {
  for (const t of [schema.advisorBriefs, schema.recordedCalls, schema.commitments, schema.growthProjects, schema.dataPoints, schema.conversationMessages, schema.conversations, schema.events, schema.companyMembers, schema.companies, schema.users]) await db().delete(t);
  [advisor] = (await db().insert(schema.users).values({ email: "a@gg.test", authUserId: "a", role: "advisor", name: "Alex Advisor" }).returning()) as [User];
  [co, other] = (await db().insert(schema.companies).values([{ name: "Co", advisorId: advisor.id }, { name: "Other" }]).returning()) as [Company, Company];
  h.brief = null;
  h.briefCalls = 0;
  h.fail = false;
});

const pastedCall = async (transcript = "[0:10] Speaker 1: We finished October at $2.4 million ARR and want to raise in Q2.") => {
  const r = await createCall(advisor, co, { title: "October check-in", heldOn: "2026-11-02", transcript, transcriptSource: "pasted" });
  if (!r.ok) throw new Error(r.error);
  await processCall(r.id);
  return r.id;
};

describe("uploading a call", () => {
  it("needs a recording or a transcript, and a real date", async () => {
    expect(await createCall(advisor, co, { title: "x", heldOn: "2026-11-02" })).toMatchObject({ ok: false });
    expect(await createCall(advisor, co, { title: "x", heldOn: "2099-01-01", transcript: "hi" })).toMatchObject({ ok: false });
  });

  it("refuses a recording stored under another company's folder", async () => {
    const r = await createCall(advisor, co, { title: "x", heldOn: "2026-11-02", recording: { blobUrl: "https://blob.test/calls/" + other.id + "/a.mp3", pathname: `calls/${other.id}/a.mp3`, filename: "a.mp3", mime: "audio/mpeg", size: 10 } });
    expect(r).toMatchObject({ ok: false });
  });

  it("transcribes a recording, then writes the brief; the metric heard waits for review and changes nothing", async () => {
    const r = await createCall(advisor, co, { title: "Board prep", heldOn: "2026-11-20", recording: { blobUrl: `https://store.blob.test/calls/${co.id}/board.mp3`, pathname: `calls/${co.id}/board.mp3`, filename: "board.mp3", mime: "audio/mpeg", size: 1000 } });
    if (!r.ok) throw new Error(r.error);
    await processCall(r.id, { bytes: async () => new Uint8Array([1, 2, 3]) });
    const [call] = await db().select().from(schema.recordedCalls).where(eq(schema.recordedCalls.id, r.id));
    expect(call).toMatchObject({ status: "ready", transcriptSource: "recording", durationSeconds: 1800 });
    const brief = await getBrief(co, { callId: r.id });
    expect(brief?.status).toBe("ready");
    expect(brief?.content?.metricUpdates).toEqual([expect.objectContaining({ metric: "arr", value: 3_100_000, state: "open", slot: "revenue" })]);
    expect(await db().select().from(schema.dataPoints)).toHaveLength(0);
  });

  it("stores a failure on the call (and the brief) instead of throwing", async () => {
    h.fail = true;
    const id = await pastedCall();
    const [call] = await db().select().from(schema.recordedCalls).where(eq(schema.recordedCalls.id, id));
    expect(call?.status).toBe("failed");
    expect(call?.error).toMatch(/model down/);
  });
});

describe("confirming what a brief proposes", () => {
  it("confirming a heard figure creates an accepted data point with its source; the earlier confirmed value stays in history", async () => {
    await db().insert(schema.dataPoints).values({ companyId: co.id, metric: "arr", value: 2_000_000, unit: "usd", period: "Sep 2026", confidence: "high", status: "accepted", origin: "manual" });
    const id = await pastedCall();
    const brief = (await getBrief(co, { callId: id }))!;
    const item = brief.content!.metricUpdates[0]!;
    expect(await decideMetricUpdate(advisor, co, brief.id, item.id, { kind: "confirm", period: "Oct 2026" })).toEqual({ ok: true });
    const [revenue] = await primarySlots(co);
    expect(revenue!.current).toMatchObject({ value: 2_400_000, period: "Oct 2026", status: "accepted" });
    expect(revenue!.current!.source).toMatch(/^Recorded call: October check-in/);
    expect(revenue!.history.map((h) => h.value)).toEqual([2_000_000]);
    const after = (await getBrief(co, { id: brief.id }))!.content!.metricUpdates[0]!;
    expect(after).toMatchObject({ state: "confirmed", period: "Oct 2026" });
    expect(await decideMetricUpdate(advisor, co, brief.id, item.id, { kind: "dismiss" })).toMatchObject({ ok: false });
  });

  it("dismissing a heard figure leaves the company's data untouched", async () => {
    const id = await pastedCall();
    const brief = (await getBrief(co, { callId: id }))!;
    await decideMetricUpdate(advisor, co, brief.id, brief.content!.metricUpdates[0]!.id, { kind: "dismiss" });
    expect(await db().select().from(schema.dataPoints)).toHaveLength(0);
  });

  it("a value from a file is confirmed or dismissed explicitly, and kept either way", async () => {
    const [a, b] = await db()
      .insert(schema.dataPoints)
      .values([
        { companyId: co.id, metric: "nrr", value: 104, unit: "percent", confidence: "high", status: "proposed", origin: "extracted" },
        { companyId: co.id, metric: "nrr", value: 98, unit: "percent", confidence: "low", status: "proposed", origin: "extracted" },
      ])
      .returning();
    expect(await confirmValue(advisor, co, a!.id)).toEqual({ ok: true });
    expect(await dismissValue(advisor, co, b!.id)).toEqual({ ok: true });
    expect(await confirmValue(advisor, other, a!.id)).toMatchObject({ ok: false });
    const retention = (await primarySlots(co))[2]!;
    expect(retention.current?.value).toBe(104);
    expect(retention.dismissed.map((d) => d.value)).toEqual([98]);
    expect(await db().select().from(schema.dataPoints)).toHaveLength(2);
  });
});

describe("Growth Plan items from a brief", () => {
  it("an opportunity becomes a commitment in a new project without retyping, and is marked as added", async () => {
    const id = await pastedCall();
    const brief = (await getBrief(co, { callId: id }))!;
    const opp = brief.content!.opportunities[0]!;
    const r = await createPlanItem(advisor, co, { project: { kind: "new", name: opp.title }, title: opp.title, owner: "Alex Advisor", dueOn: "2026-12-20", measure: null, from: { briefId: brief.id, section: "opportunities", itemId: opp.id } });
    expect(r).toMatchObject({ ok: true });
    const [c] = await db().select().from(schema.commitments);
    expect(c).toMatchObject({ title: opp.title, owner: "Alex Advisor", dueOn: "2026-12-20", status: "open" });
    expect((await getBrief(co, { id: brief.id }))!.content!.opportunities[0]).toMatchObject({ state: "added", commitmentId: c!.id });
    // Twice is refused.
    expect(await createPlanItem(advisor, co, { project: { kind: "existing", id: c!.projectId }, title: "again", owner: "x", dueOn: null, measure: null, from: { briefId: brief.id, section: "opportunities", itemId: opp.id } })).toMatchObject({ ok: false });
  });

  it("brief items can be edited and dismissed; another company's brief can't be touched", async () => {
    const id = await pastedCall();
    const brief = (await getBrief(co, { callId: id }))!;
    const step = brief.content!.nextSteps[0]!;
    expect(await updateBriefItem(advisor, co, brief.id, "nextSteps", step.id, { text: "Send the template today" })).toEqual({ ok: true });
    expect(await updateBriefItem(advisor, co, brief.id, "nextSteps", step.id, { state: "dismissed" })).toEqual({ ok: true });
    expect((await getBrief(co, { id: brief.id }))!.content!.nextSteps[0]).toMatchObject({ text: "Send the template today", state: "dismissed" });
    expect(await updateBriefItem(advisor, other, brief.id, "nextSteps", step.id, { state: "open" })).toMatchObject({ ok: false });
    expect(await getBrief(other, { id: brief.id })).toBeNull();
  });
});

describe("conversation briefs", () => {
  it("are written once, and again only when there are new messages", async () => {
    const r = await startAdvisorConversation(advisor, co, { title: "Q4 hiring", message: "Let's look at the AE plan. We're at $2 million ARR I think?" }, "https://app.test");
    if (!r.ok) throw new Error(r.error);
    const first = await claimConversationBrief(co, r.id);
    expect(first).toBeTruthy();
    await writeBrief(first!);
    expect(await claimConversationBrief(co, r.id)).toBeNull();
    await db().insert(schema.conversationMessages).values({ conversationId: r.id, role: "user", content: "Sounds good.", createdAt: new Date(Date.now() + 1000) });
    const again = await claimConversationBrief(co, r.id);
    expect(again).toBe(first);
    expect(await claimConversationBrief(co, r.id)).toBeNull(); // already being written
    expect(await claimConversationBrief(other, r.id)).toBeNull();
  });

  it("keeps what the advisor already acted on when rewritten", () => {
    const base: BriefContent = { summary: "a", learned: [], clarify: [], opportunities: [{ id: "o1", title: "Intro", detail: "", help: "introduction", state: "added", commitmentId: "c" }], nextSteps: [{ id: "s1", text: "Call", owner: "advisor", dueInDays: null, state: "open" }], metricUpdates: [], setAside: [] };
    const fresh: BriefContent = { ...base, summary: "b", opportunities: [{ id: "o2", title: "intro", detail: "", help: "introduction", state: "open" }, { id: "o3", title: "Pricing", detail: "", help: "strategy", state: "open" }], nextSteps: [{ id: "s2", text: "Email", owner: "founder", dueInDays: 3, state: "open" }] };
    const merged = mergeBrief(fresh, base);
    expect(merged.summary).toBe("b");
    expect(merged.opportunities.map((o) => [o.id, o.state])).toEqual([["o1", "added"], ["o3", "open"]]);
    expect(merged.nextSteps.map((s) => s.id)).toEqual(["s2"]);
  });

  it("a failed brief isn't retried on every visit; a stuck one is", () => {
    const now = new Date("2026-12-03T12:00:00Z");
    expect(briefNeedsWriting({ status: "failed", coversUntil: null, startedAt: now }, now, now)).toBe(false);
    expect(briefNeedsWriting({ status: "generating", coversUntil: null, startedAt: new Date(now.getTime() - 10 * 60_000) }, now, now)).toBe(true);
    expect(briefNeedsWriting({ status: "generating", coversUntil: null, startedAt: new Date(now.getTime() - 60_000) }, now, now)).toBe(false);
  });
});

describe("the Overview's next action", () => {
  it("points at what needs the advisor first, then at quiet companies", async () => {
    const base = `/advisor/companies/${co.id}`;
    const empty = await workspace(co, advisor);
    expect(nextAction(empty, 0, base, "2026-12-03")).toMatchObject({ cta: "Start a conversation" });
    await pastedCall();
    const w = await workspace(co, advisor);
    expect(w.opportunities).toHaveLength(1);
    expect(nextAction(w, 0, base, "2026-12-03")).toMatchObject({ cta: "Review metrics" });
    expect((await listBriefs(co)).map((b) => b.kind)).toEqual(["call"]);
  });
});
