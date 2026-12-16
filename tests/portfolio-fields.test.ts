import { describe, expect, it } from "vitest";
import { formatEquity, isEngagementType, isPortfolioField, parseAmount, parseEquity, parseGrowth, parseText } from "@/lib/portfolio-fields";

describe("portfolio inline fields", () => {
  it("reads amounts with suffixes and symbols", () => {
    expect(parseAmount("4.2M")).toBe(4_200_000);
    expect(parseAmount("$8,500,000")).toBe(8_500_000);
    expect(parseAmount("850k")).toBe(850_000);
    expect(parseAmount("1.5bn")).toBe(1_500_000_000);
    expect(parseAmount("lots")).toBeNull();
  });

  it("reads equity as shares or percent", () => {
    expect(parseEquity("2.5%")).toEqual({ ok: true, value: { value: 2.5, unit: "percent" } });
    expect(parseEquity("3 percent")).toEqual({ ok: true, value: { value: 3, unit: "percent" } });
    expect(parseEquity("120,000 shares")).toEqual({ ok: true, value: { value: 120_000, unit: "shares" } });
    expect(parseEquity("120k")).toEqual({ ok: true, value: { value: 120_000, unit: "shares" } });
    expect(parseEquity("")).toEqual({ ok: true, value: null });
    expect(parseEquity("150%").ok).toBe(false);
    expect(parseEquity("10.5 shares").ok).toBe(false);
    expect(parseEquity("some").ok).toBe(false);
  });

  it("formats equity", () => {
    expect(formatEquity({ value: 2.5, unit: "percent" })).toBe("2.5%");
    expect(formatEquity({ value: 120000, unit: "shares" })).toBe("120,000 shares");
    expect(formatEquity({ value: null, unit: null })).toBeNull();
  });

  it("reads growth as a percent, including negative", () => {
    expect(parseGrowth("72%")).toEqual({ ok: true, value: 72 });
    expect(parseGrowth("-15")).toEqual({ ok: true, value: -15 });
    expect(parseGrowth("2000").ok).toBe(false);
    expect(parseGrowth("fast").ok).toBe(false);
  });

  it("limits free text and clears on empty", () => {
    expect(parseText("  Jane Doe ", 200)).toEqual({ ok: true, value: "Jane Doe" });
    expect(parseText("", 200)).toEqual({ ok: true, value: null });
    expect(parseText("x".repeat(201), 200).ok).toBe(false);
  });

  it("knows its fields and engagement types", () => {
    expect(isPortfolioField("equity")).toBe(true);
    expect(isPortfolioField("health")).toBe(false);
    expect(isEngagementType("fractional")).toBe(true);
    expect(isEngagementType("Fractional")).toBe(false);
  });
});
