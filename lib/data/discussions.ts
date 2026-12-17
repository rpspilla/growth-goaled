import "server-only";
import { get, head, put } from "@vercel/blob";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { chatContext } from "@/lib/chat/context";
import { fetchGoogleExport, parseGoogleLink } from "@/lib/google-link";
import { aiProblemForStaff, isAiConfigError } from "@/lib/ai/config";
import { DiscussionError, discussionTurn, type DiscussionInputSource } from "@/lib/ai/discussion";
import { spreadsheetRows, toCsv } from "./documents";
import { getResource } from "./resources";
import { brandGuideText } from "@/lib/brand";
import {
  MAX_DISCUSSION_FILE_BYTES,
  MAX_DISCUSSION_MESSAGE,
  MAX_SOURCE_TEXT,
  MAX_SOURCES,
  MAX_TOTAL_TEXT,
  clip,
  discussionBlobPrefix,
  discussionContentType,
  discussionFileProblem,
  discussionTitle,
  docxText,
  htmlToText,
  pptxText,
  publicLink,
  messageLinks,
  readingFor,
} from "@/lib/discussions";

/**
 * Advisor discussions (Dec 17, 2026). Callers check the advisor manages the company; every query here
 * is also scoped to that company. Nothing in these tables is read by founder pages.
 */

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function listDiscussions(company: Pick<Company, "id">, limit = 50) {
  return db
    .select()
    .from(schema.advisorDiscussions)
    .where(eq(schema.advisorDiscussions.companyId, company.id))
    .orderBy(desc(schema.advisorDiscussions.updatedAt))
    .limit(limit);
}

export async function getDiscussion(company: Pick<Company, "id">, discussionId: string) {
  const [discussion] = await db
    .select()
    .from(schema.advisorDiscussions)
    .where(and(eq(schema.advisorDiscussions.id, discussionId), eq(schema.advisorDiscussions.companyId, company.id)))
    .limit(1);
  if (!discussion) return null;
  const [sources, messages] = await Promise.all([
    db.select().from(schema.advisorDiscussionSources).where(eq(schema.advisorDiscussionSources.discussionId, discussion.id)).orderBy(asc(schema.advisorDiscussionSources.createdAt)),
    db.select().from(schema.advisorDiscussionMessages).where(eq(schema.advisorDiscussionMessages.discussionId, discussion.id)).orderBy(asc(schema.advisorDiscussionMessages.createdAt)),
  ]);
  const ids = [...new Set(messages.flatMap((m) => (m.authorId ? [m.authorId] : [])))];
  const people = ids.length ? await db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email }).from(schema.users).where(inArray(schema.users.id, ids)) : [];
  return { discussion, sources, messages, authors: new Map(people.map((p) => [p.id, p.name || p.email])) };
}

export type DiscussionView = NonNullable<Awaited<ReturnType<typeof getDiscussion>>>;

export async function createDiscussion(user: User, company: Pick<Company, "id">, title?: string | null) {
  const [row] = await db
    .insert(schema.advisorDiscussions)
    .values({ companyId: company.id, createdBy: user.id, title: discussionTitle(title ?? "New discussion") })
    .returning({ id: schema.advisorDiscussions.id });
  await track("advisor_discussion_started", { userId: user.id, companyId: company.id });
  return row!.id;
}

async function owned(company: Pick<Company, "id">, discussionId: string) {
  const [d] = await db
    .select()
    .from(schema.advisorDiscussions)
    .where(and(eq(schema.advisorDiscussions.id, discussionId), eq(schema.advisorDiscussions.companyId, company.id)))
    .limit(1);
  return d ?? null;
}

async function roomFor(discussionId: string): Promise<string | null> {
  const n = (await db.select({ id: schema.advisorDiscussionSources.id }).from(schema.advisorDiscussionSources).where(eq(schema.advisorDiscussionSources.discussionId, discussionId))).length;
  return n >= MAX_SOURCES ? `A discussion can hold ${MAX_SOURCES} pieces of content. Remove one, or start a new discussion.` : null;
}

