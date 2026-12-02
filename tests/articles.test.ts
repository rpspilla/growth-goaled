/** Links to CROs' articles: which go under an answer, and which match a plan's milestones (lib/articles). */
import { describe, expect, it } from "vitest";
import { articleOf, articlesOf, matchScore, planReadings } from "@/lib/articles";
import { intelligenceBlock, type RecordForRetrieval } from "@/lib/cro";
import type { ActionPlanContent } from "@/lib/db/schema";

const rec = (id: string, over: Partial<RecordForRetrieval> = {}): RecordForRetrieval => ({
  id,
  type: "perspective",
  title: "Record",
  content: "Content.",
  tags: [],
  stages: [],
  industries: [],
  expertise: ["sales hiring"],
  primaryCroId: "ryan",
  primaryCroName: "Ryan Spillane",
  classification: "individual",
  evidence: "experience",
  modes: ["individual", "collective"],
  status: "validated",
  relatedIds: [],
  category: "Substack",
  stances: [],
  sourceUrl: `https://ryan.substack.com/p/${id}`,
  sourceTitle: `Article ${id}`,
  ...over,
});

const step = (action: string, measure = "") => ({ action, owner: "Founder", measure });
const plan = (over: Partial<ActionPlanContent> = {}): ActionPlanContent => ({
  goal: "Hire your first AE without losing win rate",
  summary: "Prove the founder-led motion, then hire one AE.",
  days30: [step("Pull your last 10 closed deals and win rate"), step("Write down your discovery questions")],
  days60: [step("Interview three AE candidates", "first ae hired")],
  days90: [step("Review pipeline coverage with the new AE")],
  risks: [],
  assumptions: [],
  ...over,
});

describe("articles behind records", () => {
  it("only links records with a title and a web address, once per article", () => {
    expect(articleOf(rec("a"))).toEqual({ title: "Article a", url: "https://ryan.substack.com/p/a", author: "Ryan Spillane" });
    expect(articleOf(rec("b", { sourceUrl: null }))).toBeNull();
    expect(articleOf(rec("c", { sourceTitle: null }))).toBeNull();
    expect(articleOf(rec("d", { sourceUrl: "javascript:alert(1)" }))).toBeNull();
    expect(articleOf(rec("e", { sourceUrl: 'https://x.com/"><script>' }))).toBeNull();
    const twoFromOnePost = [rec("a"), rec("a2", { sourceUrl: "https://ryan.substack.com/p/a", sourceTitle: "Article a" }), rec("b"), rec("c"), rec("d")];
    expect(articlesOf(twoFromOnePost).map((x) => x.url)).toEqual(["https://ryan.substack.com/p/a", "https://ryan.substack.com/p/b", "https://ryan.substack.com/p/c"]);
  });

  it("tells the model a record comes from an article, by title only (no address)", () => {
    const block = intelligenceBlock({ mode: "collective", croCount: 1, records: [rec("a", { title: "When to hire" })] });
    expect(block).toContain('"article":"Article a"');
    expect(block).not.toContain("substack.com");
    expect(block).toContain("never write a URL");
    expect(intelligenceBlock({ mode: "collective", croCount: 1, records: [rec("b", { sourceUrl: null })] })).not.toContain('"article":');
  });
});

describe("matching articles to a plan", () => {
  it("scores by the text only: tags it mentions and title words it shares", () => {
    const r = rec("a", { title: "Pipeline coverage before hiring", tags: ["pipeline coverage", "first ae", "substack"] });
    expect(matchScore(r, "Review pipeline coverage with the new AE")).toBe(3 + 2); // phrase tag + "pipeline" + "coverage" in the title
    expect(matchScore(rec("h", { title: "Other", tags: ["hiring"] }), "Plan the hiring")).toBe(2); // one broad word: below a milestone's bar
    expect(matchScore(r, "Interview three candidates")).toBe(0);
    // Topic expertise alone doesn't match a milestone.
    expect(matchScore(rec("b", { title: "Unrelated", tags: [] }), "Write down your discovery questions")).toBe(0);
  });

  it("links the best-matching article to each milestone it fits, and lists the plan's reading", () => {
    const coverage = rec("coverage", { title: "Pipeline coverage before you hire", tags: ["pipeline coverage"] });
    const firstAe = rec("first-ae", { title: "When to hire your first AE", tags: ["first ae", "win rate"] });
    const off = rec("pricing", { title: "Raising prices", tags: ["pricing"] });
    const r = planReadings(plan(), [coverage, firstAe, off]);
    expect(r.byStep["days90:0"]?.url).toBe("https://ryan.substack.com/p/coverage");
    expect(r.byStep["days60:0"]?.url).toBe("https://ryan.substack.com/p/first-ae");
    expect(r.byStep["days30:1"]).toBeUndefined(); // nothing matches "discovery questions"
    expect(r.further.map((a) => a.url)).toEqual(expect.arrayContaining(["https://ryan.substack.com/p/first-ae", "https://ryan.substack.com/p/coverage"]));
    expect(r.further.map((a) => a.url)).not.toContain("https://ryan.substack.com/p/pricing");
  });

  it("is empty when no record has an article", () => {
    expect(planReadings(plan(), [rec("a", { sourceUrl: null, tags: ["first ae"] })])).toEqual({ byStep: {}, further: [] });
  });

  it("keeps the reading list short", () => {
    const many = Array.from({ length: 10 }, (_, i) => rec(`a${i}`, { title: `Hire your first AE ${i}`, tags: ["first ae"] }));
    expect(planReadings(plan(), many).further.length).toBeLessThanOrEqual(4);
  });
});
