import { z } from "zod";

/**
 * Assets built from an advisor's Rally discussion (Dec 17, 2026): one-pagers, documents, slides and
 * proposals. Rally fills this structure; the app renders it in the brand standard (lib/brand.ts), so
 * every asset looks the same and nothing Rally writes runs as code.
 */

export const ASSET_KINDS = {
  one_pager: { label: "One-pager", format: "letter", pages: "exactly 1 page", brief: "A one-page summary for the founder or their board: the situation, what we recommend, and the next steps." },
  document: { label: "Document", format: "letter", pages: "2 to 6 pages", brief: "A written document (plan, memo, assessment or brief) built from this discussion." },
  slides: { label: "Slides", format: "slides", pages: "5 to 12 slides", brief: "A short deck to walk the founder or their team through this, one idea per slide." },
  proposal: { label: "Proposal", format: "letter", pages: "the standard's seven pages (cover, executive summary, why now, the advisor, phase 1, phase 2, investment)", brief: "A proposal for this company, following the standard proposal's structure and voice." },
} as const;
export type AssetKind = keyof typeof ASSET_KINDS;
export const isAssetKind = (v: unknown): v is AssetKind => typeof v === "string" && v in ASSET_KINDS;

export const BLOCK_TYPES = ["text", "stats", "cards", "timeline", "steps", "rows", "bullets", "compare", "pricing", "closing"] as const;

const item = z.object({
  eyebrow: z.string().optional().describe("Small uppercase label, e.g. PHASE 1 · DEC 9–31"),
  title: z.string().optional(),
  value: z.string().optional().describe("A figure or price, e.g. $2M, ~200, $8,000"),
  unit: z.string().optional().describe("After a price: fixed, per month"),
  body: z.string().optional(),
  when: z.string().optional().describe("Timeline or step date, e.g. JUL, DEC 14–17"),
  highlight: z.boolean().optional().describe("The one item to show as the dark card"),
});

export const blockSchema = z.object({
  type: z.enum(BLOCK_TYPES).describe(
    "text: paragraphs in body. stats: 2-4 figure cards (value + body caption). cards: 2-4 cards (eyebrow, title, body). timeline: dated rows (when, title, body). steps: numbered steps (title, when, body). rows: label/value rows (title = label, body = value). bullets: a list (items[].body). compare: two items, today and the goal (eyebrow, value, body). pricing: 1-3 priced cards (eyebrow, title, value, unit, body). closing: a dark sign-off band (title = line, accent = italic green end, body = name, role and email).",
  ),
  title: z.string().optional().describe("Small serif subheading above the block, e.g. What we've built together"),
  accent: z.string().optional().describe("closing only: the italic green phrase that ends the line"),
  body: z.string().optional(),
  columns: z.number().int().min(1).max(4).optional(),
  items: z.array(item).optional(),
});

export const pageSchema = z.object({
  theme: z.enum(["dark", "light"]).describe("dark for the cover and at most one other page; light otherwise"),
  cover: z.boolean().optional().describe("The cover (first page of a document, proposal or deck)"),
  eyebrow: z.string().optional().describe("Section label, e.g. EXECUTIVE SUMMARY"),
  headline: z.string().describe("The plain first line of the headline"),
  accent: z.string().optional().describe("The italic green second line that makes the point"),
  lede: z.string().optional().describe("One or two sentences of context under the headline"),
  blocks: z.array(blockSchema),
  preparedFor: z.string().optional().describe("Cover only: name and role, e.g. Jane Doe, CEO, Acme"),
  preparedBy: z.string().optional().describe("Cover only: name, role and email"),
  footer: z.string().optional().describe("Cover only: one line of credentials"),
});

export const assetSchema = z.object({
  title: z.string().describe("The asset's name, e.g. 2027 Growth Plan Proposal"),
  client: z.string().describe("The client's name as it should appear in the running header"),
  pages: z.array(pageSchema),
});

export type AssetBlock = z.infer<typeof blockSchema>;
export type AssetPage = z.infer<typeof pageSchema>;
export type AssetContent = z.infer<typeof assetSchema>;

export const MAX_BRIEF = 4000;