/** A fresh title once the first content arrives, if the discussion still has the placeholder. */
async function touch(discussion: { id: string; title: string }, name: string) {
  await db
    .update(schema.advisorDiscussions)
    .set({ updatedAt: new Date(), ...(discussion.title === "New discussion" ? { title: discussionTitle(name) } : {}) })
    .where(eq(schema.advisorDiscussions.id, discussion.id));
}

async function readBlob(url: string): Promise<Buffer> {
  if (url.startsWith("e2e://")) throw new Error("Test files have no content.");
  const result = await get(url, { access: "private" });
  if (!result) throw new Error("The file could not be found.");
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}

/** The text kept for a readable file (Word, PowerPoint, spreadsheets, text); null for PDFs and images, which are read whole. */
async function textOf(bytes: Buffer, mime: string): Promise<string | null> {
  const reading = readingFor(mime);
  if (reading === "docx") return docxText(new Uint8Array(bytes));
  if (reading === "pptx") return pptxText(new Uint8Array(bytes));
  if (reading === "xlsx") return toCsv(await spreadsheetRows(bytes));
  if (reading === "text") return mime === "text/html" ? htmlToText(bytes.toString("utf8")).text : bytes.toString("utf8");
  return null;
}

async function saveFile(user: User, discussion: { id: string; title: string }, file: { name: string; url: string; mime: string; size: number; bytes?: Buffer; link?: string | null }): Promise<Result<{ sourceId: string }>> {
  const problem = discussionFileProblem(file.name, file.mime, file.size);
  if (problem) return { ok: false, error: problem };
  let text: string | null = null;
  const reading = readingFor(file.mime);
  if (reading !== "pdf" && reading !== "image") {
    try {
      text = await textOf(file.bytes ?? (await readBlob(file.url)), file.mime);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "The file couldn't be read." };
    }
    if (!text?.trim()) return { ok: false, error: `${file.name} has no readable text.` };
  }
  const [row] = await db
    .insert(schema.advisorDiscussionSources)
    .values({ discussionId: discussion.id, kind: file.link ? "link" : "file", name: file.name.slice(0, 200), blobUrl: file.url, mime: file.mime, size: file.size, url: file.link ?? null, text: text ? clip(text) : null, addedBy: user.id })
    .returning({ id: schema.advisorDiscussionSources.id });
  await touch(discussion, file.name);
  return { ok: true, sourceId: row!.id };
}

/** A file the advisor uploaded (client upload under the company's discussions/ prefix). */
export async function addFileSource(user: User, company: Pick<Company, "id">, discussionId: string, input: { pathname: string; filename: string }): Promise<Result<{ sourceId: string }>> {
  const discussion = await owned(company, discussionId);
  if (!discussion) return { ok: false, error: "Discussion not found." };
  if (!input.pathname.startsWith(discussionBlobPrefix(company.id))) return { ok: false, error: "That file doesn't belong to this company." };
  const full = await roomFor(discussion.id);
  if (full) return { ok: false, error: full };
  const blob = await head(input.pathname).catch(() => null);
  if (!blob) return { ok: false, error: "The upload didn't finish. Try again." };
  const mime = discussionContentType(input.filename, blob.contentType);
  const result = await saveFile(user, discussion, { name: input.filename, url: blob.url, mime, size: blob.size });
  if (result.ok) await track("advisor_discussion_content_added", { userId: user.id, companyId: company.id, props: { kind: "file", reading: readingFor(mime) } });
  return result;
}

/** Text the advisor pasted (an email, notes, a transcript excerpt). */
export async function addTextSource(user: User, company: Pick<Company, "id">, discussionId: string, raw: string, rawName?: string | null): Promise<Result<{ sourceId: string }>> {
  const discussion = await owned(company, discussionId);
  if (!discussion) return { ok: false, error: "Discussion not found." };
  const text = raw.trim();
  if (!text) return { ok: false, error: "Paste some text first." };
  if (text.length > MAX_SOURCE_TEXT) return { ok: false, error: `Pasted text can be up to ${MAX_SOURCE_TEXT.toLocaleString("en-US")} characters. Drop it in as a file instead.` };
  const full = await roomFor(discussion.id);
  if (full) return { ok: false, error: full };
  const name = (rawName?.trim() || `Pasted text: ${discussionTitle(text).slice(0, 50)}`).slice(0, 200);
  const [row] = await db.insert(schema.advisorDiscussionSources).values({ discussionId: discussion.id, kind: "text", name, text, addedBy: user.id }).returning({ id: schema.advisorDiscussionSources.id });
  await touch(discussion, name.replace(/^Pasted text: /, ""));
  await track("advisor_discussion_content_added", { userId: user.id, companyId: company.id, props: { kind: "text" } });
  return { ok: true, sourceId: row!.id };
}

