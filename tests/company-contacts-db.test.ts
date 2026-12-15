/** The contacts shown at the top of the advisor's company Overview (PGlite). */
import { beforeAll, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { companyContacts } from "@/lib/data/contacts";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const instance = drizzle(new PGlite(), { schema: await import("@/lib/db/schema") });
  await migrate(instance, { migrationsFolder: "drizzle" });
  h.db = instance as unknown as Record<string | symbol, unknown>;
}, 60_000);

describe("company contacts", () => {
  it("lists owners first, then members, then invitees not yet on the account", async () => {
    const [member, owner, advisor] = (await db()
      .insert(schema.users)
      .values([
        { email: "ops@acme.test", authUserId: "m", role: "founder", name: "Jo Ops", title: null },
        { email: "ceo@acme.test", authUserId: "o", role: "founder", name: " Sam Lee ", title: "CEO" },
        { email: "adv@gg.test", authUserId: "a", role: "advisor" },
      ])
      .returning()) as User[];
    const [company, other] = (await db().insert(schema.companies).values([{ name: "Acme" }, { name: "Other" }]).returning()) as Company[];
    await db().insert(schema.companyMembers).values([
      { companyId: company!.id, userId: member!.id, memberRole: "member" },
      { companyId: company!.id, userId: owner!.id, memberRole: "owner" },
    ]);
    const later = new Date(Date.now() + 14 * 86_400_000);
    await db().insert(schema.invites).values([
      { email: "cfo@acme.test", companyId: company!.id, invitedBy: advisor!.id, tokenHash: "t1", expiresAt: later },
      { email: "CEO@acme.test", companyId: company!.id, invitedBy: advisor!.id, tokenHash: "t2", expiresAt: later },
      { email: "done@acme.test", companyId: company!.id, invitedBy: advisor!.id, tokenHash: "t3", expiresAt: later, acceptedAt: new Date() },
      { email: "x@other.test", companyId: other!.id, invitedBy: advisor!.id, tokenHash: "t4", expiresAt: later },
    ]);

    const contacts = await companyContacts(company!.id);
    expect(contacts.map((c) => [c.name, c.title, c.email, c.status])).toEqual([
      ["Sam Lee", "CEO", "ceo@acme.test", "owner"],
      ["Jo Ops", null, "ops@acme.test", "member"],
      [null, null, "cfo@acme.test", "invited"],
    ]);
    expect(await companyContacts(other!.id)).toEqual([expect.objectContaining({ email: "x@other.test", status: "invited" })]);
  });
});
