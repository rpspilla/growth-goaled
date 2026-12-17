/** Resource library (Dec 17, 2026): categories, accepted files and the private blob prefix. */

export const RESOURCE_CATEGORIES = {
  proposal: { label: "Proposals", one: "proposal", blurb: "Client proposals to reuse. The standard one is where every new proposal starts." },
  template: { label: "Templates", one: "template", blurb: "Decks, plans, models and documents to start client work from." },
  brand_asset: { label: "Brand assets", one: "brand asset", blurb: "Logos, marks, colour files and imagery." },
  guideline: { label: "Guidelines", one: "guideline", blurb: "Brand, writing and delivery standards." },
} as const;
export type ResourceCategory = keyof typeof RESOURCE_CATEGORIES;
export const isResourceCategory = (v: unknown): v is ResourceCategory => typeof v === "string" && v in RESOURCE_CATEGORIES;

export const RESOURCE_PREFIX = "resources/";
export const MAX_RESOURCE_BYTES = 50 * 1024 * 1024;

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  zip: "application/zip",
  ttf: "font/ttf",
  otf: "font/otf",
  woff2: "font/woff2",
};
export const RESOURCE_CONTENT_TYPES = [...new Set(Object.values(TYPES))];
export const RESOURCE_ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(",");

export function resourceContentType(filename: string, reported: string): string {
  if (RESOURCE_CONTENT_TYPES.includes(reported)) return reported;
  return TYPES[filename.toLowerCase().split(".").pop() ?? ""] ?? (reported || "application/octet-stream");
}

export function resourceFileProblem(filename: string, mime: string, size: number): string | null {
  if (!RESOURCE_CONTENT_TYPES.includes(mime)) return "Upload PDF, Word, PowerPoint, Excel, CSV, text, image, SVG, font or ZIP files. Export Keynote or Pages files as PDF first.";
  if (size > MAX_RESOURCE_BYTES) return "Files can be up to 50 MB.";
  return null;
}

/** Opened in the browser (the rest download). SVG always downloads, since it can carry scripts. */
export const opensInline = (mime: string) => mime === "application/pdf" || ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mime);

export const titleFromFilename = (filename: string) =>
  filename
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120) || "Untitled";
