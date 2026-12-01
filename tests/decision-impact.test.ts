/** Decision Impact: what the model proposes vs what founders are shown (lib/decision-impact). */
import { describe, expect, it } from "vitest";
import { impactFrom, repeats, shownLine, type ImpactProposal, type ImpactSources } from "@/lib/decision-impact";

const none: ImpactSources = { records: new Map(), compensation: [] };
const sources: ImpactSources = { records: new Map([["rec-1", "Hire after repeatable founder sales · Jane Doe"]]), compensation: ["Carta (2026)"] };

const proposal = (over: Partial<ImpactProposal> = {}): ImpactProposal => ({
  decision: "Should you hire your first AE now or keep founder-led sales?",
  value_at_stake: { estimable: true, upside: "$250K–$500K incremental ARR in 12 months", downside: "$100K–$150K in wasted hiring cost", assumptions: ["$25K ACV, as you stated", "6-month ramp"], missing: "" },
  comparables: { observation: "Most seed-stage SaaS teams prove a repeatable founder-led motion before hiring a sales leader.", basis: "directional", source_id: "" },
  rallys_take: "Hire one AE once you've closed 10 deals from a documented playbook.",
  confidence: { level: "medium", why: "ACV stated; ramp assumed." },
  ...over,
});

describe("impactFrom", () => {
  it("shows a well-formed proposal as given", () => {
    const i = impactFrom(proposal(), none)!;
    expect(i.stake).toEqual({ estimable: true, upside: "$250K–$500K incremental ARR in 12 months", downside: "$100K–$150K in wasted hiring cost", assumptions: ["$25K ACV, as you stated", "6-month ramp"], missing: null });
    expect(i.peers).toEqual({ observation: expect.stringContaining("founder-led"), basis: "directional", source: null });
    expect(i.confidence.level).toBe("medium");
  });

  it("returns nothing without a decision or a take", () => {
    expect(impactFrom(null, none)).toBeNull();
    expect(impactFrom(proposal({ decision: "  " }), none)).toBeNull();
    expect(impactFrom(proposal({ rallys_take: "" }), none)).toBeNull();
  });

  it("never shows an estimate without the assumptions behind it", () => {
    const i = impactFrom(proposal({ value_at_stake: { estimable: true, upside: "$1M ARR", downside: "$200K", assumptions: [], missing: "Win rate" } }), none)!;
    expect(i.stake).toEqual({ estimable: false, upside: null, downside: null, assumptions: [], missing: "Win rate" });
  });

  it("drops figures when the model says the impact can't be estimated", () => {
    const i = impactFrom(proposal({ value_at_stake: { estimable: false, upside: "$1M", downside: "$1M", assumptions: ["x"], missing: "ACV and current win rate" } }), none)!;
    expect(i.stake.upside).toBeNull();
    expect(i.stake.missing).toBe("ACV and current win rate");
  });

  it("labels a comparison sourced only when it cites something Rally was given", () => {
    const rec = impactFrom(proposal({ comparables: { observation: "CROs in the network wait for 10 founder-closed deals.", basis: "sourced", source_id: "rec-1" } }), sources)!;
    expect(rec.peers).toEqual({ observation: expect.any(String), basis: "sourced", source: "Hire after repeatable founder sales · Jane Doe" });
    const comp = impactFrom(proposal({ comparables: { observation: "Median first-AE base is $120K.", basis: "sourced", source_id: "Carta (2026)" } }), sources)!;
    expect(comp.peers?.source).toBe("Carta (2026)");
    const invented = impactFrom(proposal({ comparables: { observation: "Teams usually wait for a playbook.", basis: "sourced", source_id: "made-up" } }), sources)!;
    expect(invented.peers).toEqual({ observation: "Teams usually wait for a playbook.", basis: "directional", source: null });
  });

  it("drops a directional comparison that presents statistics as research", () => {
    for (const observation of ["62% of seed companies hire an AE first.", "7 out of 10 founders wait.", "About two-thirds of teams wait.", "3 in 10 hire a VP first."]) {
      const i = impactFrom(proposal({ comparables: { observation, basis: "directional", source_id: "" } }), none)!;
      expect(i.peers, observation).toBeNull();
    }
    const invented = impactFrom(proposal({ comparables: { observation: "62% of seed companies hire an AE first.", basis: "sourced", source_id: "nope" } }), sources)!;
    expect(invented.peers).toBeNull();
  });

  it("caps confidence at medium without sourced comparison data", () => {
    const i = impactFrom(proposal({ confidence: { level: "high", why: "Strong data." } }), none)!;
    expect(i.confidence.level).toBe("medium");
    expect(i.confidence.why).toMatch(/capped at Medium/);
    const sourced = impactFrom(proposal({ confidence: { level: "high", why: "Strong data." }, comparables: { observation: "Network CROs wait.", basis: "sourced", source_id: "rec-1" } }), sources)!;
    expect(sourced.confidence).toEqual({ level: "high", why: "Strong data." });
  });

  it("doesn't repeat the same decision unless the assessment changed", () => {
    const first = impactFrom(proposal(), none)!;
    expect(impactFrom(proposal(), none, [first])).toBeNull();
    expect(impactFrom(proposal({ decision: "should you hire your FIRST AE now, or keep founder-led sales" }), none, [first])).toBeNull();
    const changed = impactFrom(proposal({ value_at_stake: { ...proposal().value_at_stake, upside: "$400K–$700K incremental ARR" } }), none, [first]);
    expect(changed?.stake.upside).toBe("$400K–$700K incremental ARR");
    expect(impactFrom(proposal({ decision: "Should you raise prices 20%?" }), none, [first])).not.toBeNull();
    expect(repeats(first, [])).toBe(false);
  });

  it("tells the model what's been shown", () => {
    expect(shownLine([])).toBe("");
    expect(shownLine([impactFrom(proposal(), none)!])).toContain("hire your first AE");
  });
});
