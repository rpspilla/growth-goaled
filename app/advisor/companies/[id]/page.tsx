import Link from "next/link";
import { after } from "next/server";
import { SummaryEditor } from "@/components/advisor/CompanyControls";
import { PrimaryMetrics } from "@/components/workspace/PrimaryMetrics";
import { AddToPlan, AutoRefresh } from "@/components/workspace/Controls";
import { HELP_LABEL, KIND_LABEL, openCount } from "@/lib/briefs";
import { isOverdue } from "@/lib/commitments";
import { claimRecentBriefs, writeBrief } from "@/lib/data/briefs";
import { userName } from "@/lib/data/portfolio";
import { companyContacts } from "@/lib/data/contacts";
import { CompanyContacts } from "@/components/advisor/CompanyContacts";
import { primarySlots } from "@/lib/data/primary-metrics";
import { today } from "@/lib/data/projects";
import { nextAction, planChoices, workspace } from "@/lib/data/workspace";
import { companyContext } from "./context";
import { updateSummary } from "./actions";
import { createPlanItemAction } from "./workspace-actions";

export const metadata = { title: "Overview" };
// Briefs for recent conversations are written after the page responds, within this budget.
export const maxDuration = 300;

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const HEALTH = { good: ["On track", "var(--green)", "var(--green-muted)"], watch: ["Watch", "#92400E", "var(--amber-muted)"], critical: ["At risk", "var(--red)", "var(--red-muted)"] } as const;
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function H2({ children, href, more }: { children: React.ReactNode; href?: string; more?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 mb-2">
      <h2 className="text-lg font-semibold" style={fg}>{children}</h2>
      {href && (
        <Link href={href} className="text-sm link">
          {more ?? "See all"} →
        </Link>
      )}
    </div>
  );
}

/**
 * The advisor's Overview of a portfolio company (advisor workspace, Dec 3, 2026). Answers, in
 * order: where is this company today, what changed since the last interaction, what does the
 * founder need help with, what opportunities have we found, and what should I do next.
 */