const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^22[4-9]\./, /^2[3-5]\d\./];
const privateAddress = (ip: string) =>
  isIP(ip) === 4 ? PRIVATE_V4.some((r) => r.test(ip)) : /^(::1?$|fc|fd|fe[89ab]|::ffff:(10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.))/i.test(ip);

/** Fetches a public web page, checking each redirect's host resolves to a public address. */
async function fetchPublic(start: URL, fetchImpl: typeof fetch): Promise<{ bytes: Buffer; contentType: string; url: URL }> {
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    if (fetchImpl === fetch) {
      const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
      if (!addresses.length) throw new Error("That address couldn't be found.");
      if (addresses.some((a) => privateAddress(a.address))) throw new Error("That link points to a private network address.");
    }
    const res = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; GrowthGoaledRally/1.0)", accept: "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const next = publicLink(new URL(res.headers.get("location")!, url).toString());
      if (!next) throw new Error("That link redirects somewhere Rally can't follow.");
      url = next;
      continue;
    }
    if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "That page needs a sign-in. Download it and drop the file in instead." : `The page answered with an error (${res.status}).`);
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_DISCUSSION_FILE_BYTES) throw new Error("That page is too large to read.");
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_DISCUSSION_FILE_BYTES) throw new Error("That page is too large to read.");
    return { bytes, contentType: (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase(), url };
  }
  throw new Error("That link redirects too many times.");
}

/** A web link: Google Docs/Sheets/Slides are exported; PDFs are kept as files; other pages are read as text. */
export async function addLinkSource(user: User, company: Pick<Company, "id">, discussionId: string, raw: string, fetchImpl: typeof fetch = fetch): Promise<Result<{ sourceId: string }>> {
  const discussion = await owned(company, discussionId);
  if (!discussion) return { ok: false, error: "Discussion not found." };
  const full = await roomFor(discussion.id);
  if (full) return { ok: false, error: full };
  const link = raw.trim();
  try {
    const google = parseGoogleLink(link);
    if (google) {
      const file = await fetchGoogleExport(google, MAX_DISCUSSION_FILE_BYTES, fetchImpl);
      const mime = discussionContentType(file.filename, file.contentType);
      const blob = await put(`${discussionBlobPrefix(company.id)}${file.filename}`, file.bytes, { access: "private", contentType: mime, addRandomSuffix: true });
      const result = await saveFile(user, discussion, { name: file.filename, url: blob.url, mime, size: file.bytes.length, bytes: file.bytes, link });
      if (result.ok) await track("advisor_discussion_content_added", { userId: user.id, companyId: company.id, props: { kind: "google" } });
      return result;
    }
    const url = publicLink(link);
    if (!url) return { ok: false, error: "Paste a full public web address, starting with https://." };
    const page = await fetchPublic(url, fetchImpl);
    if (page.contentType === "application/pdf") {
      const name = decodeURIComponent(page.url.pathname.split("/").pop() || "linked.pdf").slice(0, 120) || "linked.pdf";
      const blob = await put(`${discussionBlobPrefix(company.id)}${name.endsWith(".pdf") ? name : `${name}.pdf`}`, page.bytes, { access: "private", contentType: "application/pdf", addRandomSuffix: true });
      return saveFile(user, discussion, { name, url: blob.url, mime: "application/pdf", size: page.bytes.length, bytes: page.bytes, link });
    }
    if (page.contentType && !page.contentType.startsWith("text/") && page.contentType !== "application/xhtml+xml") {
      return { ok: false, error: "That link isn't a web page or PDF. Download the file and drop it in instead." };
    }
    const html = page.bytes.toString("utf8");
    const { title, text } = page.contentType === "text/plain" ? { title: null, text: html } : htmlToText(html);
    if (text.length < 40) return { ok: false, error: "Rally couldn't read text on that page (it may need a sign-in or run in the browser). Copy the text and paste it instead." };
    const name = (title || page.url.hostname + page.url.pathname).slice(0, 200);
    const [row] = await db
      .insert(schema.advisorDiscussionSources)
      .values({ discussionId: discussion.id, kind: "link", name, url: page.url.toString(), mime: "text/html", size: page.bytes.length, text: clip(text), addedBy: user.id })
      .returning({ id: schema.advisorDiscussionSources.id });
    await touch(discussion, name);
    await track("advisor_discussion_content_added", { userId: user.id, companyId: company.id, props: { kind: "link" } });
    return { ok: true, sourceId: row!.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error && err.name !== "TimeoutError" ? err.message : "That page took too long to respond. Try again, or paste its text." };
  }
}

