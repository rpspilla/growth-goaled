/** Portfolio overview inline edits (Dec 16, 2026): each column saves where it belongs (PGlite). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { addPortfolioCompany, savePortfolioField } from "@/lib/data/portfolio-fields";
import { portfolioRows } from "@/lib/data/portfolio";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let advisor: User;
let co: Company;

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const instance = drizzle(new PGlite(), { schema: await import("@/lib/db/schema") });
  await migrate(instance, { migrationsFolder: "drizzle" });
  h.db = instance as unknown as Record<string | symbol, unknown>;
}, 60_000);

beforeEach(async () => {
  for (const t of [schema.intakeResponses, schema.dataPoints, schema.events, schema.companies, schema.users]) await db().delete(t);
  [advisor] = (await db().insert(schema.users).values({ email: "a@gg.test", authUserId: "a", role: "advisor" }).returning()) as [User];
  [co] = (await db().insert(schema.companies).values({ name: "Co", advisorId: advisor.id }).returning()) as [Company];
});

const fresh = async () => (await db().select().from(schema.companies).where(eq(schema.companies.id, co.id)))[0]!;
const save = async (field: Parameters<typeof savePortfolioField>[2], raw: string) => savePortfolioField(advisor, await fresh(), field, raw);

describe("portfolio inline edits", () => {
  it("saves every column and shows it back in the row", async () => {
    expect(await save("foundedYear", "2021")).toEqual({ ok: true });
    expect(await save("stage", "Seed")).toEqual({ ok: true });
    expect(await save("arr", "2.4M")).toEqual({ ok: true });
    expect(await save("growth", "85%")).toEqual({ ok: true });
    expect(await save("funding", "$6.5M")).toEqual({ ok: true });
    expect(await save("engagementType", "active")).toEqual({ ok: true });
    expect(await save("equity", "1.5%")).toEqual({ ok: true });
    expect(await save("monthlyRetainer", "$5,000")).toEqual({ ok: true });
    expect(await save("gpContact", "Dana Lee")).toEqual({ ok: true });
    expect(await save("nextStep", "Board deck review on Jan 8")).toEqual({ ok: true });

    const [row] = await portfolioRows([await fresh()]);
    expect(row).toMatchObject({
      foundedYear: "2021",
      stage: "Seed",
      arr: 2_400_000,
      growth: 85,
      funding: 6_500_000,
      engagementType: "active",
      equity: { value: 1.5, unit: "percent" },
      monthlyRetainer: "$5,000",
      gpContact: "Dana Lee",
      nextStep: "Board deck review on Jan 8",
    });
  });

  it("keeps founding year, stage and capital raised in the company profile", async () => {
    await save("foundedYear", "2018");
    await save("stage", "Series A");
    await save("funding", "12M");
    const answers = await db().select().from(schema.intakeResponses).where(eq(schema.intakeResponses.companyId, co.id));
    expect(Object.fromEntries(answers.map((a) => [a.field, a.value]))).toMatchObject({ founded_year: 2018, stage: "Series A", funding: 12_000_000 });
  });

  it("records ARR as a new confirmed value and keeps the earlier one in history", async () => {
    await save("arr", "2M");
    await save("arr", "2.5M");
    const points = await db().select().from(schema.dataPoints).where(and(eq(schema.dataPoints.companyId, co.id), eq(schema.dataPoints.metric, "arr")));
    expect(points.map((p) => p.value).sort()).toEqual([2_000_000, 2_500_000]);
    expect(points.every((p) => p.status === "accepted" && p.acceptedBy === advisor.id)).toBe(true);
  });

  it("switches equity between shares and percent, and clears fields", async () => {
    await save("equity", "120,000 shares");
    expect(await fresh()).toMatchObject({ equityValue: 120_000, equityUnit: "shares" });
    await save("equity", "");
    await save("gpContact", "");
    expect(await fresh()).toMatchObject({ equityValue: null, equityUnit: null, gpContact: null });
  });

  it("accepts every portfolio stage, including Angel, and marks a company Inactive", async () => {
    for (const stage of ["Bootstrapped", "Angel", "Pre-seed", "Seed", "Series A", "Series B+"]) expect(await save("stage", stage)).toEqual({ ok: true });
    expect(await save("engagementType", "inactive")).toEqual({ ok: true });
    expect(await fresh()).toMatchObject({ stage: "Series B+", engagementType: "inactive" });
  });

  it("rejects bad input without saving", async () => {
    expect(await save("stage", "Series Z")).toMatchObject({ ok: false });
    expect(await save("foundedYear", "1850")).toMatchObject({ ok: false });
    expect(await save("engagementType", "fractional")).toMatchObject({ ok: false });
    expect(await save("monthlyRetainer", "x".repeat(101))).toMatchObject({ ok: false });
    expect(await save("equity", "250%")).toMatchObject({ ok: false });
    expect(await save("arr", "")).toMatchObject({ ok: false });
    expect(await save("funding", "a lot")).toMatchObject({ ok: false });
    expect(await fresh()).toMatchObject({ stage: null, engagementType: null, equityValue: null, funding: null });
  });

  it("adds a company by hand, with no founder email", async () => {
    const r = await addPortfolioCompany(advisor, { name: "  Hand   Added Co ", website: "handadded.com", stage: "Seed" });
    expect(r).toMatchObject({ ok: true });
    const [c] = await db().select().from(schema.companies).where(eq(schema.companies.id, (r as { id: string }).id));
    expect(c).toMatchObject({ name: "Hand Added Co", website: "handadded.com", stage: "Seed", advisorId: advisor.id });
    expect(await addPortfolioCompany(advisor, { name: "" })).toMatchObject({ ok: false });
    expect(await addPortfolioCompany(advisor, { name: "X", website: "not a site" })).toMatchObject({ ok: false });
    expect(await addPortfolioCompany(advisor, { name: "X", stage: "Series Z" })).toMatchObject({ ok: false });
  });

  it("edits the website inline: checked, saved as the company's website, clearable", async () => {
    const r = await addPortfolioCompany(advisor, { name: "Web Co" });
    const id = (r as { id: string }).id;
    const load = async () => (await db().select().from(schema.companies).where(eq(schema.companies.id, id)))[0]!;
    expect(await savePortfolioField(advisor, await load(), "website", "not a site")).toMatchObject({ ok: false, error: expect.stringMatching(/doesn't look right/) });
    expect(await savePortfolioField(advisor, await load(), "website", " webco.com ")).toEqual({ ok: true });
    expect((await load()).website).toBe("webco.com");
    expect(await savePortfolioField(advisor, await load(), "website", "")).toEqual({ ok: true });
    expect((await load()).website).toBeNull();
  });
});

