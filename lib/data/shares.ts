import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { AssetShare, Company, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { sendRallyEmail } from "@/lib/email";
import { ASSET_KINDS } from "@/lib/assets";
import { getAsset } from "./assets";
import { clientBrand } from "./company-site";

/**
 * Sharing an asset from Rally (Dec 17, 2026): to any email addresses, as a frozen copy behind an
 * unguessable link, sent from "Rally by Growth Goaled" with Growth Goaled cc'd. Revocable.
 */

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Staff = Pick<User, "id" | "name" | "email">;

export const MAX_RECIPIENTS = 20;
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;

/** Addresses from free text (commas, semicolons, spaces or new lines), deduplicated; with the ones that aren't addresses. */
export function parseRecipients(raw: string): { emails: string[]; invalid: string[] } {
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim().replace(/^<|>$/g, ""))
    .filter(Boolean);
  const emails = [...new Set(parts.filter((p) => EMAIL.test(p)).map((p) => p.toLowerCase()))];
  return { emails, invalid: parts.filter((p) => !EMAIL.test(p)) };
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const shareUrl = (appUrl: string, token: string) => `${appUrl.replace(/\/$/, "")}/share/${token}`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function shareEmail(p: { from: string; company: string; title: string; kind: string; note: string | null; url: string }) {
  const subject = `${p.from} shared "${p.title}" with you`;
  const text = [
    `${p.from} at Growth Goaled shared a ${p.kind.toLowerCase()} with you${p.company ? ` for ${p.company}` : ""}: ${p.title}`,
    p.note ? `\n${p.note}` : "",
    `\nOpen it: ${p.url}`,
    `\nYou can save it as a PDF from the page. Reply to this email to reach ${p.from}.`,
    `\nSent from Rally by Growth Goaled · growthgoaled.com`,
  ].join("\n");
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#141923;max-width:560px">
<p style="font-family:Georgia,serif;font-size:20px;margin:0 0 4px">Growth Goaled</p>
<p style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#277855;margin:0 0 18px">Rally · ${esc(p.kind)}</p>
<p style="font-size:15px"><strong>${esc(p.from)}</strong> at Growth Goaled shared <strong>${esc(p.title)}</strong> with you${p.company ? ` for ${esc(p.company)}` : ""}.</p>
${p.note ? `<blockquote style="margin:14px 0;padding:10px 16px;border-left:3px solid #277855;background:#F3F5F1;font-size:15px;white-space:pre-wrap">${esc(p.note)}</blockquote>` : ""}
<p><a href="${esc(p.url)}" style="display:inline-block;background:#141923;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Open ${esc(p.kind.toLowerCase())}</a></p>
<p style="font-size:12px;color:#64748B">You can save it as a PDF from the page. Reply to this email to reach ${esc(p.from)}.<br>Sent from Rally by Growth Goaled · <a href="https://www.growthgoaled.com" style="color:#64748B">growthgoaled.com</a></p>
</div>`;
  return { subject, text, html };
}

/** Shares the asset as it is now with each address; one link for all of them. */
export async function shareAsset(
  user: Staff,
  company: Pick<Company, "id" | "name"> & Partial<Pick<Company, "brandColor" | "brandLogoUrl" | "logoUrl">>,
  discussionId: string,
  assetId: string,
  input: { recipients: string; note?: string | null },
  appUrl: string,
  send: typeof sendRallyEmail = sendRallyEmail,
): Promise<Result<{ id: string; sent: string[]; failed: string[]; url: string }>> {
  const asset = await getAsset(company, discussionId, assetId);
  if (!asset) return { ok: false, error: "That asset wasn't found." };
  const { emails, invalid } = parseRecipients(input.recipients);
  if (invalid.length) return { ok: false, error: `${invalid.slice(0, 3).join(", ")} ${invalid.length === 1 ? "isn't an email address" : "aren't email addresses"}.` };
  if (!emails.length) return { ok: false, error: "Add at least one email address." };
  if (emails.length > MAX_RECIPIENTS) return { ok: false, error: `Share with up to ${MAX_RECIPIENTS} people at a time.` };
  const note = input.note?.trim().slice(0, 2000) || null;
  const token = randomBytes(24).toString("base64url");
  const from = user.name || user.email;
  const [row] = await db
    .insert(schema.assetShares)
    .values({ assetId: asset.id, tokenHash: hash(token), recipients: emails, note, kind: asset.kind, title: asset.title, content: asset.content, version: asset.version, brand: clientBrand({ name: company.name, brandColor: company.brandColor ?? null, brandLogoUrl: company.brandLogoUrl ?? null, logoUrl: company.logoUrl ?? null }), sentBy: user.id, sentByName: from })
    .returning({ id: schema.assetShares.id });
  const url = shareUrl(appUrl, token);
  const msg = shareEmail({ from, company: company.name, title: asset.title, kind: ASSET_KINDS[asset.kind].label, note, url });
  const results = await Promise.all(emails.map(async (to) => ({ to, sent: (await send({ to, ...msg, replyTo: user.email }).catch(() => ({ sent: false }))).sent })));
  const sent = results.filter((r) => r.sent).map((r) => r.to);
  const failed = results.filter((r) => !r.sent).map((r) => r.to);
  await track("asset_shared", { userId: user.id, companyId: company.id, props: { kind: asset.kind, recipients: emails.length, failed: failed.length } });
  return { ok: true, id: row!.id, sent, failed, url };
}

export async function listShares(company: Pick<Company, "id">, discussionId: string, assetId: string) {
  const asset = await getAsset(company, discussionId, assetId);
  if (!asset) return [];
  return db.select().from(schema.assetShares).where(eq(schema.assetShares.assetId, asset.id)).orderBy(desc(schema.assetShares.createdAt));
}

export async function revokeShare(company: Pick<Company, "id">, discussionId: string, assetId: string, shareId: string): Promise<boolean> {
  const asset = await getAsset(company, discussionId, assetId);
  if (!asset) return false;
  const done = await db
    .update(schema.assetShares)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.assetShares.id, shareId), eq(schema.assetShares.assetId, asset.id), isNull(schema.assetShares.revokedAt)))
    .returning({ id: schema.assetShares.id });
  return done.length > 0;
}

/** What a recipient opens: the frozen copy, unless revoked. Counts the view. */
export async function openShare(token: string): Promise<AssetShare | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [share] = await db.select().from(schema.assetShares).where(eq(schema.assetShares.tokenHash, hash(token))).limit(1);
  if (!share || share.revokedAt) return null;
  await db
    .update(schema.assetShares)
    .set({ views: sql`${schema.assetShares.views} + 1`, firstViewedAt: share.firstViewedAt ?? new Date() })
    .where(eq(schema.assetShares.id, share.id));
  return share;
}

