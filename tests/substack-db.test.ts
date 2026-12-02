/** Substack import into the CRO intelligence library: records, attribution, re-imports, permissions, retrieval (PGlite; AI stubbed). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown>, extractFails: new Set<string>() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});
vi.mock("@/lib/ai/substack", async (original) => {
  const actual = await original<typeof import("@/lib/ai/substack")>();
  return {
    ...actual,
    extractFromPost: async (post: import("@/lib/substack").SubstackPost) => {
      if (h.extractFails.has(post.key)) throw new Error("model overloaded");
      return actual.fakeExtract(post);
    },
  };
});

import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { intelligenceFor, saveCroProfile, setCroProfileAdmin, setIntelligenceStatus } from "@/lib/data/cro";
import { articlesForAnswers, readingsForPlan } from "@/lib/data/articles";
import { importedPostKeys, importSubstackPosts } from "@/lib/data/substack-import";
import { validateImported } from "@/lib/data/workbook-import";
import type { SubstackPost } from "@/lib/substack";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let admin: User;
let ryanLogin: User;
let jamesLogin: User;
let ryan: string;
let james: string;
let co: Company;

const post = (key: string, over: Partial<SubstackPost> = {}): SubstackPost => ({
  key,
  title: `Post ${key}`,
  subtitle: "",
  url: `https://ryan.substack.com/p/${key}`,
  date: "2026-03-04T12:00:00.000Z",
  text: "Hire your first AE only after you have closed ten deals yourself. ".repeat(10),
  paid: false,
  ...over,
});

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const instance = drizzle(new PGlite(), { schema: await import("@/lib/db/schema") });
  await migrate(instance, { migrationsFolder: "drizzle" });
  h.db = instance as unknown as Record<string | symbol, unknown>;
}, 60_000);

beforeEach(async () => {
  for (const t of [schema.croIntelligenceConflicts, schema.croIntelligenceContributors, schema.croIntelligence, schema.croProfiles, schema.events, schema.companies, schema.users]) await db().delete(t);
  [admin, ryanLogin, jamesLogin] = (await db()
    .insert(schema.users)
    .values([
      { email: "admin@gg.test", authUserId: "admin", role: "admin" },
      { email: "ryan@gg.test", authUserId: "ryan", role: "advisor" },
      { email: "james@gg.test", authUserId: "james", role: "advisor" },
    ])
    .returning()) as [User, User, User];
  const r = await saveCroProfile(admin, null, { name: "Ryan Spillane", bio: "CRO." });
  const j = await saveCroProfile(admin, null, { name: "James Winn", bio: "CRO." });
  if (!r.ok || !j.ok) throw new Error("setup");
  ryan = r.id;
  james = j.id;
  await setCroProfileAdmin(admin, ryan, { status: "published", inCollective: true, userId: ryanLogin.id });
  await setCroProfileAdmin(admin, james, { status: "published", inCollective: true, userId: jamesLogin.id });
  [co] = (await db().insert(schema.companies).values([{ name: "Zentrix", stage: "Seed", industry: "SaaS" }]).returning()) as [Company];
  h.extractFails.clear();
});

describe("importing Substack posts", () => {
  it("saves each post's records attributed to the CRO, linked to the post, submitted for review", async () => {
    const r = await importSubstackPosts(admin, { croId: ryan, posts: [post("first-ae", { text: "Close ten deals first. ".repeat(120) }), post("pricing")] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.outcomes.map((o) => [o.key, o.status, o.records])).toEqual([["first-ae", "imported", 2], ["pricing", "imported", 1]]);
    const rows = await db().select().from(schema.croIntelligence);
    expect(rows).toHaveLength(3);
    const first = rows.filter((x) => x.sourceKey?.startsWith("substack:first-ae:"));
    expect(first.map((x) => x.sourceKey).sort()).toEqual(["substack:first-ae:1", "substack:first-ae:2"]);
    expect(first[0]).toMatchObject({ sourceUrl: "https://ryan.substack.com/p/first-ae", sourceTitle: "Post first-ae", primaryCroId: ryan, status: "submitted", classification: "individual", category: "Substack", createdBy: admin.id, source: 'Substack: "Post first-ae" (https://ryan.substack.com/p/first-ae), 2026-03-04' });
    expect(first[0]!.tags).toContain("substack");
    // Records from the same post point at each other.
    expect(first[0]!.relatedIds).toEqual([first[1]!.id]);
    const authors = await db().select().from(schema.croIntelligenceContributors);
    expect(authors.every((a) => a.croId === ryan && a.stance === "author")).toBe(true);
    expect(await importedPostKeys(admin, ryan)).toEqual(expect.arrayContaining(["first-ae", "pricing"]));
    const [event] = await db().select().from(schema.events).where(eq(schema.events.name, "cro_substack_imported"));
    expect(event!.props).toMatchObject({ posts: 2, records: 3 });
  });

  it("never imports a post twice, and reports posts with no advice and failures without stopping the batch", async () => {
    await importSubstackPosts(admin, { croId: ryan, posts: [post("first-ae")] });
    h.extractFails.add("broken");
    const r = await importSubstackPosts(admin, { croId: ryan, posts: [post("first-ae"), post("no-knowledge-announcement"), post("broken")] });
    expect(r.ok && r.outcomes.map((o) => o.status)).toEqual(["already", "no_knowledge", "failed"]);
    expect(await db().select().from(schema.croIntelligence)).toHaveLength(1);
    // The failed post isn't marked imported, so a retry picks it up.
    h.extractFails.clear();
    const retry = await importSubstackPosts(admin, { croId: ryan, posts: [post("broken")] });
    expect(retry.ok && retry.outcomes[0]!.status).toBe("imported");
  });

  it("keeps each CRO's imports separate: the same post key can be imported for another CRO", async () => {
    await importSubstackPosts(admin, { croId: ryan, posts: [post("first-ae")] });
    const r = await importSubstackPosts(admin, { croId: james, posts: [post("first-ae")] });
    expect(r.ok && r.outcomes[0]!.status).toBe("imported");
    expect(await importedPostKeys(admin, james)).toEqual(["first-ae"]);
  });

  it("lets a CRO import only their own posts; an admin anyone's", async () => {
    expect(await importSubstackPosts(jamesLogin, { croId: ryan, posts: [post("x")] })).toEqual({ ok: false, error: "You can only import your own posts." });
    expect(await importedPostKeys(jamesLogin, ryan)).toBeNull();
    const own = await importSubstackPosts(ryanLogin, { croId: ryan, posts: [post("x")] });
    expect(own.ok).toBe(true);
    expect(await importSubstackPosts(admin, { croId: "00000000-0000-0000-0000-000000000000", posts: [post("y")] })).toEqual({ ok: false, error: "That CRO wasn't found." });
  });

  it("gives a series' episodes their own link titles", async () => {
    const { distinctTitles } = await import("@/lib/substack");
    const posts = distinctTitles([post("ep1", { title: "A Standup Series", subtitle: "Pipeline scrubs" }), post("ep2", { title: "A Standup Series" })]);
    await importSubstackPosts(admin, { croId: ryan, posts });
    const rows = await db().select({ key: schema.croIntelligence.sourceKey, t: schema.croIntelligence.sourceTitle }).from(schema.croIntelligence);
    expect(Object.fromEntries(rows.map((r) => [r.key, r.t]))).toEqual({ "substack:ep1:1": "A Standup Series: Pipeline scrubs", "substack:ep2:1": "A Standup Series: Test mode: A Standup Series" });
  });

  it("only handles a few posts per request", async () => {
    const r = await importSubstackPosts(admin, { croId: ryan, posts: ["a", "b", "c", "d", "e"].map((k) => post(k)) });
    expect(r.ok && r.outcomes).toHaveLength(3);
  });

  it("reaches Rally's answers in the CRO's conversations once validated, and not before", async () => {
    const r = await importSubstackPosts(ryanLogin, { croId: ryan, posts: [post("first-ae", { title: "When to hire your first AE" })] });
    if (!r.ok) throw new Error("import");
    const q = { topicId: "hiring", text: "Should I hire my first AE now?" };
    expect((await intelligenceFor(co, ryan, q))?.records ?? []).toHaveLength(0);
    // Ryan can't validate his own records; James (another CRO) can.
    expect(await validateImported(ryanLogin, r.outcomes[0]!.recordIds)).toEqual({ validated: 0, refused: 1 });
    expect(await validateImported(jamesLogin, r.outcomes[0]!.recordIds)).toEqual({ validated: 1, refused: 0 });
    const bundle = await intelligenceFor(co, ryan, q);
    expect(bundle?.records.map((x) => x.title)).toEqual(["Test mode: When to hire your first AE"]);
  });
});

describe("links to the articles", () => {
  const plan = { goal: "Hire your first AE", summary: "Prove the motion first.", days30: [{ action: "Write down how you close: first ae playbook", owner: "Founder", measure: "" }], days60: [], days90: [], risks: [], assumptions: [] };

  async function imported(croId: string, key: string, title: string) {
    const r = await importSubstackPosts(admin, { croId, posts: [post(key, { title })] });
    if (!r.ok) throw new Error("import");
    return r.outcomes[0]!.recordIds;
  }

  it("under an answer: only validated records it drew on, with their article, once each", async () => {
    const [a] = await imported(ryan, "first-ae", "When to hire your first AE");
    const [b] = await imported(ryan, "pricing", "Pricing is a sales problem");
    const messages = [{ id: "m1", intelligenceIds: [a!, b!, a!] }, { id: "m2", intelligenceIds: null }];
    expect((await articlesForAnswers(messages)).size).toBe(0); // submitted, not validated yet
    await validateImported(admin, [a!, b!]);
    const links = await articlesForAnswers(messages);
    expect(links.get("m1")).toEqual([
      { title: "When to hire your first AE", url: "https://ryan.substack.com/p/first-ae", author: "Ryan Spillane" },
      { title: "Pricing is a sales problem", url: "https://ryan.substack.com/p/pricing", author: "Ryan Spillane" },
    ]);
    expect(links.has("m2")).toBe(false);
    // A record retired later stops linking its article.
    await setIntelligenceStatus(admin, b!, "retired");
    expect((await articlesForAnswers(messages)).get("m1")).toHaveLength(1);
  });

  it("on a plan: the conversation's CRO's articles, or the Collective's", async () => {
    const ids = [...(await imported(ryan, "first-ae", "When to hire your first AE")), ...(await imported(james, "james-first-ae", "James on your first AE"))];
    expect(await readingsForPlan(plan, ryan)).toBeNull(); // nothing validated yet
    await validateImported(admin, ids);
    const ryans = await readingsForPlan(plan, ryan);
    expect(ryans?.further.map((a) => a.author)).toEqual(["Ryan Spillane"]);
    expect(ryans?.byStep["days30:0"]?.url).toBe("https://ryan.substack.com/p/first-ae");
    const collective = await readingsForPlan(plan, null);
    expect(new Set(collective?.further.map((a) => a.author))).toEqual(new Set(["Ryan Spillane", "James Winn"]));
    expect(await readingsForPlan(null, ryan)).toBeNull();
  });
});
