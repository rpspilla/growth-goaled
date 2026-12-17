/** Resource library and assets built from a discussion (Dec 17, 2026), on PGlite. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown>, builds: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ get: vi.fn(), head: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});
vi.mock("@/lib/ai/asset", async (orig) => {
  const real = await orig<typeof import("@/lib/ai/asset")>();
  return { ...real, buildAsset: vi.fn(async (input: Parameters<typeof real.buildAsset>[0]) => (h.builds.push(input), { content: real.fakeAsset(input), model: "test" })) };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { addResource, listResources, removeResource, setStandard, standardResource, updateResource } from "@/lib/data/resources";
import { addLibrarySource, addTextSource, createDiscussion, getDiscussion } from "@/lib/data/discussions";
import { createAsset, deleteAsset, getAsset, listAssets, reviseAsset } from "@/lib/data/assets";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let admin: User;
let advisor: User;
let co: Company;
let other: Company;
const headOk = (contentType: string, size = 1000) => (async (p: string) => ({ url: `https://blob.test/${p}`, contentType, size })) as unknown as typeof import("@vercel/blob").head;

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const instance = drizzle(new PGlite(), { schema: await import("@/lib/db/schema") });
  await migrate(instance, { migrationsFolder: "drizzle" });
  h.db = instance as unknown as Record<string | symbol, unknown>;
}, 60_000);

beforeEach(async () => {
  h.builds = [];
  for (const t of [schema.resources, schema.advisorDiscussions, schema.events, schema.croProfiles, schema.companies, schema.users]) await db().delete(t);
  [admin, advisor] = (await db().insert(schema.users).values([{ email: "r@gg.test", authUserId: "r", role: "admin", name: "Ryan" }, { email: "j@gg.test", authUserId: "j", role: "advisor", name: "James" }]).returning()) as [User, User];
  await db().insert(schema.croProfiles).values({ slug: "ryan", name: "Ryan Spillane", title: "Founder", userId: admin.id });
  [co, other] = (await db().insert(schema.companies).values([{ name: "Co", advisorId: admin.id }, { name: "Other", advisorId: admin.id }]).returning()) as [Company, Company];
});

describe("resource library", () => {
  it("adds files, keeps one standard per category, edits and removes with permissions", async () => {
    const a = await addResource(admin, { pathname: "resources/standard.pdf", filename: "Growth_Plan_Proposal.pdf", category: "proposal", standard: true }, headOk("application/pdf"));
    const b = await addResource(advisor, { pathname: "resources/b.pdf", filename: "b.pdf", category: "proposal", title: "Second" }, headOk("application/pdf"));
    expect(a).toMatchObject({ ok: true });
    expect((await standardResource("proposal"))?.title).toBe("Growth Plan Proposal");
    await setStandard(advisor, (b as { id: string }).id, true);
    expect((await standardResource("proposal"))?.title).toBe("Second");
    expect((await listResources()).filter((r) => r.isStandard)).toHaveLength(1);
    // Moving it to another category clears its standard mark.
    await updateResource(advisor, (b as { id: string }).id, { title: "Second", description: "x", category: "template" });
    expect(await standardResource("proposal")).toBeNull();
    expect(await removeResource(advisor, (a as { id: string }).id)).toMatchObject({ ok: false });
    expect(await removeResource(admin, (a as { id: string }).id)).toMatchObject({ ok: true });
  });

  it("refuses files outside the library or of unknown types", async () => {
    expect(await addResource(admin, { pathname: "companies/x/a.pdf", filename: "a.pdf", category: "proposal" }, headOk("application/pdf"))).toMatchObject({ ok: false });
    expect(await addResource(admin, { pathname: "resources/a.exe", filename: "a.exe", category: "template" }, headOk("application/x-msdownload"))).toMatchObject({ ok: false });
    expect(await addResource(admin, { pathname: "resources/a.pdf", filename: "a.pdf", category: "nope" }, headOk("application/pdf"))).toMatchObject({ ok: false });
  });
});

describe("discussions use the library and build assets", () => {
  it("adds the brand guideline and a library file as content", async () => {
    const d = await createDiscussion(admin, co);
    expect(await addLibrarySource(admin, co, d, "brand")).toMatchObject({ ok: true });
    const pdf = await addResource(admin, { pathname: "resources/p.pdf", filename: "p.pdf", category: "proposal", title: "Standard proposal", standard: true }, headOk("application/pdf"));
    expect(await addLibrarySource(admin, co, d, (pdf as { id: string }).id)).toMatchObject({ ok: true });
    const view = (await getDiscussion(co, d))!;
    expect(view.sources.map((s) => s.name)).toEqual(["Growth Goaled brand guideline", "Standard proposal"]);
    expect(view.sources[0]!.text).toContain("Instrument Serif");
    expect(view.sources[1]!.blobUrl).toBe("https://blob.test/resources/p.pdf");
  });

  it("builds, revises and deletes an asset, scoped to the company", async () => {
    const d = await createDiscussion(admin, co);
    await addTextSource(admin, co, d, "Board wants a plan to reach $5M ARR.", "Board note");
    const made = await createAsset(admin, co, d, "slides", "A short deck for the board.");
    expect(made).toMatchObject({ ok: true });
    const id = (made as { id: string }).id;
    const input = h.builds[0] as { kind: string; advisor: { name: string; title: string | null }; sources: { name: string }[] };
    expect(input).toMatchObject({ kind: "slides", advisor: { name: "Ryan Spillane", title: "Founder" } });
    expect(input.sources.map((s) => s.name)).toEqual(["Board note"]);
    expect(await getAsset(other, d, id)).toBeNull();
    expect(await reviseAsset(admin, other, d, id, "x")).toMatchObject({ ok: false });
    expect(await reviseAsset(admin, co, d, id, "Shorter please")).toEqual({ ok: true });
    const asset = (await getAsset(co, d, id))!;
    expect(asset).toMatchObject({ version: 2, revisions: ["Shorter please"], kind: "slides" });
    expect(asset.content.pages[1]!.headline).toBe("Revised: Shorter please");
    expect(await listAssets(d)).toHaveLength(1);
    expect(await deleteAsset(other, d, id)).toBe(false);
    expect(await deleteAsset(co, d, id)).toBe(true);
    expect(await db().select().from(schema.discussionAssets).where(eq(schema.discussionAssets.id, id))).toHaveLength(0);
  });

  it("asks for a kind and a brief", async () => {
    const d = await createDiscussion(admin, co);
    expect(await createAsset(admin, co, d, "poster", "x")).toMatchObject({ ok: false });
    expect(await createAsset(admin, co, d, "one_pager", "  ")).toMatchObject({ ok: false });
  });
});