export default async function CompanyOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, company } = await companyContext((await params).id);
  const claimed = await claimRecentBriefs(company);
  if (claimed.length) after(() => Promise.all(claimed.map((id) => writeBrief(id))));
  const [slots, w, choices, summaryBy, contacts] = await Promise.all([primarySlots(company), workspace(company, user), planChoices(company, user), userName(company.advisorSummaryBy), companyContacts(company.id)]);
  const base = `/advisor/companies/${company.id}`;
  const now = today();
  const toReview = slots.reduce((n, s) => n + s.toReview.length, 0);
  const next = nextAction(w, toReview, base, now);
  const health = company.health ? HEALTH[company.health] : null;

  // What changed since the interaction before the latest one.
  const since = w.briefs[1]?.at ?? null;
  const newValues = since ? slots.reduce((n, s) => n + [...s.toReview, ...s.history, ...(s.current ? [s.current] : [])].filter((v) => v.createdAt > since).length, 0) : 0;
  const closed = since ? w.commitments.filter((c) => c.status === "done" && c.closedAt && c.closedAt > since).length : 0;

  const mine = new Set([choices.advisorName.toLowerCase(), "growth goaled", "advisor"]);
  const myActions = w.open.filter((c) => mine.has(c.owner.trim().toLowerCase()) || isOverdue(c, now)).slice(0, 5);
  const review = [
    toReview ? { text: `${toReview} metric value${toReview === 1 ? "" : "s"} from files to confirm or dismiss`, href: `${base}/info#metrics` } : null,
    w.metricUpdates ? { text: `${w.metricUpdates} metric update${w.metricUpdates === 1 ? "" : "s"} heard in conversations`, href: `${base}/rally` } : null,
    ...w.briefs.filter((b) => openCount(b.content) > 0).slice(0, 3).map((b) => ({ text: `Brief: ${b.title} · ${openCount(b.content)} to review`, href: b.href })),
    ...w.plans.map((p) => ({ text: `Action plan awaiting approval: ${p.title}`, href: `/advisor/plans/${p.plan.id}` })),
    w.advisory.length ? { text: `${w.advisory.length} new advisory request${w.advisory.length === 1 ? "" : "s"}`, href: `${base}/info#requests` } : null,
  ].filter((x): x is { text: string; href: string } => Boolean(x));

  return (
    <div className="page space-y-8">
      <AutoRefresh active={w.briefs.some((b) => b.status === "generating")} ms={6000} />
      <header className="space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="font-display text-3xl font-normal" style={fg}>{company.name}</h1>
          {company.stage && <span className="text-xs px-2.5 py-1 rounded-full font-medium" style={{ background: "var(--blue-muted)", color: "var(--blue)" }}>{company.stage}</span>}
          {health && <span className="text-xs px-2.5 py-1 rounded-full font-medium" style={{ background: health[2], color: health[1] }}>{health[0]}</span>}
          {company.isSample && <span className="text-xs" style={muted}>(sample)</span>}
        </div>
        <p className="text-sm" style={muted}>
          {w.lastInteraction ? `Last interaction ${day(w.lastInteraction)}` : "No interactions yet"}
          {company.industry ? ` · ${company.industry}` : ""}
        </p>
        <CompanyContacts contacts={contacts} teamHref={`${base}/info`} />
        <div className="rounded-xl px-5 py-4 flex items-center gap-4 flex-wrap" style={{ background: "var(--navy)", color: "#fff" }} role="note" aria-label="Next action">
          <div className="flex-1 min-w-[14rem]">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "#8FA3B8" }}>Next</div>
            <div className="text-base">{next.text}</div>
          </div>
          <Link href={next.href} className="btn btn-primary btn-sm">
            {next.cta}
          </Link>
        </div>
      </header>

      <section id="metrics" aria-label="Where the company is today" className="scroll-mt-6">
        <H2 href={`${base}/info#metrics`} more="History and sources">Where they are today</H2>
        <PrimaryMetrics companyId={company.id} slots={slots} />
      </section>

      <div className="grid lg:grid-cols-2 gap-8">
        <section aria-label="Current situation" className="space-y-4">
          <SummaryEditor
            companyId={company.id}
            summary={company.advisorSummary}
            meta={company.advisorSummaryAt ? `${summaryBy ?? "Advisor"} · ${company.advisorSummaryAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : null}
            save={updateSummary}
          />
          <div>
            <H2>What the founder needs help with</H2>
            {w.founderFocus.length ? (
              <ul className="space-y-2">
                {w.founderFocus.slice(0, 4).map(({ item: l, source }) => (
                  <li key={l.id} className="flex gap-3 items-baseline text-sm">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0" style={{ background: l.kind === "challenge" || l.kind === "risk" ? "var(--amber-muted)" : "var(--green-muted)", color: l.kind === "challenge" || l.kind === "risk" ? "#92400E" : "var(--green)" }}>
                      {KIND_LABEL[l.kind]}
                    </span>
                    <span className="flex-1" style={fg}>
                      {l.text}{" "}
                      <Link href={source.href} className="text-xs" style={muted}>
                        · {source.title}
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm" style={muted}>Goals, priorities and challenges appear here from each conversation&apos;s brief.</p>
            )}
          </div>
        </section>

        <section aria-label="Recent intelligence">
          <H2 href={`${base}/rally`} more="Rally">Recent intelligence</H2>
          {since && (newValues > 0 || closed > 0) && (
            <p className="text-sm mb-3" style={muted}>
              Since {day(since)}: {[newValues ? `${newValues} new figure${newValues === 1 ? "" : "s"} on file` : null, closed ? `${closed} action${closed === 1 ? "" : "s"} completed` : null].filter(Boolean).join(", ")}.
            </p>
          )}
          {w.briefs.length ? (
            <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
              {w.briefs.slice(0, 3).map((b) => (
                <li key={b.id} className="py-3 space-y-1" style={{ borderColor: "var(--border)" }}>
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <Link href={b.href} className="font-semibold link text-sm">{b.title}</Link>
                    <span className="text-xs" style={muted}>{b.kind === "call" ? "Call" : "Rally"} · {day(b.at)}</span>
                    {openCount(b.content) > 0 && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: "var(--amber-muted)", color: "#92400E" }}>{openCount(b.content)} to review</span>}
                  </div>
                  <p className="text-sm" style={b.content ? fg : muted}>{b.content?.summary ?? (b.status === "generating" ? "Writing the brief…" : b.error ?? "No brief yet.")}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm" style={muted}>
              Nothing yet. <Link href={`${base}/rally`} className="link">Start a conversation or upload a call</Link>.
            </p>
          )}
        </section>
      </div>

      <section aria-label="Opportunities">
        <H2 href={`${base}/plan`} more="Growth Plan">Opportunities</H2>
        {w.opportunities.length ? (
          <ul className="grid md:grid-cols-3 gap-4">
            {w.opportunities.slice(0, 3).map(({ item: o, briefId, source }) => (
              <li key={o.id} className="rounded-xl border p-4 space-y-2" style={{ background: "var(--card)", borderColor: "var(--border)" }}>
                <div className="text-[11px] font-semibold" style={{ color: "var(--blue)" }}>{HELP_LABEL[o.help]}</div>
                <div className="font-semibold text-sm" style={fg}>{o.title}</div>
                <p className="text-sm" style={muted}>{o.detail}</p>
                <p className="text-xs" style={muted}>
                  From <Link href={source.href} className="link">{source.title}</Link>
                </p>
                <AddToPlan action={createPlanItemAction.bind(null, company.id, { briefId, section: "opportunities", itemId: o.id })} title={o.title} owner={choices.advisorName} dueOn={addDays(now, 14)} projects={choices.projects} newProjectName={o.title.slice(0, 120)} owners={choices.owners} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm" style={muted}>No open opportunities.</p>
        )}
      </section>

      <section aria-label="Next actions" className="grid lg:grid-cols-2 gap-8">
        <div>
          <H2>Needs your review</H2>
          {review.length ? (
            <ul className="space-y-2 text-sm">
              {review.map((r) => (
                <li key={r.text}>
                  <Link href={r.href} className="link">{r.text}</Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm" style={muted}>Nothing waiting.</p>
          )}
        </div>
        <div>
          <H2 href={`${base}/plan`} more="Growth Plan">Your next actions</H2>
          {myActions.length || w.nextSteps.length ? (
            <ul className="space-y-2 text-sm">
              {myActions.map((c) => {
                const late = isOverdue(c, now);
                return (
                  <li key={c.id} className="flex gap-3 items-baseline">
                    <span className="w-16 shrink-0" style={{ color: late ? "var(--red)" : "var(--muted-foreground)", fontWeight: late ? 600 : 400 }}>{c.dueOn ? dayLabel(c.dueOn) : "—"}</span>
                    <span className="flex-1" style={fg}>{c.title}</span>
                    <span style={muted}>{c.owner}</span>
                  </li>
                );
              })}
              {w.nextSteps
                .filter((s) => s.item.owner === "advisor")
                .slice(0, Math.max(0, 5 - myActions.length))
                .map(({ item: s, source }) => (
                  <li key={s.id} className="flex gap-3 items-baseline">
                    <span className="w-16 shrink-0 text-xs" style={muted}>Suggested</span>
                    <span className="flex-1" style={fg}>{s.text}</span>
                    <Link href={source.href} className="text-xs link">Brief</Link>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="text-sm" style={muted}>No open actions. Add one from a brief or the Growth Plan.</p>
          )}
        </div>
      </section>
    </div>
  );
}
