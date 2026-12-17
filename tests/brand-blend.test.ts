import { describe, expect, it } from "vitest";
import { blendBrand, contrast, normalizeHex, safeLogoUrl, usableBrandColor } from "@/lib/brand-blend";
import { parseSiteProfile } from "@/lib/site-profile";

describe("co-branding colours", () => {
  it("normalizes hex and drops near-white or near-black theme colours", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("1f6feb")).toBe("#1f6feb");
    expect(normalizeHex("blue")).toBeNull();
    expect(usableBrandColor("#ffffff")).toBeNull();
    expect(usableBrandColor("#000000")).toBeNull();
    expect(usableBrandColor("#1F6FEB")).toBe("#1f6feb");
  });

  it("keeps text in the client's colour readable on paper and on ink", () => {
    for (const c of ["#1f6feb", "#ffd400", "#0a2540", "#e11d48"]) {
      const b = blendBrand({ name: "Co", color: c, logoUrl: null })!;
      expect(b.custom).toBe(true);
      expect(b.band).toBe(c);
      expect(contrast(b.onPaper, "#F3F5F1")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(b.onInk, "#141923")).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("falls back to Growth Goaled's greens without a colour", () => {
    expect(blendBrand({ name: "Co", color: null, logoUrl: null })).toMatchObject({ custom: false, band: "#38CF83" });
    expect(blendBrand(null)).toBeNull();
  });

  it("only shows https logos", () => {
    expect(safeLogoUrl("https://acme.com/logo.png")).toBe("https://acme.com/logo.png");
    expect(safeLogoUrl("http://acme.com/logo.png")).toBeNull();
    expect(safeLogoUrl("javascript:alert(1)")).toBeNull();
  });

  it("reads a website's theme colour", () => {
    const base = new URL("https://acme.com/");
    expect(parseSiteProfile(`<head><meta name="theme-color" content="#1F6FEB"></head>`, base).brandColor).toBe("#1f6feb");
    expect(parseSiteProfile(`<head><meta name="theme-color" content="#ffffff"></head>`, base).brandColor).toBeNull();
    expect(parseSiteProfile(`<head></head>`, base).brandColor).toBeNull();
  });
});
