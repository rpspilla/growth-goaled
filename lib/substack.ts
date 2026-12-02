/**
 * Substack posts as a source of CRO knowledge (Dec 2, 2026). Two ways in, both ending in the same
 * SubstackPost shape:
 * - the export Substack gives a writer (Settings → Exports: a .zip with posts.csv and posts/<id>.html,
 *   every post including paid ones), read in the browser;
 * - the publication's public feed (<address>/feed: recent posts, paid ones only up to the paywall),
 *   read on the server.
 * A post is identified by its slug (the part after /p/ in its address), the same from both sources, so
 * a post imported from the export isn't imported again from the feed. No DOM or Node APIs here: the
 * export is parsed in the browser and the feed on the server.
 */

import { parseCsv } from "@/lib/file-profile";

export type SubstackPost = {
  /** The post's slug: stable across the export and the feed. */
  key: string;
  title: string;
  subtitle: string;
  /** Its public address, when known. */
  url: string | null;
  /** ISO date published, when known. */
  date: string | null;
  /** Plain text of the post (paragraphs separated by blank lines), capped at MAX_POST_CHARS. */
  text: string;
  /** Paid-only post. */
  paid: boolean;
  /**
   * The title its links show, when the title alone doesn't tell it apart: posts sharing a title (a
   * series' episodes) add their subtitle. Set by distinctTitles.
   */
  linkTitle?: string;
  /** Shares its title with another post and has no subtitle: each record's link adds the record's own title. */
  titleShared?: boolean;
};

/** Long posts are cut here: enough for any essay, and it keeps a batch of posts within a request. */
export const MAX_POST_CHARS = 40_000;
/** Shorter than this (after cleanup) has no knowledge to extract: announcements, link posts, empty drafts. */
export const MIN_POST_CHARS = 400;

