/** Advisors delete companies from the portfolio (PGlite). */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({
  db: null as unknown as Record<string | symbol, unknown>,
  list: vi.fn(),
  del: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@vercel/blob", () => ({ list: h.list, del: h.del, get: vi.fn(), head: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { companyBlobPrefixes, deleteCompany } from "@/lib/data/delete-company";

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

afterEach(() => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  h.list.mockReset();
  h.del.mockReset();
});

async function setup(tag: string) {
  const [admin, advisor, other, founder] = (await db()
    .insert(schema.users)
    .values([
      { email: `admin-${tag}@gg.test`, authUserId: `a-${tag}`, role: "admin" },
      { email: `adv-${tag}@gg.test`, authUserId: `v-${tag}`, role: "advisor" },
      { email: `other-${tag}@gg.test`, authUserId: `o-${tag}`, role: "advisor" },
      { email: `f-${tag}@x.test`, authUserId: `f-${tag}`, role: "founder" },
    ])
    .returning()) as User[];
  const [company] = (await db().insert(schema.companies).values({ name: `Acme ${tag}`, advisorId: advisor!.id }).returning()) as Company[];
  await db().insert(schema.companyMembers).values({ companyId: company!.id, userId: founder!.id, memberRole: "owner" });
  await db().insert(schema.intakeResponses).values({ companyId: company!.id, section: "company", field: "industry", value: "HealthTech", source: "manual" });
  return { admin: admin!, advisor: advisor!, other: other!, founder: founder!, company: company! };
}

const exists = async (id: string) => (await db().select().from(schema.companies).where(eq(schema.companies.id, id))).length > 0;

describe("deleting a company", () => {
  it("lets the assigned advisor delete it, cascading its data but keeping the founder", async () => {
    const { advisor, founder, company } = await setup("own");
    const r = await deleteCompany(advisor, company.id, company.name);
    expect(r).toEqual({ ok: true, filesDeleted: 0 });
    expect(await exists(company.id)).toBe(false);
    expect(await db().select().from(schema.companyMembers).where(eq(schema.companyMembers.companyId, company.id))).toHaveLength(0);
    expect(await db().select().from(schema.intakeResponses).where(eq(schema.intakeResponses.companyId, company.id))).toHaveLength(0);
    expect(await db().select().from(schema.users).where(eq(schema.users.id, founder.id))).toHaveLength(1);
  });

  it("refuses an advisor who isn't assigned, but lets an admin", async () => {
    const { admin, other, company } = await setup("access");
    expect(await deleteCompany(other, company.id, company.name)).toMatchObject({ ok: false });
    expect(await exists(company.id)).toBe(true);
    expect(await deleteCompany(admin, company.id, company.name)).toMatchObject({ ok: true });
    expect(await exists(company.id)).toBe(false);
  });

  it("refuses founders, a wrong confirmation name and the sample company", async () => {
    const { admin, founder, company } = await setup("guards");
    expect(await deleteCompany(founder, company.id, company.name)).toMatchObject({ ok: false });
    expect(await deleteCompany(admin, company.id, "Acme")).toMatchObject({ ok: false });
    expect(await exists(company.id)).toBe(true);
    const [sample] = (await db().insert(schema.companies).values({ name: "Sample guards", isSample: true }).returning()) as Company[];
    expect(await deleteCompany(admin, sample!.id, sample!.name)).toMatchObject({ ok: false, error: "The sample company can't be deleted." });
    expect(await exists(sample!.id)).toBe(true);
  });

  it("deletes the company's stored files in every folder, and still deletes when storage fails", async () => {
    const { admin, company } = await setup("files");
    process.env.BLOB_READ_WRITE_TOKEN = "test";
    h.list.mockImplementation(async ({ prefix }: { prefix: string }) =>
      prefix.startsWith("companies/")
        ? { blobs: [{ url: `https://blob.test/${prefix}a.pdf` }, { url: `https://blob.test/${prefix}b.pdf` }], hasMore: false }
        : prefix.startsWith("calls/")
          ? Promise.reject(new Error("storage down"))
          : { blobs: [], hasMore: false },
    );
    const r = await deleteCompany(admin, company.id, `  ${company.name} `);
    expect(r).toEqual({ ok: true, filesDeleted: 2 });
    expect(h.list.mock.calls.map((c) => c[0].prefix)).toEqual(companyBlobPrefixes(company.id));
    expect(h.del).toHaveBeenCalledWith([`https://blob.test/companies/${company.id}/a.pdf`, `https://blob.test/companies/${company.id}/b.pdf`]);
    expect(await exists(company.id)).toBe(false);
  });
});
