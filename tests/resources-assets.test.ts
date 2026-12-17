import { describe, expect, it } from "vitest";
import { opensInline, resourceContentType, resourceFileProblem, titleFromFilename } from "@/lib/resources";
import { brandGuideText, PALETTE, PROPOSAL_SECTIONS } from "@/lib/brand";
import { ASSET_KINDS, assetSchema, isAssetKind, setAssetText, type AssetContent } from "@/lib/assets";

describe("resource library files", () => {
  it("types files by name and explains what it won't take", () => {
    expect(resourceContentType("Logo.SVG", "")).toBe("image/svg+xml");
    expect(resourceContentType("deck.pptx", "application/octet-stream")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(resourceFileProblem("a.pdf", "application/pdf", 1000)).toBeNull();
    expect(resourceFileProblem("a.key", "application/x-iwork-keynote-sffkey", 1000)).toMatch(/Keynote/);
    expect(resourceFileProblem("big.pdf", "application/pdf", 51 * 1024 * 1024)).toMatch(/50 MB/);
  });
  it("opens PDFs and pictures in the browser, never SVG", () => {
    expect(opensInline("application/pdf")).toBe(true);
    expect(opensInline("image/png")).toBe(true);
    expect(opensInline("image/svg+xml")).toBe(false);
  });
  it("names files from their file name", () => {
    expect(titleFromFilename("Acme_2027-Growth_Plan_Proposal (1).pdf")).toBe("Acme 2027 Growth Plan Proposal (1)");
  });
});

describe("brand standard", () => {
  it("carries the palette, seven proposal pages and no client details", () => {
    expect(PALETTE.map((s) => s.hex)).toEqual(expect.arrayContaining(["#141923", "#38CF83", "#277855", "#F3F5F1"]));
    expect(PROPOSAL_SECTIONS).toHaveLength(7);
    const text = brandGuideText();
    expect(text).toContain("Instrument Serif");
    expect(text).not.toMatch(/fasten|jason|thomas|anisha|\$\d/i);
  });
});

describe("asset structure", () => {
  it("knows its kinds and validates content", () => {
    expect(Object.keys(ASSET_KINDS)).toEqual(["one_pager", "document", "slides", "proposal"]);
    expect(isAssetKind("slides")).toBe(true);
    expect(isAssetKind("poster")).toBe(false);
    const ok = assetSchema.safeParse({ title: "T", client: "C", pages: [{ theme: "light", headline: "H", blocks: [{ type: "stats", items: [{ value: "$1M", body: "ARR" }] }] }] });
    expect(ok.success).toBe(true);
    expect(assetSchema.safeParse({ title: "T", client: "C", pages: [{ theme: "neon", headline: "H", blocks: [] }] }).success).toBe(false);
    expect(assetSchema.safeParse({ title: "T", client: "C", pages: [{ theme: "light", headline: "H", blocks: [{ type: "html", body: "<script>" }] }] }).success).toBe(false);
  });
});

describe("setAssetText (editing in place)", () => {
  const base = (): AssetContent => ({
    title: "Plan",
    client: "Acme",
    pages: [{ theme: "light", headline: "Old", accent: "Make it count.", blocks: [{ type: "stats", title: "Numbers", items: [{ value: "3", body: "deals" }] }] }],
  });
  it("sets text that's already there, anywhere in the asset", () => {
    const r = setAssetText(base(), ["pages", 0, "blocks", 0, "items", 0, "value"], " 12 ");
    expect(r.ok && r.content.pages[0]!.blocks[0]!.items![0]!.value).toBe("12");
    const t = setAssetText(base(), ["title"], "Board plan");
    expect(t.ok && t.content.title).toBe("Board plan");
    const h = setAssetText(base(), ["pages", 0, "headline"], "New\r\n\n\n\nline");
    expect(h.ok && h.content.pages[0]!.headline).toBe("New\n\nline");
  });
  it("removes optional text when emptied, but keeps what a page needs", () => {
    const r = setAssetText(base(), ["pages", 0, "accent"], "  ");
    expect(r.ok && "accent" in r.content.pages[0]!).toBe(false);
    expect(setAssetText(base(), ["pages", 0, "headline"], "")).toMatchObject({ ok: false });
    expect(setAssetText(base(), ["title"], "")).toMatchObject({ ok: false });
    expect(setAssetText(base(), ["client"], "")).toMatchObject({ ok: false });
  });
  it("refuses anything but existing text: new fields, layout, out of range, wrong types", () => {
    for (const path of [["pages", 0, "lede"], ["pages", 0, "theme"], ["pages", 0, "blocks", 0, "type"], ["pages", 1, "headline"], ["pages", 0, "blocks", 0, "items", 5, "body"], ["pages", "0", "headline"], ["__proto__", "x"], "title", null]) {
      expect(setAssetText(base(), path, "x")).toMatchObject({ ok: false });
    }
    expect(setAssetText(base(), ["title"], 5)).toMatchObject({ ok: false });
    expect(setAssetText(base(), ["title"], "x".repeat(4001))).toMatchObject({ ok: false });
  });
  it("leaves the original untouched", () => {
    const c = base();
    setAssetText(c, ["pages", 0, "headline"], "Changed");
    expect(c.pages[0]!.headline).toBe("Old");
  });
});