export class SubstackError extends Error {}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", middot: "·", copy: "©", trade: "™", reg: "®" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** A post's HTML as readable plain text: headings, paragraphs, list items and quotes on their own lines. */
export function htmlToText(html: string): string {
  const text = html
    // Not content: scripts, styles, Substack's subscribe/share widgets, captions' image markup, buttons.
    .replace(/<(script|style|noscript|svg|button|form)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<div[^>]*class="[^"]*(subscription-widget|subscribe-widget|share-dialog|button-wrapper|captioned-button|footnote-anchor)[^"]*"[\s\S]*?<\/div>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n## ")
    .replace(/<\/(p|div|h[1-6]|blockquote|ul|ol|li|tr|table|figure|figcaption|pre)>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .replace(/[ \t ]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/^## *$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const cap = (s: string) => (s.length > MAX_POST_CHARS ? `${s.slice(0, MAX_POST_CHARS)}\n\n[Post shortened for import.]` : s);
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
const isoDate = (s: string | undefined) => {
  if (!s?.trim()) return null;
  const d = new Date(s.trim());
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * The publication's address from what someone types ("ryan.substack.com", "https://news.example.com/",
 * "https://ryan.substack.com/p/some-post"): its https origin. Null when it isn't a public web address.
 */
export function publicationOrigin(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  // Public names only: no IP addresses, localhost or single-label hosts.
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (host === "substack.com" || host === "www.substack.com") return null; // the platform, not a publication
  return `https://${host}`;
}

/** The slug of a post address (".../p/<slug>"), or null. */
export function slugFromUrl(url: string): string | null {
  const m = /\/p\/([^/?#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]!).toLowerCase() : null;
}

/**
 * Posts from the files of a Substack export (path → contents). Published newsletter posts only: drafts,
 * podcasts and threads without text are left out. `origin` (optional) gives each post its public address.
 */
export function postsFromExport(files: Record<string, string>, origin: string | null = null): SubstackPost[] {
  const csvPath = Object.keys(files).find((p) => /(^|\/)posts\.csv$/i.test(p));
  if (!csvPath) throw new SubstackError("That isn't a Substack export: it has no posts.csv. In Substack, go to Settings → Exports, create an export and upload the .zip it gives you.");
  const rows = parseCsv(files[csvPath]!.replace(/^﻿/, ""));
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const [iId, iDate, iPub, iType, iAudience, iTitle, iSubtitle] = ["post_id", "post_date", "is_published", "type", "audience", "title", "subtitle"].map(col);
  if (iId! < 0) throw new SubstackError("posts.csv in that export has no post_id column. Upload the .zip exactly as Substack gave it to you.");
  const html = new Map<string, string>();
  for (const [path, content] of Object.entries(files)) {
    const m = /(?:^|\/)posts\/([^/]+)\.html$/i.exec(path);
    if (m) html.set(m[1]!, content);
  }
  const posts: SubstackPost[] = [];
  for (const row of rows.slice(1)) {
    const id = row[iId!]?.trim();
    if (!id) continue;
    if (iPub! >= 0 && !/^true$/i.test(row[iPub!]?.trim() ?? "")) continue;
    const type = iType! >= 0 ? (row[iType!]?.trim().toLowerCase() ?? "") : "newsletter";
    if (type && type !== "newsletter") continue;
    const body = html.get(id);
    if (!body) continue;
    // "123456.my-post-slug": the slug is what follows the numeric id.
    const slug = (id.includes(".") ? id.slice(id.indexOf(".") + 1) : slugify(row[iTitle!] ?? id)).toLowerCase();
    posts.push({
      key: slug,
      title: (row[iTitle!] ?? "").trim() || slug,
      subtitle: (row[iSubtitle!] ?? "").trim(),
      url: origin ? `${origin}/p/${slug}` : null,
      date: isoDate(row[iDate!]),
      text: cap(htmlToText(body)),
      paid: iAudience! >= 0 && /only_paid|paid/i.test(row[iAudience!] ?? ""),
    });
  }
  return posts;
}

function tag(item: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(item);
  if (!m) return "";
  const v = m[1]!.trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(v);
  return cdata ? cdata[1]! : decodeEntities(v);
}

/** Posts from a publication's RSS feed (full text where the feed carries it, else the description). */
export function postsFromFeed(xml: string): SubstackPost[] {
  if (!/<rss[\s>]|<channel[\s>]/i.test(xml)) throw new SubstackError("That address didn't return a Substack feed. Check it's your publication's address, e.g. yourname.substack.com.");
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const posts: SubstackPost[] = [];
  for (const item of items) {
    const link = tag(item, "link").trim();
    const title = htmlToText(tag(item, "title"));
    const key = slugFromUrl(link) ?? (title ? slugify(title) : null);
    if (!key) continue;
    const body = tag(item, "content:encoded") || tag(item, "description");
    posts.push({
      key,
      title: title || key,
      subtitle: htmlToText(tag(item, "description")).slice(0, 300),
      url: link || null,
      date: isoDate(tag(item, "pubDate")),
      text: cap(htmlToText(body)),
      paid: false,
    });
  }
  return posts;
}

/** Posts worth extracting knowledge from: enough text, not already imported, newest first, one per key. */
export function postsToImport(posts: SubstackPost[], alreadyImported: Set<string>): { toImport: SubstackPost[]; already: number; tooShort: number } {
  const seen = new Set<string>();
  const toImport: SubstackPost[] = [];
  let already = 0;
  let tooShort = 0;
  for (const p of [...posts].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))) {
    if (seen.has(p.key)) continue;
    seen.add(p.key);
    if (alreadyImported.has(p.key)) already++;
    else if (p.text.length < MIN_POST_CHARS) tooShort++;
    else toImport.push(p);
  }
  return { toImport, already, tooShort };
}

const MAX_LINK_TITLE = 160;
const titleKey = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Posts whose title another post shares (a series' episodes) get a title their links can tell apart:
 * "Series title: subtitle", or, with no subtitle, a flag so each record's link adds its own title.
 * Posts with a unique title are unchanged.
 */
export function distinctTitles(posts: SubstackPost[]): SubstackPost[] {
  const count = new Map<string, number>();
  for (const p of posts) count.set(titleKey(p.title), (count.get(titleKey(p.title)) ?? 0) + 1);
  return posts.map((p) => {
    if ((count.get(titleKey(p.title)) ?? 0) < 2) return p;
    const subtitle = p.subtitle.trim();
    return subtitle ? { ...p, linkTitle: `${p.title}: ${subtitle}`.slice(0, MAX_LINK_TITLE) } : { ...p, titleShared: true };
  });
}

/** The title a record's article link shows (see distinctTitles). */
export function linkTitleFor(post: Pick<SubstackPost, "title" | "linkTitle" | "titleShared">, recordTitle: string): string {
  if (post.linkTitle) return post.linkTitle;
  if (post.titleShared) return `${post.title}: ${recordTitle}`.slice(0, MAX_LINK_TITLE);
  return post.title.slice(0, 300);
}

/** The record's source key for the nth piece of knowledge from a post: re-imports recognise the post by it. */
export const recordSourceKey = (postKey: string, n: number) => `substack:${postKey}:${n}`;
export const postKeyOf = (sourceKey: string | null) => (sourceKey?.startsWith("substack:") ? sourceKey.slice(9, sourceKey.lastIndexOf(":")) : null);
