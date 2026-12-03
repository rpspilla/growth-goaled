import "server-only";
import { db, schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { companyPeople } from "./team";
import { and, desc, eq, gte } from "drizzle-orm";
import { openCount, type BriefContent, type LearnedItem, type NextStepItem, type OpportunityItem, type ClarifyItem } from "@/lib/briefs";
import { isOverdue } from "@/lib/commitments";
import { listBriefs, type BriefListItem } from "./briefs";
import { companyCommitments } from "./commitments";
import { companyProjects, currentPriorities, today } from "./projects";
import { plansForReview } from "./action-plans";
import { listAdvisoryRequests } from "./advisory";

/** What the brief and Growth Plan forms need: the company's open projects and the people who can own an action. */
export async function planChoices(company: Pick<Company, "id" | "name">, advisor: Pick<User, "name" | "email">) {
  const [projects, people] = await Promise.all([
    db.select({ id: schema.growthProjects.id, name: schema.growthProjects.name }).from(schema.growthProjects).where(and(eq(schema.growthProjects.companyId, company.id), eq(schema.growthProjects.status, "open"))).orderBy(schema.growthProjects.startedOn),
    companyPeople(company.id),
  ]);
  const me = advisor.name?.trim() || advisor.email.split("@")[0]!;
  const founders = people.members.map((m) => m.name?.trim() || m.email.split("@")[0]!);
  const founder = founders[0] ?? "Founder";
  return { projects, advisorName: me, founderName: founder, owners: [...new Set([me, ...founders, "Founder", "Growth Goaled"])] };
}
export type PlanChoices = Awaited<ReturnType<typeof planChoices>>;

// ---------------------------------------------------------------------------
// The advisor workspace in one read (Overview and Growth Plan)
// ---------------------------------------------------------------------------


export type FromBrief<T> = { item: T; briefId: string; source: { title: string; kind: "conversation" | "call"; href: string; at: Date } };

/** Items from every brief, newest first; the same words heard in several interactions are listed once (the newest). */
const fromBriefs = <T extends { state: string }>(briefs: BriefListItem[], pick: (c: BriefContent) => T[], keep: (x: T) => boolean): FromBrief<T>[] => {
  const seen = new Set<string>();
  return briefs.flatMap((b) =>
    b.content
      ? pick(b.content)
          .filter(keep)
          .filter((item) => {
            const key = String((item as { text?: string; title?: string }).text ?? (item as { title?: string }).title ?? "").trim().toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .map((item) => ({ item, briefId: b.id, source: { title: b.title, kind: b.kind, href: b.href, at: b.at } }))
      : [],
  );
};

/**
 * Everything the Overview and the Growth Plan show, from existing records: briefs (opportunities,
 * founder priorities, next steps, open questions), commitments and projects, decision cards the
 * founder hasn't acted on, plans awaiting approval, this week's priorities and advisory requests.
 */
export async function workspace(company: Pick<Company, "id" | "name">, advisor: Pick<User, "id" | "role">) {
  const since = new Date(Date.now() - 60 * 86_400_000);
  const [briefs, commitments, projects, decisions, plans, priorities, advisory] = await Promise.all([
    listBriefs(company, 40),
    companyCommitments(company),
    companyProjects(company, { allResults: true }),
    db
      .select({ id: schema.recommendations.id, takeaway: schema.recommendations.card, conversationId: schema.recommendations.conversationId, createdAt: schema.recommendations.createdAt, question: schema.recommendations.question })
      .from(schema.recommendations)
      .where(and(eq(schema.recommendations.companyId, company.id), eq(schema.recommendations.status, "proposed"), gte(schema.recommendations.createdAt, since)))
      .orderBy(desc(schema.recommendations.createdAt))
      .limit(10),
    plansForReview(advisor).then((all) => all.filter((p) => p.plan.companyId === company.id)),
    currentPriorities(company),
    listAdvisoryRequests([company.id]).then((rows) => rows.filter((r) => r.status === "new")),
  ]);
  const now = today();
  const ready = briefs.filter((b) => b.content);
  return {
    briefs,
    opportunities: fromBriefs<OpportunityItem>(ready, (c) => c.opportunities, (o) => o.state === "open"),
    nextSteps: fromBriefs<NextStepItem>(ready, (c) => c.nextSteps, (s) => s.state === "open"),
    questions: fromBriefs<ClarifyItem>(ready, (c) => c.clarify, (q) => q.state === "open"),
    /** What the founder is focused on and struggling with: goals, priorities and challenges not dismissed, newest first. */
    founderFocus: fromBriefs<LearnedItem>(ready, (c) => c.learned, (l) => l.state !== "dismissed" && ["goal", "priority", "challenge", "risk"].includes(l.kind)),
    metricUpdates: ready.reduce((n, b) => n + (b.content?.metricUpdates.filter((m) => m.state === "open").length ?? 0), 0),
    commitments,
    open: commitments.filter((c) => c.status === "open"),
    overdue: commitments.filter((c) => isOverdue(c, now)),
    projects,
    decisions: decisions.map((d) => ({ id: d.id, takeaway: d.takeaway.takeaway, question: d.question, conversationId: d.conversationId, createdAt: d.createdAt })),
    plans,
    priorities,
    advisory,
    lastInteraction: briefs[0]?.at ?? null,
  };
}
export type Workspace = Awaited<ReturnType<typeof workspace>>;

/** Pure: the single most important thing to do next, in priority order. */
export function nextAction(w: Pick<Workspace, "metricUpdates" | "plans" | "overdue" | "advisory" | "opportunities" | "questions" | "lastInteraction" | "briefs">, metricsToReview: number, base: string, todayIso: string): { text: string; href: string; cta: string } {
  const conflicts = metricsToReview + w.metricUpdates;
  if (w.plans.length) return { text: `An action plan is waiting for your approval${w.plans.some((p) => p.overdue) ? " (past its review time)" : ""}.`, href: `/advisor/plans/${w.plans[0]!.plan.id}`, cta: "Review the plan" };
  if (conflicts) return { text: `${conflicts} metric update${conflicts === 1 ? "" : "s"} waiting for you to confirm or dismiss.`, href: w.metricUpdates && !metricsToReview ? `${base}/rally` : `${base}#metrics`, cta: "Review metrics" };
  const unreviewed = w.briefs.find((b) => b.content && !b.reviewedAt && b.status === "ready" && openCount(b.content) > 0);
  if (unreviewed) return { text: `New brief from “${unreviewed.title}”: review what Rally gathered.`, href: unreviewed.href, cta: "Open the brief" };
  if (w.overdue.length) return { text: `${w.overdue.length} Growth Plan action${w.overdue.length === 1 ? " is" : "s are"} overdue: “${w.overdue[0]!.title}”.`, href: `${base}/plan`, cta: "Follow up" };
  if (w.advisory.length) return { text: `${w.advisory.length} new advisory request${w.advisory.length === 1 ? "" : "s"} from the founder.`, href: `${base}/info#requests`, cta: "Read it" };
  const quiet = !w.lastInteraction || Date.parse(`${todayIso}T12:00:00Z`) - w.lastInteraction.getTime() > 14 * 86_400_000;
  if (quiet) return { text: w.lastInteraction ? "No conversation with the founder in over two weeks." : "No conversations with the founder yet.", href: `${base}/rally`, cta: "Start a conversation" };
  if (w.opportunities.length) return { text: `Turn “${w.opportunities[0]!.item.title}” into a plan with the founder.`, href: `${base}/plan`, cta: "Open the Growth Plan" };
  if (w.questions.length) return { text: `Clarify with the founder: ${w.questions[0]!.item.text}`, href: w.questions[0]!.source.href, cta: "Open the brief" };
  return { text: "You're up to date. Prepare for the next conversation.", href: `${base}/rally`, cta: "Open Rally" };
}
