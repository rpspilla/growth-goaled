import Link from "next/link";
import { ActionButtons, AddToPlan } from "@/components/workspace/Controls";
import { HELP_LABEL } from "@/lib/briefs";
import { isOverdue } from "@/lib/commitments";
import { today } from "@/lib/data/projects";
import { planChoices, workspace } from "@/lib/data/workspace";
import { weekLabel } from "@/lib/weeks";
import { companyContext } from "../context";
import { briefItemStateAction, commitmentStatusAction, createPlanItemAction } from "../workspace-actions";

export const metadata = { title: "Growth Plan" };

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function H2({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div className="mb-2">
      <h2 className="text-lg font-semibold" style={fg}>{children}</h2>
      {note && <p className="text-sm" style={muted}>{note}</p>}
    </div>
  );
}

/**
 * The Growth Plan (advisor workspace, Dec 3, 2026): opportunities found in conversations, decisions
 * waiting on someone, the agreed actions by project with owners and progress, and what's coming up.
 * The projects page stays the place to edit projects, weekly priorities, documents and results.
 */
export default async function GrowthPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, company } = await companyContext((await params).id);
  const [w, choices] = await Promise.all([workspace(company, user), planChoices(company, user)]);
  const base = `/advisor/companies/${company.id}`;
  const now = today();
  const soon = addDays(now, 14);
  const upcoming = w.open.filter((c) => c.dueOn && c.dueOn <= soon).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!));
  const openProjects = w.projects.filter((p) => p.status === "open");
  const doneProjects = w.projects.filter((p) => p.status !== "open");

  return (
    <div className="page space-y-8 max-w-5xl">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl" style={fg}>Growth Plan</h1>
          <p className="text-sm mt-1" style={muted}>What you and {company.name} have agreed to do, who owns it, and what&apos;s next. {company.name} sees the projects and actions here.</p>
        </div>
        <Link href={`${base}/projects`} className="btn btn-secondary btn-sm">
          Projects, priorities &amp; results
        </Link>
      </header>

      <section aria-label="Opportunities">
        <H2 note="Where you could help, found in Rally conversations and calls. Add one to the plan, or dismiss it.">Opportunities</H2>
        {w.opportunities.length ? (
          <ul className="surface divide-y" style={{ borderColor: "var(--border)" }}>
            {w.opportunities.map(({ item: o, briefId, source }) => (
              <li key={o.id} className="p-4 space-y-1" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-semibold" style={fg}>{o.title}</span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: "var(--blue-muted)", color: "var(--blue)" }}>{HELP_LABEL[o.help]}</span>
                </div>
                <p className="text-sm" style={muted}>{o.detail}</p>
                <p className="text-xs" style={muted}>
                  From <Link href={source.href} className="link">{source.title}</Link>
                </p>
                <div className="flex items-start gap-4 flex-wrap pt-1">
                  <AddToPlan action={createPlanItemAction.bind(null, company.id, { briefId, section: "opportunities", itemId: o.id })} title={o.title} owner={choices.advisorName} dueOn={addDays(now, 14)} projects={choices.projects} newProjectName={o.title.slice(0, 120)} owners={choices.owners} />
                  <ActionButtons label="Opportunity" buttons={[{ text: "Dismiss", run: briefItemStateAction.bind(null, company.id, briefId, "opportunities", o.id, "dismissed") }]} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm" style={muted}>No open opportunities. They appear here from each conversation&apos;s Advisor Brief.</p>
        )}
      </section>

      {(w.plans.length > 0 || w.decisions.length > 0) && (
        <section aria-label="Decisions requiring attention">
          <H2 note="Plans waiting for your approval, and recommendations the founder hasn't committed to yet.">Decisions requiring attention</H2>
          <ul className="surface divide-y" style={{ borderColor: "var(--border)" }}>
            {w.plans.map((p) => (
              <li key={p.plan.id} className="p-4 flex gap-3 items-baseline flex-wrap" style={{ borderColor: "var(--border)" }}>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: "var(--amber-muted)", color: "#92400E" }}>{p.overdue ? "Approval overdue" : "Needs your approval"}</span>
                <span className="flex-1 min-w-[12rem]" style={fg}>Action plan: {p.title}</span>
                <Link href={`/advisor/plans/${p.plan.id}`} className="link text-sm">Review →</Link>
              </li>
            ))}
            {w.decisions.map((d) => (
              <li key={d.id} className="p-4 flex gap-3 items-baseline flex-wrap" style={{ borderColor: "var(--border)" }}>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: "var(--muted)", color: "var(--muted-foreground)" }}>Founder to decide</span>
                <span className="flex-1 min-w-[12rem]" style={fg}>{d.takeaway}</span>
                {d.conversationId && <Link href={`${base}/conversations/${d.conversationId}`} className="link text-sm">Open →</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Agreed actions">
        <div className="flex items-end justify-between gap-3 flex-wrap mb-2">
          <H2 note="By project. Owners and due dates show to the founder; they tick off their own.">Agreed actions</H2>
          <AddToPlan action={createPlanItemAction.bind(null, company.id, null)} title="" owner={choices.advisorName} dueOn={addDays(now, 7)} projects={choices.projects} newProjectName="" owners={choices.owners} trigger="+ Add an action" />
        </div>
        {openProjects.length === 0 && <p className="text-sm" style={muted}>No open projects yet. Add an action above, or turn an opportunity into one.</p>}
        <div className="space-y-4">
          {openProjects.map((p) => {
            const items = w.commitments.filter((c) => c.projectId === p.id);
            const done = items.filter((c) => c.status === "done").length;
            const live = items.filter((c) => c.status !== "dropped");
            const approved = p.results.filter((r) => r.approvedAt);
            return (
              <section key={p.id} aria-label={p.name} className="surface p-5 space-y-3">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <h3 className="font-semibold" style={fg}>{p.name}</h3>
                  <span className="text-sm" style={muted}>
                    {live.length ? `${done} of ${live.length} done` : "No actions yet"} · since {dayLabel(p.startedOn)}
                  </span>
                </div>
                {live.length > 0 && (
                  <div className="h-1.5 rounded-full" style={{ background: "var(--muted)" }} aria-hidden>
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.round((done / live.length) * 100)}%`, background: "var(--green)" }} />
                  </div>
                )}
                <ul className="divide-y text-sm" style={{ borderColor: "var(--border)" }}>
                  {items
                    .filter((c) => c.status !== "dropped")
                    .map((c) => {
                      const late = isOverdue(c, now);
                      return (
                        <li key={c.id} className="py-2 flex gap-3 items-baseline flex-wrap" style={{ borderColor: "var(--border)" }}>
                          <span aria-hidden style={{ color: c.status === "done" ? "var(--green)" : "var(--muted-foreground)" }}>{c.status === "done" ? "✓" : "○"}</span>
                          <span className="flex-1 min-w-[12rem]" style={{ color: c.status === "done" ? "var(--muted-foreground)" : "var(--foreground)", textDecoration: c.status === "done" ? "line-through" : undefined }}>
                            {c.title}
                            {c.measure && <span className="block text-xs" style={muted}>Measure: {c.measure}</span>}
                          </span>
                          <span style={muted}>{c.owner}</span>
                          <span style={{ color: late ? "var(--red)" : "var(--muted-foreground)", fontWeight: late ? 600 : 400 }}>{c.dueOn ? `${late ? "Overdue · " : ""}${dayLabel(c.dueOn)}` : "No date"}</span>
                          <ActionButtons
                            label={`Update ${c.title}`}
                            buttons={c.status === "open" ? [{ text: "Done", run: commitmentStatusAction.bind(null, company.id, c.id, "done") }, { text: "Drop", run: commitmentStatusAction.bind(null, company.id, c.id, "dropped") }] : [{ text: "Reopen", run: commitmentStatusAction.bind(null, company.id, c.id, "open") }]}
                          />
                        </li>
                      );
                    })}
                </ul>
                {approved.length > 0 && (
                  <p className="text-sm" style={muted}>
                    Results: {approved.map((r) => `${r.label}${r.value ? ` ${r.value}` : ""}`).join(" · ")}
                  </p>
                )}
              </section>
            );
          })}
        </div>
        {doneProjects.length > 0 && (
          <details className="mt-3">
            <summary className="text-sm cursor-pointer" style={muted}>{doneProjects.length} completed project{doneProjects.length === 1 ? "" : "s"}</summary>
            <ul className="mt-2 text-sm space-y-1" style={muted}>
              {doneProjects.map((p) => (
                <li key={p.id}>
                  {p.name}
                  {p.completedOn ? ` · completed ${dayLabel(p.completedOn)}` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section aria-label="Upcoming follow-ups">
        <H2 note="Due in the next two weeks, this week's priorities, and next steps from recent briefs not yet in the plan.">Upcoming follow-ups</H2>
        <div className="surface p-5 space-y-4 text-sm">
          {upcoming.length === 0 && !w.priorities?.items.length && w.nextSteps.length === 0 && <p style={muted}>Nothing scheduled.</p>}
          {upcoming.length > 0 && (
            <ul className="space-y-1">
              {upcoming.map((c) => (
                <li key={c.id} className="flex gap-3" style={fg}>
                  <span className="w-16 shrink-0" style={{ color: isOverdue(c, now) ? "var(--red)" : "var(--muted-foreground)" }}>{dayLabel(c.dueOn!)}</span>
                  <span className="flex-1">{c.title}</span>
                  <span style={muted}>{c.owner}</span>
                </li>
              ))}
            </ul>
          )}
          {w.priorities && w.priorities.items.length > 0 && (
            <div>
              <div className="label mb-1">Priorities · {weekLabel(w.priorities.weekStart)}{w.priorities.current ? "" : " (last set)"}</div>
              <ul className="space-y-1">
                {w.priorities.items.map((p) => (
                  <li key={p.id} style={fg}>
                    {p.title} <span style={muted}>· {p.action}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {w.nextSteps.length > 0 && (
            <div>
              <div className="label mb-1">Suggested in recent briefs</div>
              <ul className="space-y-2">
                {w.nextSteps.slice(0, 6).map(({ item: s, briefId, source }) => (
                  <li key={s.id} className="space-y-1">
                    <div className="flex gap-3 items-baseline flex-wrap">
                      <span className="text-xs font-semibold" style={muted}>{s.owner === "advisor" ? "You" : "Founder"}</span>
                      <span className="flex-1" style={fg}>{s.text}</span>
                      <Link href={source.href} className="text-xs link">{source.title}</Link>
                    </div>
                    <AddToPlan action={createPlanItemAction.bind(null, company.id, { briefId, section: "nextSteps", itemId: s.id })} title={s.text} owner={s.owner === "advisor" ? choices.advisorName : choices.founderName} dueOn={s.dueInDays ? addDays(now, s.dueInDays) : null} projects={choices.projects} newProjectName="Follow-ups" owners={choices.owners} compact />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