/** A file from the resource library (e.g. the standard proposal), or the brand guideline ("brand"). */
export async function addLibrarySource(user: User, company: Pick<Company, "id">, discussionId: string, resourceId: string): Promise<Result<{ sourceId: string }>> {
  const discussion = await owned(company, discussionId);
  if (!discussion) return { ok: false, error: "Discussion not found." };
  const full = await roomFor(discussion.id);
  if (full) return { ok: false, error: full };
  if (resourceId === "brand") {
    const [row] = await db
      .insert(schema.advisorDiscussionSources)
      .values({ discussionId: discussion.id, kind: "text", name: "Growth Goaled brand guideline", text: brandGuideText(), addedBy: user.id })
      .returning({ id: schema.advisorDiscussionSources.id });
    await touch(discussion, "Growth Goaled brand guideline");
    return { ok: true, sourceId: row!.id };
  }
  const r = await getResource(resourceId);
  if (!r) return { ok: false, error: "That file isn't in the library any more." };
  if (!readingFor(r.mime)) return { ok: false, error: "Rally can't read that kind of file. Use a PDF, Word, PowerPoint, Excel, text or image file." };
  const result = await saveFile(user, discussion, { name: r.title, url: r.blobUrl, mime: r.mime, size: r.size });
  if (result.ok) await track("advisor_discussion_content_added", { userId: user.id, companyId: company.id, props: { kind: "library", category: r.category } });
  return result;
}

export async function removeSource(company: Pick<Company, "id">, discussionId: string, sourceId: string): Promise<boolean> {
  const discussion = await owned(company, discussionId);
  if (!discussion) return false;
  const gone = await db
    .delete(schema.advisorDiscussionSources)
    .where(and(eq(schema.advisorDiscussionSources.id, sourceId), eq(schema.advisorDiscussionSources.discussionId, discussion.id)))
    .returning({ id: schema.advisorDiscussionSources.id });
  return gone.length > 0;
}

export async function renameDiscussion(company: Pick<Company, "id">, discussionId: string, raw: string): Promise<Result> {
  const title = raw.trim();
  if (!title) return { ok: false, error: "Give the discussion a name." };
  const updated = await db
    .update(schema.advisorDiscussions)
    .set({ title: title.slice(0, 120) })
    .where(and(eq(schema.advisorDiscussions.id, discussionId), eq(schema.advisorDiscussions.companyId, company.id)))
    .returning({ id: schema.advisorDiscussions.id });
  return updated.length ? { ok: true } : { ok: false, error: "Discussion not found." };
}

export async function deleteDiscussion(company: Pick<Company, "id">, discussionId: string): Promise<boolean> {
  const gone = await db
    .delete(schema.advisorDiscussions)
    .where(and(eq(schema.advisorDiscussions.id, discussionId), eq(schema.advisorDiscussions.companyId, company.id)))
    .returning({ id: schema.advisorDiscussions.id });
  return gone.length > 0;
}

