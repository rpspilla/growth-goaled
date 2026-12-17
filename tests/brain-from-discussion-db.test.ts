/** Add to CRO Brain from an advisor discussion (Dec 17, 2026): drafted, anonymised, attributed, validated by admins only (PGlite). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown>, draftInputs: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ get: vi.fn(), head: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});
vi.mock("@/lib/ai/discussion", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/discussion")>()),
  discussionTurn: vi.fn(async () => ({ reply: "Raise prices for new mid-market deals first; grandfather Acme Robotics Inc's existing customers for two quarters.", model: "t", tokensIn: 1, tokensOut: 1 })),
}));
vi.mock("@/lib/ai/brain-draft", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai/brain-draft")>()),
  draftBrainRecord: vi.fn(async (input: unknown) => {
    h.draftInputs.push(input);
    return { type: "decision_framework", title: "Price rises at Acme Robotics: new deals first", content: "When Acme Robotics raises prices, start with new mid-market deals and grandfather existing customers.", expertise: ["Pricing", "made up"], tags: ["Pricing", "acme robotics", "grandfathering"] };
  }),
}));

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { createDiscussion, getDiscussion, sendDiscussionMessage } from "@/lib/data/discussions";
import { brainRecordsFor, draftFromDiscussion, saveFromDiscussion, scrubCompany } from "@/lib/data/brain-from-discussion";
import { intelligenceFor } from "@/lib/data/cro";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let admin: User;
let advisor: User;
let plain: User;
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
  h.draftInputs = [];
  for (const t of [schema.croIntelligence, schema.croProfiles, schema.advisorDiscussions, schema.events, schema.companies, schema.users]) await db().delete(t);
  [admin, advisor, plain] = (await db()
    .insert(schema.users)
    .values([
      { email: "r@gg.test", authUserId: "r", role: "admin", name: "Ryan" },
      { email: "j@gg.test", authUserId: "j", role: "advisor", name: "James" },
      { email: "p@gg.test", authUserId: "p", role: "advisor", name: "Pat" },
    ])
    .returning()) as [User, User, User];
  await db().insert(schema.croProfiles).values([
    { slug: "ryan", name: "Ryan Spillane", userId: admin.id, status: "published" },
    { slug: "james", name: "James Winn", userId: advisor.id, status: "published" },
  ]);
  [co, other] = (await db()
    .insert(schema.companies)
    .values([
      { name: "Acme Robotics Inc", stage: "Seed", industry: "AI", advisorId: admin.id },
      { name: "Other", advisorId: admin.id },
    ])
    .returning()) as [Company, Company];
});

async function discussed() {
  const id = await createDiscussion(admin, co);
  await sendDiscussionMessage(admin, co, id, "I've decided we grandfather existing customers. How should we sequence the price rise?");
  const view = (await getDiscussion(co, id))!;
  return { id, user: view.messages[0]!.id, answer: view.messages[1]!.id };
}

describe("Add to CRO Brain from a discussion", () => {
  it("scrubs the company's name, with and without its legal suffix", () => {
    expect(scrubCompany("Acme Robotics Inc and acme robotics both, not Acme Roboticsville", "Acme Robotics Inc")).toBe("the company and the company both, not Acme Roboticsville");
  });

  it("drafts from the discussion so far, anonymised, keeping only known expertise", async () => {
    const d = await discussed();
    const r = await draftFromDiscussion(admin, co, d.id, d.answer);
    expect(r).toMatchObject({ ok: true, draft: { type: "decision_framework", title: "Price rises at the company: new deals first", expertise: ["pricing"], tags: ["pricing", "the company", "grandfathering"] } });
    expect(r.ok && r.draft.content).not.toMatch(/acme/i);
    const input = h.draftInputs[0] as { turns: { role: string }[]; company: { stage: string } };
    expect(input.turns.map((t) => t.role)).toEqual(["advisor", "rally"]);
    expect(input.company.stage).toBe("Seed");
  });

  it("an admin's save validates it, attributed to their CRO profile, and Rally can then draw on it", async () => {
    const d = await discussed();
    const saved = await saveFromDiscussion(admin, co, d.id, d.answer, { type: "decision_framework", title: "Sequence price rises: new deals first", content: "Start with new mid-market deals at Acme Robotics; grandfather existing customers for two quarters, then move them at renewal.", expertise: ["pricing"], tags: ["pricing"] });
    expect(saved).toMatchObject({ ok: true, status: "validated" });
    const [rec] = await db().select().from(schema.croIntelligence).where(eq(schema.croIntelligence.id, (saved as { id: string }).id));
    expect(rec).toMatchObject({ status: "validated", validatedBy: admin.id, evidence: "experience", classification: "individual", stages: ["Seed"], industries: ["AI"], fromDiscussionMessageId: d.answer, source: "Advisor discussion in Rally" });
    expect(rec!.content).not.toMatch(/acme/i);
    const authors = await db().select().from(schema.croIntelligenceContributors).where(eq(schema.croIntelligenceContributors.recordId, rec!.id));
    expect(authors).toHaveLength(1);
    expect((await brainRecordsFor([d.answer, d.user])).get(d.answer)).toMatchObject({ id: rec!.id, status: "validated" });
    // It now reaches Rally's answers for a similar founder.
    const bundle = await intelligenceFor({ stage: "Seed", industry: "AI" }, null, { text: "How should we sequence a price rise for existing customers?", topicId: "other" });
    expect(bundle?.records.map((r) => r.id)).toContain(rec!.id);
    // Once only.
    expect(await saveFromDiscussion(admin, co, d.id, d.answer, { type: "principle", title: "x", content: "y".repeat(30), expertise: [], tags: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/already in your CRO Brain/) });
  });

  it("another advisor's save waits for review", async () => {
    const d = await discussed();
    expect(await saveFromDiscussion(advisor, co, d.id, d.answer, { type: "perspective", title: "Grandfather first", content: "Grandfather existing customers before any price rise reaches them.", expertise: [], tags: [] })).toMatchObject({ ok: true, status: "submitted" });
  });

  it("needs a CRO profile, an answer of this company's discussion, and a real record", async () => {
    const d = await discussed();
    expect(await draftFromDiscussion(plain, co, d.id, d.answer)).toMatchObject({ ok: false, error: expect.stringMatching(/CRO profile/) });
    expect(await draftFromDiscussion(admin, other, d.id, d.answer)).toMatchObject({ ok: false });
    expect(await draftFromDiscussion(admin, co, d.id, d.user)).toMatchObject({ ok: false });
    expect(await saveFromDiscussion(admin, co, d.id, d.answer, { type: "correction", title: "t", content: "c".repeat(30), expertise: [], tags: [] })).toMatchObject({ ok: false, error: "Pick the record type." });
    expect(await saveFromDiscussion(admin, co, d.id, d.answer, { type: "principle", title: "t", content: "short", expertise: [], tags: [] })).toMatchObject({ ok: false });
  });
});
