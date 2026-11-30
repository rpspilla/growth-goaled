/** Adopting an AI answer (Nov 30, 2026): from a founder conversation or an evaluation, the review list, and who may adopt (PGlite). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { adoptAnswer, getIntelligence, reviewedAnswers, saveCroProfile, setCroProfileAdmin, setIntelligenceStatus, unbacked, unbackedAnswers } from "@/lib/data/cro";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let admin: User;
let ana: User; // CRO Ana's login
let ben: User; // CRO Ben's login
let advisor: User; // an advisor with no CRO profile
let co: Company;
let sample: Company;
let anaCro: string;

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const instance = drizzle(new PGlite(), { schema: await import("@/lib/db/schema") });
  await migrate(instance, { migrationsFolder: "drizzle" });
  h.db = instance as unknown as Record<string | symbol, unknown>;
}, 60_000);

/** A founder conversation with one AI answer; `used` is the records it drew on. */
async function answer(company: Company, title: string, content: string, used: string[] | null = null) {
  const [c] = await db().insert(schema.conversations).values({ companyId: company.id, topic: "hiring", title }).returning();
  const [m] = await db().insert(schema.conversationMessages).values({ conversationId: c!.id, role: "assistant", content, intelligenceIds: used }).returning();
  return m!.id;
}

beforeEach(async () => {
  for (const t of [schema.evalResults, schema.evalRuns, schema.evalScenarios, schema.croIntelligenceContributors, schema.croIntelligence, schema.conversationMessages, schema.conversations, schema.croProfiles, schema.events, schema.companies, schema.users]) await db().delete(t);
  [admin, ana, ben, advisor] = (await db()
    .insert(schema.users)
    .values([
      { email: "admin@gg.test", authUserId: "admin", role: "admin" },
      { email: "ana@gg.test", authUserId: "ana", role: "advisor", name: "Ana" },
      { email: "ben@gg.test", authUserId: "ben", role: "advisor", name: "Ben" },
      { email: "adv@gg.test", authUserId: "adv", role: "advisor" },
    ])
    .returning()) as [User, User, User, User];
  [co, sample] = (await db()
    .insert(schema.companies)
    .values([
      { name: "Acme Robotics", stage: "Seed", industry: "SaaS" },
      { name: "Sample Co", isSample: true },
    ])
    .returning()) as [Company, Company];
  const a = await saveCroProfile(admin, null, { name: "Ana Alvarez", bio: "Two-time Seed-stage CRO." });
  const b = await saveCroProfile(admin, null, { name: "Ben Brooks", bio: "Scaled sales orgs." });
  if (!a.ok || !b.ok) throw new Error("setup");
  anaCro = a.id;
  await setCroProfileAdmin(admin, anaCro, { status: "published", inCollective: true, userId: ana.id });
  await setCroProfileAdmin(admin, b.id, { status: "published", inCollective: true, userId: ben.id });
});

describe("adopting an answer from a founder conversation", () => {
  it("becomes the CRO's own record, as they edited it, submitted for review; the company is never named", async () => {
    const id = await answer(co, "Should Acme Robotics hire a VP of Sales?", "Not yet. Acme Robotics should prove the motion first.");
    const r = await adoptAnswer(ana, { kind: "message", company: co, messageId: id }, { answer: "Not yet. Acme Robotics should close 20 deals the same way first." });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const rec = (await getIntelligence(r.id))!;
    expect(rec).toMatchObject({ type: "scenario", primaryCroId: anaCro, status: "submitted", classification: "individual", fromMessageId: id, source: "Adopted from a Rally answer" });
    expect(rec.title).toBe("Adopted: Should the company hire a VP of Sales?");
    expect(rec.content).toContain("Answer: Not yet. the company should close 20 deals the same way first.");
    expect(rec.content).not.toMatch(/Acme Robotics/);
    expect(rec.stances).toEqual([expect.objectContaining({ croId: anaCro, stance: "author" })]);
    expect(rec.stages).toEqual(["Seed"]);
    expect(rec.industries).toEqual(["SaaS"]);
    const [ev] = await db().select().from(schema.events).where(eq(schema.events.name, "cro_answer_adopted"));
    expect(ev?.props).toEqual({ from: "message" });
  });

  it("needs a CRO profile, an answer, and is adopted once per CRO", async () => {
    const id = await answer(co, "Q", "A");
    expect(await adoptAnswer(advisor, { kind: "message", company: co, messageId: id }, { answer: "A" })).toMatchObject({ ok: false, error: expect.stringContaining("CRO profile") });
    expect(await adoptAnswer(ana, { kind: "message", company: co, messageId: id }, { answer: "  " })).toMatchObject({ ok: false });
    expect((await adoptAnswer(ana, { kind: "message", company: co, messageId: id }, { answer: "A" })).ok).toBe(true);
    expect(await adoptAnswer(ana, { kind: "message", company: co, messageId: id }, { answer: "A again" })).toMatchObject({ ok: false, error: expect.stringContaining("already adopted") });
    // Another CRO may adopt the same answer as their own position.
    expect((await adoptAnswer(ben, { kind: "message", company: co, messageId: id }, { answer: "A, my way" })).ok).toBe(true);
  });

  it("only adopts AI answers of that company", async () => {
    const id = await answer(sample, "Q", "A");
    expect(await adoptAnswer(ana, { kind: "message", company: co, messageId: id }, { answer: "A" })).toMatchObject({ ok: false, error: "That answer wasn't found." });
    const [c] = await db().insert(schema.conversations).values({ companyId: co.id, topic: "hiring", title: "Q" }).returning();
    const [founderMsg] = await db().insert(schema.conversationMessages).values({ conversationId: c!.id, role: "user", content: "Hi" }).returning();
    expect(await adoptAnswer(ana, { kind: "message", company: co, messageId: founderMsg!.id }, { answer: "A" })).toMatchObject({ ok: false });
  });

  it("is validated by someone other than its author, like any record", async () => {
    const id = await answer(co, "Q", "A");
    const r = await adoptAnswer(ana, { kind: "message", company: co, messageId: id }, { answer: "A" });
    if (!r.ok) throw new Error(r.error);
    expect((await setIntelligenceStatus(ana, r.id, "validated")).ok).toBe(false);
    expect((await setIntelligenceStatus(admin, r.id, "validated")).ok).toBe(true);
  });
});