/** The discussion's content as the model will see it; text across sources is capped, newest content kept whole first. */
export async function modelSources(sources: DiscussionView["sources"]): Promise<{ sources: DiscussionInputSource[]; skipped: string[] }> {
  const out: DiscussionInputSource[] = [];
  const skipped: string[] = [];
  let textBudget = MAX_TOTAL_TEXT;
  for (const s of sources) {
    const reading = s.mime ? readingFor(s.mime) : null;
    try {
      if (s.blobUrl && (reading === "pdf" || reading === "image")) {
        const bytes = await readBlob(s.blobUrl);
        out.push(reading === "pdf" ? { kind: "pdf", name: s.name, base64: bytes.toString("base64") } : { kind: "image", name: s.name, base64: bytes.toString("base64"), mediaType: s.mime as "image/png" });
      } else if (s.text) {
        if (textBudget <= 0) {
          skipped.push(s.name);
          continue;
        }
        const text = s.text.length > textBudget ? clip(s.text, textBudget) : s.text;
        textBudget -= text.length;
        out.push({ kind: "text", name: s.name, text, url: s.url });
      }
    } catch {
      skipped.push(s.name);
    }
  }
  return { sources: out, skipped };
}

/** Saves the advisor's message and Rally's answer about the discussion's content. */
export async function sendDiscussionMessage(user: User, company: Company, discussionId: string, raw: string, opts: { retry?: boolean; fetchImpl?: typeof fetch } = {}): Promise<Result> {
  const text = raw.trim();
  if (!opts.retry) {
    if (!text) return { ok: false, error: "Type a message first." };
    if (text.length > MAX_DISCUSSION_MESSAGE) return { ok: false, error: `Keep messages under ${MAX_DISCUSSION_MESSAGE.toLocaleString("en-US")} characters.` };
  }
  let view = await getDiscussion(company, discussionId);
  if (!view) return { ok: false, error: "Discussion not found." };
  if (!opts.retry) await db.insert(schema.advisorDiscussionMessages).values({ discussionId, role: "user", content: text, authorId: user.id });
  // Links typed into the message are opened and added as content, like ones added with "Add a link",
  // so Rally reads them with the rest. What couldn't be opened is told to Rally, with the reason.
  const linkNotes: string[] = [];
  if (!opts.retry) {
    const have = new Set(view.sources.flatMap((s) => (s.url ? [s.url.replace(/\/$/, "").toLowerCase()] : [])));
    const links = messageLinks(text).filter((l) => !have.has(l.replace(/\/$/, "").toLowerCase()));
    for (const link of links) {
      const r = await addLinkSource(user, company, discussionId, link, opts.fetchImpl);
      linkNotes.push(r.ok ? `Opened ${link} and added it to the content.` : `Couldn't open ${link}: ${r.error}`);
    }
    if (links.length) view = (await getDiscussion(company, discussionId))!;
  }
  const history = [
    ...view.messages.map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content, author: m.authorId ? (view.authors.get(m.authorId) ?? null) : null })),
    ...(opts.retry ? [] : [{ role: "user" as const, content: text, author: user.name || user.email }]),
  ];
  if (history.at(-1)?.role !== "user") return { ok: false, error: "Nothing to answer." };
  const [{ sources, skipped }, context] = await Promise.all([modelSources(view.sources), chatContext(company, { compensation: false })]);
  if (linkNotes.length) history[history.length - 1]!.content += `\n\n(Links in this message: ${linkNotes.join(" ")})`;
  if (skipped.length) history[history.length - 1]!.content += `\n\n(Not included this turn: ${skipped.join(", ")}.)`;
  let result;
  try {
    result = await discussionTurn({ company: { name: company.name }, context, sources, history });
  } catch (err) {
    console.error("[discussion] Turn failed", err);
    const error = err instanceof DiscussionError ? err.message : isAiConfigError(err) ? aiProblemForStaff(err) : "Rally couldn't answer just now. Your message is saved; try again.";
    return { ok: false, error };
  }
  await db.insert(schema.advisorDiscussionMessages).values({ discussionId, role: "assistant", content: result.reply, model: result.model, tokensIn: result.tokensIn, tokensOut: result.tokensOut });
  const firstMessage = !view.messages.some((m) => m.role === "user");
  await db
    .update(schema.advisorDiscussions)
    .set({ updatedAt: new Date(), ...(firstMessage && !view.sources.length && view.discussion.title === "New discussion" ? { title: discussionTitle(text) } : {}) })
    .where(eq(schema.advisorDiscussions.id, discussionId));
  await track("advisor_discussion_message", { userId: user.id, companyId: company.id, props: { sources: sources.length } });
  return { ok: true };
}
