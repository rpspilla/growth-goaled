/**
 * Links to CROs' published articles (Dec 2, 2026), from intelligence records that carry one (today:
 * records imported from a CRO's Substack). Founders see them under Rally's answers (the records the
 * answer actually drew on) and on their action plan (matched to milestones). Links always come from
 * the record, never from the model: an article can't be invented or mistyped.
 */

import type { RecordForRetrieval } from "@/lib/cro";
import type { ActionPlanContent } from "@/lib/db/schema";

export type Article = { title: string; url: string; author: string | null };
type WithArticle = Pick<RecordForRetrieval, "sourceUrl" | "sourceTitle" | "primaryCroName">;

/** Articles shown under one answer at most. */
export const MAX_ANSWER_ARTICLES = 3;
/** Articles in a plan's reading list at most. */
export const MAX_PLAN_ARTICLES = 4;
/** How strongly a record must match a milestone's words for its article to be linked there. */
export const STEP_MIN_SCORE = 3;
/** …and the plan's words as a whole, for its reading list. */
export const PLAN_MIN_SCORE = 4;

const STOP = new Set(["about", "after", "before", "from", "have", "into", "more", "than", "that", "their", "them", "then", "they", "this", "what", "when", "where", "which", "while", "with", "without", "your", "yours", "should", "would", "could", "every", "each", "over", "under", "need", "make", "first", "last"]);
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9][a-z0-9+-]{3,}/g) ?? []).filter((w) => !STOP.has(w)));

/**
 * How well a record matches some text, by the text alone: each of its tags or expertise areas the text
 * mentions (3 for a phrase, 2 for a single word), each word its title shares with the text (1). The topic doesn't count, so every record
 * on the plan's topic doesn't match every milestone.
 */
export function matchScore(r: Pick<RecordForRetrieval, "title" | "tags" | "expertise">, text: string): number {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9+]+/g, " ")} `;
  let score = 0;
  for (const tag of new Set([...r.tags, ...r.expertise].map((x) => x.trim().toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim()))) {
    // A specific phrase ("first ae", "pipeline coverage") says more than a single broad word ("hiring").
    if (tag && tag !== "substack" && t.includes(` ${tag} `)) score += tag.includes(" ") ? 3 : 2;
  }
  const tw = words(text);
  for (const w of words(r.title)) if (tw.has(w)) score += 1;
  return score;
}

/** Public web links only (they open in a new tab). */
const safeUrl = (url: string | null | undefined) => (url && /^https?:\/\/[^\s"<>]+$/i.test(url) ? url : null);

export function articleOf(r: WithArticle): Article | null {
  const url = safeUrl(r.sourceUrl);
  return url && r.sourceTitle ? { title: r.sourceTitle, url, author: r.primaryCroName ?? null } : null;
}

/** The distinct articles behind some records, in the records' order. */
export function articlesOf(records: WithArticle[], max = MAX_ANSWER_ARTICLES): Article[] {
  const seen = new Set<string>();
  const out: Article[] = [];
  for (const r of records) {
    const a = articleOf(r);
    if (!a || seen.has(a.url)) continue;
    seen.add(a.url);
    out.push(a);
    if (out.length >= max) break;
  }
  return out;
}

export type PlanReadings = {
  /** The article for a milestone, by its key ("days30:0"). */
  byStep: Record<string, Article>;
  /** The plan's reading list: the articles most relevant to the plan as a whole, then the milestones' own. */
  further: Article[];
};

const stepText = (s: ActionPlanContent["days30"][number]) => `${s.action} ${s.measure ?? ""}`;

/**
 * Articles for a plan: each milestone gets the article whose record best matches it (when the match is
 * strong), and the plan a short reading list. `records` are the validated records this conversation's
 * CRO (or the Collective) may draw on; only those with an article are considered.
 */
export function planReadings(content: ActionPlanContent, records: RecordForRetrieval[]): PlanReadings {
  const candidates = records.filter((r) => articleOf(r));
  const byStep: Record<string, Article> = {};
  const further: Article[] = [];
  if (!candidates.length) return { byStep, further };
  const score = matchScore;
  for (const period of ["days30", "days60", "days90"] as const) {
    content[period].forEach((s, i) => {
      const best = candidates.map((r) => ({ r, s: score(r, stepText(s)) })).sort((a, b) => b.s - a.s)[0];
      if (best && best.s >= STEP_MIN_SCORE) byStep[`${period}:${i}`] = articleOf(best.r)!;
    });
  }
  const planText = [content.goal, content.summary, ...["days30", "days60", "days90"].flatMap((p) => content[p as "days30"].map(stepText))].join(" ");
  const ranked = candidates
    .map((r) => ({ r, s: score(r, planText) }))
    .filter((x) => x.s >= PLAN_MIN_SCORE)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.r);
  const seen = new Set<string>();
  for (const a of [...articlesOf(ranked, MAX_PLAN_ARTICLES), ...Object.values(byStep)]) {
    if (seen.has(a.url) || further.length >= MAX_PLAN_ARTICLES) continue;
    seen.add(a.url);
    further.push(a);
  }
  return { byStep, further };
}
