import "server-only";
import { after } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Company } from "@/lib/db/schema";
import { fetchSiteProfile, siteUrl, type SiteProfile } from "@/lib/site-profile";
import { normalizeHex, safeLogoUrl } from "@/lib/brand-blend";

const REFRESH_DAYS = 14;

async function refresh(company: Pick<Company, "id" | "website">, keep: SiteProfile | null): Promise<SiteProfile> {
  const found = await fetchSiteProfile(company.website!).catch(() => null);
  const next = { logoUrl: found?.logoUrl ?? keep?.logoUrl ?? null, about: found?.about ?? keep?.about ?? null };
  await db
    .update(schema.companies)
    // A colour the advisor set is kept; the website's only fills an empty one.
    .set({ siteUrl: company.website, siteCheckedAt: new Date(), ...next, ...(found?.brandColor ? { brandColor: sql`coalesce(${schema.companies.brandColor}, ${found.brandColor})` } : {}) })
    .where(eq(schema.companies.id, company.id));
  return next;
}

/**
 * The company's logo and what it does, read from its website. Read once when the website is first
 * known or changes (a few seconds at most), then kept and refreshed in the background every two weeks.
 */
export async function companySite(company: Pick<Company, "id" | "website" | "siteUrl" | "logoUrl" | "about" | "siteCheckedAt">): Promise<SiteProfile & { website: string | null }> {
  const url = siteUrl(company.website);
  if (!url) return { logoUrl: null, about: null, website: null };
  const website = url.host.replace(/^www\./, "");
  if (company.siteUrl !== company.website || !company.siteCheckedAt) return { ...(await refresh(company, null)), website };
  const cached = { logoUrl: company.logoUrl, about: company.about };
  if (Date.now() - company.siteCheckedAt.getTime() > REFRESH_DAYS * 86_400_000) after(() => refresh(company, cached));
  return { ...cached, website };
}

/** Reads the website again now and takes its logo and theme colour (the advisor asked: these replace what's set). */
export async function readBrandFromSite(company: Pick<Company, "id" | "website">): Promise<{ ok: true; color: string | null; logoUrl: string | null } | { ok: false; error: string }> {
  if (!siteUrl(company.website)) return { ok: false, error: "Add the company's website first (in the portfolio table or Company Information)." };
  const found = await fetchSiteProfile(company.website!).catch(() => null);
  if (!found) return { ok: false, error: "The website couldn't be read. Set the colour and logo by hand." };
  await db
    .update(schema.companies)
    .set({ siteUrl: company.website, siteCheckedAt: new Date(), logoUrl: found.logoUrl, about: found.about, brandColor: found.brandColor ?? null, brandLogoUrl: null })
    .where(eq(schema.companies.id, company.id));
  return { ok: true, color: found.brandColor ?? null, logoUrl: found.logoUrl };
}

/** The advisor sets the client's colour and/or logo for co-branded assets. Empty clears it. */
export async function saveBrand(company: Pick<Company, "id">, input: { color?: string | null; logoUrl?: string | null }): Promise<{ ok: true } | { ok: false; error: string }> {
  const color = input.color?.trim() ? normalizeHex(input.color) : null;
  if (input.color?.trim() && !color) return { ok: false, error: "Use a hex colour, like #1F6FEB." };
  const logo = input.logoUrl?.trim() ? safeLogoUrl(input.logoUrl) : null;
  if (input.logoUrl?.trim() && !logo) return { ok: false, error: "Use a logo address that starts with https://." };
  await db.update(schema.companies).set({ brandColor: color, brandLogoUrl: logo }).where(eq(schema.companies.id, company.id));
  return { ok: true };
}

/** What an asset for this company is branded with: the advisor's logo, else the website's icon. */
export const clientBrand = (company: Pick<Company, "name" | "brandColor" | "brandLogoUrl" | "logoUrl">) => ({
  name: company.name,
  color: company.brandColor,
  logoUrl: safeLogoUrl(company.brandLogoUrl) ?? safeLogoUrl(company.logoUrl),
});
