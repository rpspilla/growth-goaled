/** Advisor workspace (Dec 3, 2026): primary metrics, Advisor Brief checks, transcripts and the next action (pure). */
import { describe, expect, it } from "vitest";
import { implausible, openCount, quoteFound, toContent, type BriefOutput } from "@/lib/briefs";
import { transcriptFromFile } from "@/lib/calls";
import { summarizeSlot, type MetricValue } from "@/lib/primary-metrics";

const at = (d: string) => new Date(`${d}T12:00:00Z`);
const v = (p: Partial<MetricValue> & Pick<MetricValue, "id" | "metric" | "value" | "status">): MetricValue => ({
  period: null,
  origin: "extracted",
  confidence: "high",
  source: "board.pdf",
  rawText: null,
  method: null,
  createdAt: at("2026-10-01"),
  updatedAt: at("2026-10-01"),
  ...p,
});

describe("primary metrics", () => {
  it("shows the most recently confirmed value, keeps earlier ones as history, and never treats an unconfirmed value as current", () => {
    const s = summarizeSlot("revenue", [
      v({ id: "a", metric: "arr", value: 1_000_000, status: "accepted", period: "Q2 2026", updatedAt: at("2026-07-01") }),
      v({ id: "b", metric: "arr", value: 1_200_000, status: "accepted", period: "Q3 2026", updatedAt: at("2026-10-02") }),
      v({ id: "c", metric: "arr", value: 1_500_000, status: "proposed", period: "Q3 2026", createdAt: at("2026-11-01") }),
      v({ id: "d", metric: "arr", value: 900_000, status: "rejected" }),
      v({ id: "e", metric: "nrr", value: 104, status: "accepted" }),
    ]);
    expect(s.current?.id).toBe("b");
    expect(s.current?.measuredAs).toBe("ARR");
    expect(s.history.map((h) => h.id)).toEqual(["a"]);
    expect(s.toReview.map((r) => [r.id, r.relation])).toEqual([["c", "conflicts"]]);
    expect(s.dismissed.map((d) => d.id)).toEqual(["d"]);
  });

  it("keeps ARR and period revenue apart: a revenue figure is a different measure, not a conflict", () => {
    const s = summarizeSlot("revenue", [v({ id: "a", metric: "arr", value: 1_200_000, status: "accepted" }), v({ id: "r", metric: "revenue", value: 95_000, status: "proposed", period: "Oct 2026" })]);
    expect(s.toReview[0]?.relation).toBe("different_measure");
  });

  it("marks values for another period, and agreeing values", () => {
    const s = summarizeSlot("retention", [
      v({ id: "a", metric: "nrr", value: 104, status: "accepted", period: "Q3 2026" }),
      v({ id: "b", metric: "nrr", value: 110, status: "proposed", period: "Q4 2026" }),
      v({ id: "c", metric: "nrr", value: 104.2, status: "proposed", period: "Q3 2026" }),
    ]);
    expect(Object.fromEntries(s.toReview.map((r) => [r.id, r.relation]))).toEqual({ b: "other_period", c: "matches" });
  });

  it("with nothing confirmed, every value waits for review", () => {
    const s = summarizeSlot("revenue_growth", [v({ id: "g", metric: "mom_growth", value: 8, status: "proposed" })]);
    expect(s.current).toBeNull();
    expect(s.toReview[0]?.relation).toBe("first_value");
  });
});

const output = (over: Partial<BriefOutput> = {}): BriefOutput => ({
  summary: "Quarter review.",
  learned: [{ kind: "goal", text: "Raise in Q2.", quote: "we want to raise in Q2", at: "1:02" }],
  clarify: [],
  opportunities: [{ title: "Intro to a VP Sales", detail: "They need a first sales leader.", help: "introduction" }],
  nextSteps: [{ text: "Send two candidates", owner: "advisor", dueInDays: 7 }],
  metricUpdates: [],
  ...over,
});

describe("Advisor Brief checks", () => {
  const source = "[0:10] Speaker 1: We closed Q3 at $2.4 million ARR. Net retention is about 104%.\n[1:02] Speaker 1: We want to raise in Q2.";

  it("finds quotes despite case, punctuation and spacing", () => {
    expect(quoteFound(source, "we closed Q3 at $2.4 million  ARR")).toBe(true);
    expect(quoteFound(source, "we closed Q3 at $3 million ARR")).toBe(false);
    expect(quoteFound(source, "ARR")).toBe(false); // too short to prove anything
  });

  it("keeps figures whose words are in the source and sets aside the rest, with the reason", () => {
    const c = toContent(
      output({
        metricUpdates: [
          { metric: "arr", value: 2_400_000, period: "Q3 2026", definition: null, quote: "We closed Q3 at $2.4 million ARR", at: "0:10", basis: "stated" },
          { metric: "grr", value: 104, period: null, definition: null, quote: "Net retention is about 104%", at: "0:10", basis: "inferred" },
          { metric: "revenue", value: 500_000, period: "Q3 2026", definition: null, quote: "revenue was half a million", at: null, basis: "stated" },
        ],
      }),
      source,
      (() => {
        let n = 0;
        return () => `id-${++n}`;
      })(),
    );
    expect(c.metricUpdates.map((m) => [m.metric, m.slot, m.state])).toEqual([["arr", "revenue", "open"]]);
    expect(c.setAside.map((s) => s.metric)).toEqual(["grr", "revenue"]);
    expect(c.setAside[0]!.reason).toMatch(/gross retention/i);
    expect(c.setAside[1]!.reason).toMatch(/aren't in the transcript/);
    expect(openCount(c)).toBe(2); // the figure and the opportunity
  });

  it("drops a learned item's quote that isn't in the source, but keeps the item", () => {
    const c = toContent(output({ learned: [{ kind: "risk", text: "Churn risk at Acme.", quote: "Acme is leaving", at: null }] }), source, () => "x");
    expect(c.learned[0]).toMatchObject({ text: "Churn risk at Acme.", quote: null });
  });

  it("rejects impossible values", () => {
    expect(implausible("grr", 101)).toBeTruthy();
    expect(implausible("nrr", 104)).toBeNull();
    expect(implausible("arr", -5)).toBeTruthy();
    expect(implausible("mom_growth", 12)).toBeNull();
  });
});

describe("transcript files", () => {
  it("turns WebVTT cues into timed lines with speakers", () => {
    const vtt = "WEBVTT\n\n1\n00:00:05.000 --> 00:00:09.000\n<v Dana>We hit $2M ARR.</v>\n\n2\n01:02:03.500 --> 01:02:06.000\nThanks.";
    expect(transcriptFromFile("call.vtt", vtt)).toBe("[0:05] Dana: We hit $2M ARR.\n[1:02:03] Thanks.");
  });
  it("leaves plain text alone", () => {
    expect(transcriptFromFile("notes.txt", "  hello \n")).toBe("hello");
  });
});
