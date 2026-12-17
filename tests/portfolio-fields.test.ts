import { describe, expect, it } from "vitest";
import { STAGE_OPTIONS, foundingYearRank, formatEquity, isEngagementType, portfolioTotals, retainerAmount, stageLabel, isPortfolioField, parseAmount, parseEquity, parseGrowth, parseText } from "@/lib/portfolio-fields";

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
    expect(isEngagementType("active")).toBe(true);
    expect(isEngagementType("inactive")).toBe(true);
    expect(isEngagementType("Active")).toBe(false);
    expect(isEngagementType("fractional")).toBe(false);
  });

  it("lists stages in order and labels Pre-seed as Pre-Seed", () => {
    expect(STAGE_OPTIONS.map((o) => o.label)).toEqual(["Bootstrapped", "Angel", "Pre-Seed", "Seed", "Series A", "Series B+"]);
    expect(stageLabel("Pre-seed")).toBe("Pre-Seed");
    expect(stageLabel("Series B")).toBe("Series B");
    expect(stageLabel(null)).toBeNull();
  });

  it("reads a monthly retainer as dollars for sorting, when it is one", () => {
    expect(retainerAmount("$5,000")).toBe(5000);
    expect(retainerAmount("$3k/mo")).toBe(3000);
    expect(retainerAmount("7.5K per month")).toBe(7500);
    expect(retainerAmount("$3k + equity")).toBeNull();
    expect(retainerAmount(null)).toBeNull();
  });

  it("totals active companies, revenue, capital and equity", () => {
    const row = (o: Partial<Parameters<typeof portfolioTotals>[0][number]>) => ({ isSample: false, engagementType: null, arr: null, funding: null, equity: { value: null, unit: null }, ...o });
    const t = portfolioTotals([
      row({ engagementType: "active", arr: 2_000_000, funding: 5_000_000, equity: { value: 100_000, unit: "shares" } }),
      row({ arr: 1_500_000, equity: { value: 50_000, unit: "shares" } }),
      row({ engagementType: "active", funding: 1_000_000, equity: { value: 2.5, unit: "percent" } }),
      row({ engagementType: "inactive", arr: 9_000_000, funding: 9_000_000, equity: { value: 1_000_000, unit: "shares" } }),
      row({ isSample: true, arr: 4_200_000 }),
    ]);
    expect(t).toEqual({
      active: 3,
      revenue: { total: 3_500_000, counted: 2 },
      capital: { total: 6_000_000, counted: 2 },
      equity: { shares: 150_000, shareHoldings: 2, percentHoldings: 1 },
    });
  });

  it("sorts founding years by year, with Before 1990 first", () => {
    expect(foundingYearRank("2019")).toBe(2019);
    expect(foundingYearRank("Before 1990")).toBe(1989);
    expect(foundingYearRank(null)).toBeNull();
  });
});