describe("the review list of answers with no CRO judgment", () => {
  it("lists unbacked answers no CRO has adopted or corrected; leaves out backed answers and sample companies", async () => {
    expect(unbacked(null)).toBe(true);
    expect(unbacked([])).toBe(true);
    expect(unbacked(["x"])).toBe(false);
    const open = await answer(co, "Open question", "An answer");
    await answer(co, "Backed question", "An answer", ["00000000-0000-4000-8000-000000000001"]);
    await answer(sample, "Sample question", "An answer");
    const adopted = await answer(co, "Adopted question", "An answer");
    await adoptAnswer(ana, { kind: "message", company: co, messageId: adopted }, { answer: "Mine" });

    const list = await unbackedAnswers(admin);
    expect(list.map((a) => a.messageId)).toEqual([open]);
    expect(list[0]).toMatchObject({ company: "Acme Robotics", question: "Open question", companyId: co.id });
    const reviewed = await reviewedAnswers([open, adopted]);
    expect(reviewed.has(open)).toBe(false);
    expect(reviewed.get(adopted)).toMatchObject({ type: "scenario", cro: "Ana Alvarez" });
  });

  it("advisors see only their companies; admins see all", async () => {
    await answer(co, "Open question", "An answer");
    expect(await unbackedAnswers(ben)).toEqual([]);
    await db().update(schema.companies).set({ advisorId: ben.id }).where(eq(schema.companies.id, co.id));
    expect((await unbackedAnswers(ben)).length).toBe(1);
  });
});

describe("adopting an evaluation answer", () => {
  it("becomes the CRO's answer to that workbook scenario, once", async () => {
    const [s] = await db().insert(schema.evalScenarios).values({ key: "GG-034", category: "Pricing & Revenue", stage: "Seed", situation: "Founder believes prices are too low but has no pricing data.", question: "How would you evaluate pricing?" }).returning();
    const [run] = await db().insert(schema.evalRuns).values({ croId: anaCro, scenarioIds: [s!.id], methodologyVersion: "test" }).returning();
    const [res] = await db().insert(schema.evalResults).values({ runId: run!.id, scenarioId: s!.id, answer: { reply: "Run a price test on new deals.", card: null, used: [] } }).returning();

    const r = await adoptAnswer(ana, { kind: "eval", resultId: res!.id }, { answer: "Test a higher price on the next ten new deals." });
    if (!r.ok) throw new Error(r.error);
    const rec = (await getIntelligence(r.id))!;
    expect(rec).toMatchObject({ type: "scenario", primaryCroId: anaCro, status: "submitted", sourceKey: "GG-034", category: "Pricing & Revenue", title: "GG-034: How would you evaluate pricing?" });
    expect(rec.content).toContain("Founder situation (Seed): Founder believes prices are too low");
    expect(rec.content).toContain("Answer: Test a higher price on the next ten new deals.");
    expect(rec.expertise).toEqual(["pricing"]);
    expect(await adoptAnswer(ana, { kind: "eval", resultId: res!.id }, { answer: "Again" })).toMatchObject({ ok: false, error: expect.stringContaining("GG-034") });
  });
});
