import { strFromU8, unzipSync } from "fflate";

/**
 * Advisor discussions (Dec 17, 2026): what can be dropped in, and how each kind is read for Rally.
 * Pure helpers; storage and the model call are in lib/data/discussions.ts and lib/ai/discussion.ts.
 */

/** Private blob prefix for a company's discussion files (staff only; never under the founder's prefix). */
export const discussionBlobPrefix = (companyId: string) => `discussions/${companyId}/`;

export const MAX_DISCUSSION_FILE_BYTES = 25 * 1024 * 1024;
/** Claude reads PDFs up to this size and images up to 5 MB. */
export const MAX_DISCUSSION_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_DISCUSSION_IMAGE_BYTES = 5 * 1024 * 1024;
/** Text kept per source, and across all of a discussion's sources sent with a turn. */
export const MAX_SOURCE_TEXT = 150_000;
export const MAX_TOTAL_TEXT = 400_000;
export const MAX_SOURCES = 12;
export const MAX_DISCUSSION_MESSAGE = 8000;

export type DiscussionReading = "pdf" | "image" | "docx" | "pptx" | "xlsx" | "text";

const TYPES: Record<string, DiscussionReading> = {
  "application/pdf": "pdf",
  "image/png": "image",
  "image/jpeg": "image",
  "image/webp": "image",
  "image/gif": "image",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "text",
  "text/plain": "text",
  "text/markdown": "text",
  "text/html": "text",
};

export const DISCUSSION_CONTENT_TYPES = Object.keys(TYPES);
export const DISCUSSION_ACCEPT = ".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.gif";

const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
};

/** The content type to use for a dropped file (browsers often report none for .md or .pptx). */
export function discussionContentType(filename: string, reported: string): string {
  if (TYPES[reported]) return reported;
  return BY_EXTENSION[filename.toLowerCase().split(".").pop() ?? ""] ?? (reported || "application/octet-stream");
}

export const readingFor = (mime: string): DiscussionReading | null => TYPES[mime] ?? null;

/** Why a file can't be discussed, or null when it can. */
export function discussionFileProblem(filename: string, mime: string, size: number): string | null {
  const ext = filename.toLowerCase().split(".").pop();
  const reading = readingFor(mime);
  if (!reading) {
    if (ext === "ppt" || ext === "key") return "Save presentations as .pptx or PDF first.";
    if (ext === "doc" || ext === "pages") return "Save documents as .docx or PDF first.";
    if (ext === "xls" || ext === "numbers") return "Save spreadsheets as .xlsx or .csv first.";
    return "Rally can read PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV, text and image files.";
  }
  if (size > MAX_DISCUSSION_FILE_BYTES) return "Files can be up to 25 MB.";
  if (reading === "pdf" && size > MAX_DISCUSSION_PDF_BYTES) return "PDFs can be up to 20 MB. Split or compress the file.";
  if (reading === "image" && size > MAX_DISCUSSION_IMAGE_BYTES) return "Images can be up to 5 MB.";
  return null;
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

/** The runs of text (w:t / a:t) in each paragraph (w:p / a:p) of an Office XML part. */
function paragraphs(xml: string, ns: "w" | "a"): string[] {
  const out: string[] = [];
  for (const p of xml.match(new RegExp(`<${ns}:p[ >][\\s\\S]*?</${ns}:p>`, "g")) ?? []) {
    const runs = [...p.matchAll(new RegExp(`<${ns}:t(?: [^>]*)?>([\\s\\S]*?)</${ns}:t>`, "g"))].map((m) => decodeXml(m[1]!));
    const line = runs.join("").trim();
    if (line) out.push(line);
  }
  return out;
}

function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(bytes);
  } catch {
    throw new Error("The file couldn't be opened. Check it isn't damaged or password-protected.");
  }
}

/** A Word document's text, paragraph by paragraph. */
export function docxText(bytes: Uint8Array): string {
  const files = unzip(bytes);
  const doc = files["word/document.xml"];
  if (!doc) throw new Error("That doesn't look like a Word document.");
  return paragraphs(strFromU8(doc), "w").join("\n");
}

/** A PowerPoint deck's text, slide by slide (with speaker notes). */
export function pptxText(bytes: Uint8Array): string {
  const files = unzip(bytes);
  const num = (name: string) => Number(name.match(/(\d+)\.xml$/)?.[1] ?? 0);
  const slides = Object.keys(files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => num(a) - num(b));
  if (!slides.length) throw new Error("That doesn't look like a PowerPoint deck.");
  return slides
    .map((name) => {
      const n = num(name);
      const body = paragraphs(strFromU8(files[name]!), "a").join("\n");
      const notesXml = files[`ppt/notesSlides/notesSlide${n}.xml`];
      const notes = notesXml ? paragraphs(strFromU8(notesXml), "a").filter((l) => !/^\d+$/.test(l)).join("\n") : "";
      return `## Slide ${n}\n${body}${notes ? `\n[Speaker notes] ${notes}` : ""}`;
    })
    .join("\n\n");
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

/** A web page's title and readable text (scripts, styles and navigation chrome removed). */
export function htmlToText(html: string): { title: string | null; text: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim() || null;
  const text = html
    .replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/blockquote)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
      e.startsWith("#x") ? String.fromCodePoint(parseInt(e.slice(2), 16)) : e.startsWith("#") ? String.fromCodePoint(Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n[ \n]*/g, "\n")
    .trim();
  return { title: title ? decodeXml(title) : null, text };
}

/**
 * A link Rally may fetch: http(s) on a public host. Local, private-network and bare-IP addresses are
 * refused, so a pasted link can't reach anything inside the hosting network.
 */
export function publicLink(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host === "localhost" || /\.(localhost|local|internal|lan|home|corp)$/.test(host)) return null;
  // IPv4 literals and IPv6 literals ([...]) are refused outright: a real page has a name.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  return url;
}

/** Most links Rally opens from one message. */
export const MAX_MESSAGE_LINKS = 3;

/**
 * The web links typed into a message, in order, without the punctuation that ends a sentence
 * ("see https://acme.com/overview." → https://acme.com/overview), each once.
 */
export function messageLinks(text: string, max = MAX_MESSAGE_LINKS): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    let link = m[0];
    // Drop trailing sentence punctuation, and a closing bracket that has no opening one in the link.
    for (;;) {
      const trimmed = link.replace(/[.,;:!?'"*_]+$/, "");
      const close = trimmed.match(/[)\]}]$/)?.[0];
      const open = close ? { ")": "(", "]": "[", "}": "{" }[close]! : null;
      const unbalanced = close && trimmed.split(open!).length <= trimmed.split(close).length - 1;
      const next = unbalanced ? trimmed.slice(0, -1) : trimmed;
      if (next === link) break;
      link = next;
    }
    const key = link.replace(/\/$/, "").toLowerCase();
    if (!out.some((o) => o.replace(/\/$/, "").toLowerCase() === key)) out.push(link);
    if (out.length >= max) break;
  }
  return out;
}

/** A short title for a new discussion from what started it. */
export function discussionTitle(seed: string): string {
  const line = seed.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line || "Discussion";
}

/** Shortens text to the per-source limit, saying so. */
export function clip(text: string, max = MAX_SOURCE_TEXT): string {
  return text.length > max ? `${text.slice(0, max)}\n\n[Truncated: the rest of this content was too long to include.]` : text;
}
