import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { saveIntakeAnswer } from "@/lib/data/intake";
import { recordValue } from "@/lib/data/primary-metrics";
import { STAGE_OPTIONS, isEngagementType, parseAmount, parseEquity, parseGrowth, parseText, type PortfolioField } from "@/lib/portfolio-fields";
import { siteUrl } from "@/lib/site-profile";
import { after } from "next/server";
import { companySite } from "@/lib/data/company-site";

export type FieldResult = { ok: true } | { ok: false; error: string };

const SOURCE = "Portfolio overview (entered by the advisor)";

/**
 * Saves one inline edit from the portfolio overview. Callers check the advisor manages the company.
 * - Founding year, stage and Total Capital Raised go through the intake, so the profile stays the one source.
 * - ARR and YoY growth are recorded as new confirmed values; the earlier value stays in history.
 * - Engagement (Active / Inactive), equity, monthly retainer, GP contact and next step are advisor-only fields on the company row.
 */
export async function savePortfolioField(user: User, company: Company, field: PortfolioField, raw: string): Promise<FieldResult> {
  const text = raw.trim();
  switch (field) {
    case "website": {
      // Saved as the profile's Website answer (which sets the company's website); the logo is then read from it.
      if (text && !siteUrl(text)) return { ok: false, error: "That website doesn't look right. Use an address like acme.com." };
      const r = await saveIntakeAnswer(user, company, "company", "website", text.slice(0, 300));
      if (!r.ok) return r;
      if (text) {
        try {
          after(() => companySite({ ...company, website: text.slice(0, 300) }).catch(() => undefined));
        } catch {
          // Outside a request (scripts, tests) the logo is read the next time the company is opened.
        }
      }
      break;
    }
    case "foundedYear": {
      const r = await saveIntakeAnswer(user, company, "company", "founded_year", text);
      return r.ok ? { ok: true } : r;
    }
    case "stage":
    case "funding": {
      let value = text;
      if (field === "funding" && text) {
        const n = parseAmount(text);
        if (n === null) return { ok: false, error: "Enter an amount, e.g. 8.5M or 8,500,000." };
        value = String(n);
      }
      const r = await saveIntakeAnswer(user, company, "company", field, value);
      return r.ok ? { ok: true } : r;
    }
    case "arr": {
      if (!text) return { ok: false, error: "ARR can't be cleared here. Dismiss a value on the company's Overview instead." };
      const n = parseAmount(text);
      if (n === null) return { ok: false, error: "Enter ARR as an amount, e.g. 4.2M." };
      const r = await recordValue(user, company, { metric: "arr", value: n, period: null, source: SOURCE });
      return r.ok ? { ok: true } : r;
    }
    case "growth": {
      if (!text) return { ok: false, error: "Growth can't be cleared here. Dismiss a value on the company's Overview instead." };
      const g = parseGrowth(text);
      if (!g.ok) return g;
      const r = await recordValue(user, company, { metric: "arr_growth", value: g.value, period: null, source: SOURCE });
      return r.ok ? { ok: true } : r;
    }
    case "engagementType": {
      if (text && !isEngagementType(text)) return { ok: false, error: "Choose Active or Inactive." };
      await update(company, { engagementType: text ? (text as Company["engagementType"]) : null });
      break;
    }
    case "equity": {
      const e = parseEquity(text);
      if (!e.ok) return e;
      await update(company, { equityValue: e.value?.value ?? null, equityUnit: e.value?.unit ?? null });
      break;
    }
    case "monthlyRetainer":
    case "gpContact":
    case "nextStep": {
      const t = parseText(text, field === "monthlyRetainer" ? 100 : field === "gpContact" ? 200 : 500);
      if (!t.ok) return t;
      await update(company, field === "monthlyRetainer" ? { monthlyRetainer: t.value } : field === "gpContact" ? { gpContact: t.value } : { nextStep: t.value });
      break;
    }
  }
  await track("portfolio_field_edited", { userId: user.id, companyId: company.id, props: { field } });
  return { ok: true };
}

async function update(company: Company, set: Partial<typeof schema.companies.$inferInsert>) {
  await db.update(schema.companies).set(set).where(eq(schema.companies.id, company.id));
}

/**
 * Adds a company to the advisor's portfolio by hand (Dec 17, 2026): no founder email needed. The
 * founder can be invited later; the logo is read from the website the first time it's opened.
 */
export async function addPortfolioCompany(user: User, input: { name: string; website?: string | null; stage?: string | null }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!name) return { ok: false, error: "Give the company a name." };
  const website = input.website?.trim().slice(0, 300) || null;
  if (website && !siteUrl(website)) return { ok: false, error: "That website doesn't look right. Use an address like acme.com." };
  const stage = input.stage?.trim() || null;
  if (stage && !STAGE_OPTIONS.some((o) => o.value === stage)) return { ok: false, error: "Choose a stage from the list." };
  const [row] = await db.insert(schema.companies).values({ name, website, stage, advisorId: user.id }).returning({ id: schema.companies.id });
  if (stage) await saveIntakeAnswer(user, (await db.select().from(schema.companies).where(eq(schema.companies.id, row!.id)))[0]!, "company", "stage", stage);
  await track("portfolio_company_added", { userId: user.id, companyId: row!.id });
  return { ok: true, id: row!.id };
}
