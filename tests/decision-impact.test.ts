/** Decision Impact: what the model proposes vs what founders are shown (lib/decision-impact). */
import { describe, expect, it } from "vitest";
import { impactFrom, repeats, shownLine, type ImpactProposal } from "@/lib/decision-impact";

const proposal = (over: Partial<ImpactProposal> = {}): ImpactProposal => ({
  decision: "Should you hire your first AE now or keep founder-led sales?",
  estimable: true,
  upside: "$250K–$500K incremental ARR in 12 months",
  downside: "$100K–$150K in wasted hiring cost",
  assumptions: ["$25K ACV, as you stated", "6-month ramp"],
  ...over,
});

describe("impactFrom", () => {
  it("shows a well-formed estimate", () => {
    expect(impactFrom(proposal())).toEqual({
      decision: "Should you hire your first AE now or keep founder-led sales?",
      stake: { upside: "$250K–$500K incremental ARR in 12 months", downside: "$100K–$150K in wasted hiring cost", assumptions: ["$25K ACV, as you stated", "6-month ramp"] },
    });
  });

  it("shows no card when there's no proposal, no decision, or the stakes can't be estimated", () => {
    expect(impactFrom(null)).toBeNull();
    expect(impactFrom(proposal({ decision: "  " }))).toBeNull();
    expect(impactFrom(proposal({ estimable: false }))).toBeNull();
    expect(impactFrom(proposal({ upside: "", downside: " " }))).toBeNull();
  });

  it("never shows an estimate without the assumptions behind it", () => {
    expect(impactFrom(proposal({ assumptions: [] }))).toBeNull();
    expect(impactFrom(proposal({ assumptions: [" "] }))).toBeNull();
  });

  it("shows one side when only one can be estimated", () => {
    expect(impactFrom(proposal({ upside: "" }))!.stake).toMatchObject({ upside: null, downside: "$100K–$150K in wasted hiring cost" });
  });

  it("doesn't repeat the same decision unless the stakes changed", () => {
    const first = impactFrom(proposal())!;
    expect(impactFrom(proposal(), [first])).toBeNull();
    expect(impactFrom(proposal({ decision: "should you hire your FIRST AE now, or keep founder-led sales" }), [first])).toBeNull();
    expect(impactFrom(proposal({ upside: "$400K–$700K incremental ARR" }), [first])?.stake.upside).toBe("$400K–$700K incremental ARR");
    expect(impactFrom(proposal({ decision: "Should you raise prices 20%?" }), [first])).not.toBeNull();
    expect(repeats(first, [])).toBe(false);
  });

  it("tells the model what's been shown", () => {
    expect(shownLine([])).toBe("");
    expect(shownLine([impactFrom(proposal())!])).toContain("hire your first AE");
  });
});
