/** Sharing assets from Rally (Dec 17, 2026), on PGlite. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ get: vi.fn(), head: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});
vi.mock("@/lib/ai/asset", async (orig) => {
  const real = await orig<typeof import("@/lib/ai/asset")>();
  return { ...real, buildAsset: vi.fn(async (input: Parameters<typeof real.buildAsset>[0]) => ({ content: real.fakeAsset(input), model: "test" })) };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { createDiscussion } from "@/lib/data/discussions";
import { createAsset, reviseAsset } from "@/lib/data/assets";
import { listShares, openShare, revokeShare, shareAsset } from "@/lib/data/shares";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let ryan: User;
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
  for (const t of [schema.advisorDiscussions, schema.events, schema.companies, schema.users]) await db().delete(t);
  [ryan] = (await db().insert(schema.users).values({ email: "ryan@growthgoaled.com", authUserId: "r", role: "admin", name: "Ryan Spillane" }).returning()) as [User];
  [co, other] = (await db().insert(schema.companies).values([{ name: "Acme", advisorId: ryan.id, brandColor: "#1f6feb", logoUrl: "https://acme.com/logo.png" }, { name: "Other", advisorId: ryan.id }]).returning()) as [Company, Company];
});

describe("sharing an asset", () => {
  it("emails every address from Rally with one frozen link, counts opens, and can be turned off", async () => {
    const d = await createDiscussion(ryan, co);
    const asset = (await createAsset(ryan, co, d, "one_pager", "For Bill.")) as { id: string };
    const send = vi.fn(async (_m: { to: string; replyTo?: string | null; subject: string }) => ({ sent: true as const }));
    const r = await shareAsset(ryan, co, d, asset.id, { recipients: "bill@acme.com, jo@acme.com", note: "Here's the summary." }, "https://app.growthgoaled.com", send as never);
    expect(r).toMatchObject({ ok: true, sent: ["bill@acme.com", "jo@acme.com"], failed: [] });
    expect(send.mock.calls.map((c) => [c[0].to, c[0].replyTo])).toEqual([["bill@acme.com", "ryan@growthgoaled.com"], ["jo@acme.com", "ryan@growthgoaled.com"]]);
    expect(send.mock.calls[0]![0].subject).toBe('Ryan Spillane shared "One-pager: Acme" with you');
    const token = (r as { url: string }).url.split("/share/")[1]!;

    // Later revisions don't change what was shared.
    await reviseAsset(ryan, co, d, asset.id, "Lead with retention");
    const opened = (await openShare(token))!;
    expect(opened.brand).toEqual({ name: "Acme", color: "#1f6feb", logoUrl: "https://acme.com/logo.png" });
    expect(opened.content.pages[0]!.headline).toBe("Test mode one-pager for Acme.");
    expect(opened).toMatchObject({ version: 1, note: "Here's the summary.", sentByName: "Ryan Spillane" });
    await openShare(token);
    const [row] = await listShares(co, d, asset.id);
    expect(row).toMatchObject({ views: 2, recipients: ["bill@acme.com", "jo@acme.com"] });
    expect(row!.tokenHash).not.toContain(token);

    expect(await revokeShare(other, d, asset.id, row!.id)).toBe(false);
    expect(await revokeShare(co, d, asset.id, row!.id)).toBe(true);
    expect(await openShare(token)).toBeNull();
  });

  it("reports addresses that couldn't be emailed, and refuses bad ones", async () => {
    const d = await createDiscussion(ryan, co);
    const asset = (await createAsset(ryan, co, d, "slides", "Deck")) as { id: string };
    const send = vi.fn(async (m: { to: string }) => ({ sent: m.to !== "bad@acme.com" }));
    expect(await shareAsset(ryan, co, d, asset.id, { recipients: "ok@acme.com bad@acme.com" }, "https://x.test", send as never)).toMatchObject({ ok: true, sent: ["ok@acme.com"], failed: ["bad@acme.com"] });
    expect(await shareAsset(ryan, co, d, asset.id, { recipients: "not-an-email" }, "https://x.test", send as never)).toMatchObject({ ok: false });
    expect(await shareAsset(ryan, other, d, asset.id, { recipients: "a@b.co" }, "https://x.test", send as never)).toMatchObject({ ok: false });
    expect(await openShare("short")).toBeNull();
  });
});
