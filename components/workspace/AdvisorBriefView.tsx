import Link from "next/link";
import type { AdvisorBrief } from "@/lib/db/schema";
import { HELP_LABEL, KIND_LABEL, type BriefContent, type ItemState } from "@/lib/briefs";
import { formatMetric } from "@/lib/metrics";
import { measuredAs, type PrimarySlot } from "@/lib/primary-metrics";
import { sameValue } from "@/lib/figures";
import type { PlanChoices } from "@/lib/data/workspace";
import { briefItemStateAction, briefItemTextAction, briefSummaryAction, createPlanItemAction, metricUpdateAction, refreshConversationBriefAction, retryCallAction } from "@/app/advisor/companies/[id]/workspace-actions";
import { ActionButtons, AddToPlan, AutoRefresh, EditableText } from "./Controls";
import { MetricUpdateControls } from "./MetricUpdateControls";

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };

const addDays = (iso: Date, n: number) => new Date(iso.getTime() + n * 86_400_000).toISOString().slice(0, 10);

function Tag({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "amber" | "green" | "blue" }) {
  const c = { muted: ["var(--muted)", "var(--muted-foreground)"], amber: ["var(--amber-muted)", "#92400E"], green: ["var(--green-muted)", "var(--green)"], blue: ["var(--blue-muted)", "var(--blue)"] }[tone];
  return (
    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: c[0], color: c[1] }}>
      {children}
    </span>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="text-sm font-semibold uppercase tracking-wide" style={muted}>
        {title}
        {count ? <span className="ml-2 normal-case tracking-normal font-normal">· {count} to review</span> : null}
      </h3>
      {children}
    </section>
  );
}

const done = (s: ItemState) => s === "dismissed";

/**
 * The Advisor Brief for one interaction: what we learned, what needs clarification, opportunities to
 * help and recommended next steps, plus the metric updates heard in it. Every item can be edited,
 * confirmed or dismissed; opportunities and next steps become Growth Plan commitments in one step.
 */
export function AdvisorBriefView({
  companyId,
  brief,
  kind,
  sourceId,
  slots,
  plan,
  stale = false,
}: {
  companyId: string;
  brief: AdvisorBrief | null;
  kind: "conversation" | "call";
  /** The conversation or call id (for refresh / retry). */
  sourceId: string;
  slots: PrimarySlot[];
  plan: PlanChoices;
  /** A conversation brief with newer messages than it covers. */
  stale?: boolean;
}) {
  const retry = kind === "conversation" ? refreshConversationBriefAction.bind(null, companyId, sourceId) : retryCallAction.bind(null, companyId, sourceId);
  if (!brief || !brief.content) {
    return (
      <section aria-label="Advisor Brief" className="surface p-5 space-y-2">
        <AutoRefresh active={!brief || brief.status === "generating"} />
        <h2 className="text-lg font-semibold" style={fg}>Advisor Brief</h2>
        {brief?.status === "failed" ? (
          <>
            <p className="text-sm" style={{ color: "var(--red)" }}>The brief couldn&apos;t be written: {brief.error ?? "unknown error"}</p>
            <ActionButtons label="Brief" buttons={[{ text: "Try again", run: retry, tone: "primary" }]} />
          </>
        ) : (
          <p className="text-sm" style={muted}>
            Writing the brief… This usually takes under a minute; the page updates on its own.
          </p>
        )}
      </section>
    );
  }
  const c = brief.content as BriefContent;
  const bound = (section: "learned" | "clarify" | "opportunities" | "nextSteps", id: string) => ({
    state: (s: "open" | "confirmed" | "dismissed") => briefItemStateAction.bind(null, companyId, brief.id, section, id, s),
    text: briefItemTextAction.bind(null, companyId, brief.id, section, id),
    plan: createPlanItemAction.bind(null, companyId, { briefId: brief.id, section, itemId: id }),
  });
  const owner = (o: "advisor" | "founder") => (o === "advisor" ? plan.advisorName : plan.founderName);
  const visible = <T extends { state: ItemState }>(xs: T[]) => xs.filter((x) => !done(x.state));
  const dismissed = [...c.learned, ...c.clarify, ...c.nextSteps].filter((x) => x.state === "dismissed").length + c.opportunities.filter((x) => x.state === "dismissed").length + c.metricUpdates.filter((x) => x.state === "dismissed").length;
  const planHref = `/advisor/companies/${companyId}/plan`;
  const inPlan = <Link href={planHref} className="text-sm font-semibold" style={{ color: "var(--green)" }}>✓ In the Growth Plan</Link>;

  return (
    <section aria-label="Advisor Brief" className="surface p-5 space-y-5">
      <AutoRefresh active={brief.status === "generating"} />
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold" style={fg}>Advisor Brief</h2>
          <p className="text-xs" style={muted}>
            Growth Intelligence Analysis · {brief.updatedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}. Nothing here changes the company&apos;s figures or plan until you confirm it.
          </p>
        </div>
        {brief.status === "generating" && <p className="text-xs" style={muted}>Updating with the latest messages…</p>}
        {kind === "conversation" && brief.status !== "generating" && (stale || brief.status === "failed") && (
          <div className="text-right space-y-1">
            {stale && <p className="text-xs" style={{ color: "#92400E" }}>New messages since this brief.</p>}
            {brief.status === "failed" && <p className="text-xs" style={{ color: "var(--red)" }}>Last refresh failed: {brief.error}</p>}
            <ActionButtons label="Brief" buttons={[{ text: "Refresh brief", run: retry }]} />
          </div>
        )}
      </div>

      <p className="text-base" style={fg}>
        <EditableText text={c.summary} save={briefSummaryAction.bind(null, companyId, brief.id)} label="Brief summary" multiline />
      </p>

      {visible(c.metricUpdates).length > 0 && (
        <Section title="Proposed metric updates" count={c.metricUpdates.filter((m) => m.state === "open").length}>
          <ul className="space-y-3">
            {visible(c.metricUpdates).map((m) => {
              const slot = slots.find((s) => s.key === m.slot);
              const current = slot?.current;
              const conflict = current && current.metric === m.metric && !sameValue(current.value, m.value) && (!m.period || !current.period || m.period === current.period);
              return (
                <li key={m.id} className="rounded-lg border p-3 space-y-2" style={{ borderColor: conflict && m.state === "open" ? "var(--amber)" : "var(--border)" }}>
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-xs font-semibold" style={muted}>{slot?.label}</span>
                    <span className="font-mono text-lg font-semibold" style={fg}>{formatMetric(m.metric, m.value)}</span>
                    <span className="text-sm" style={fg}>{measuredAs(m.metric)}{m.period ? ` · ${m.period}` : " · period not said"}</span>
                    <Tag tone={m.basis === "stated" ? "blue" : "amber"}>{m.basis === "stated" ? "Stated" : "Inferred"}</Tag>
                    {m.at && <Tag>at {m.at}</Tag>}
                    {m.state === "confirmed" && <Tag tone="green">Confirmed</Tag>}
                  </div>
                  {m.quote && <p className="text-sm italic" style={muted}>&ldquo;{m.quote}&rdquo;</p>}
                  {m.definition && <p className="text-xs" style={muted}>Founder&apos;s definition: {m.definition}</p>}
                  <p className="text-xs" style={{ color: conflict ? "#92400E" : "var(--muted-foreground)" }}>
                    {current
                      ? conflict
                        ? `Differs from the confirmed ${current.measuredAs} ${current.formatted}${current.period ? ` (${current.period})` : ""}. Confirming makes this the current value; the earlier one stays in history.`
                        : current.metric !== m.metric
                          ? `The confirmed ${slot?.label} is measured as ${current.measuredAs} (${current.formatted}); this is a different measure.`
                          : `Confirmed value: ${current.formatted}${current.period ? ` (${current.period})` : ""}.`
                      : `No confirmed ${slot?.label} yet.`}
                  </p>
                  {m.state === "open" && <MetricUpdateControls action={metricUpdateAction.bind(null, companyId, brief.id, m.id)} value={String(m.value)} period={m.period} label={`Review ${slot?.label}`} />}
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <Section title="What we learned">
        {visible(c.learned).length ? (
          <ul className="space-y-2">
            {visible(c.learned).map((l) => {
              const a = bound("learned", l.id);
              return (
                <li key={l.id} className="flex gap-3 items-start">
                  <Tag tone={l.kind === "challenge" || l.kind === "risk" ? "amber" : l.kind === "goal" || l.kind === "priority" ? "green" : "muted"}>{KIND_LABEL[l.kind]}</Tag>
                  <div className="flex-1 min-w-0 text-sm" style={fg}>
                    <EditableText text={l.text} save={a.text} label="What we learned" />
                    {(l.quote || l.at) && (
                      <div className="text-xs mt-0.5" style={muted}>
                        {l.quote && <>&ldquo;{l.quote}&rdquo; </>}
                        {l.at && <>at {l.at}</>}
                      </div>
                    )}
                  </div>
                  {l.state === "confirmed" ? (
                    <span className="text-xs font-semibold" style={{ color: "var(--green)" }}>✓ Confirmed</span>
                  ) : (
                    <ActionButtons label="Learned item" buttons={[{ text: "Confirm", run: a.state("confirmed") }, { text: "Dismiss", run: a.state("dismissed") }]} />
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm" style={muted}>Nothing new.</p>
        )}
      </Section>

      <Section title="What needs clarification" count={c.clarify.filter((x) => x.state === "open").length}>
        {visible(c.clarify).length ? (
          <ul className="space-y-2">
            {visible(c.clarify).map((q) => {
              const a = bound("clarify", q.id);
              return (
                <li key={q.id} className="space-y-1">
                  <div className="flex gap-3 items-start">
                    <span className="flex-1 text-sm" style={fg}>
                      <EditableText text={q.text} save={a.text} label="What needs clarification" />
                    </span>
                    {q.state === "confirmed" ? (
                      <span className="text-xs font-semibold" style={{ color: "var(--green)" }}>✓ Resolved</span>
                    ) : q.state === "added" ? (
                      inPlan
                    ) : (
                      <ActionButtons label="Clarification" buttons={[{ text: "Resolved", run: a.state("confirmed") }, { text: "Dismiss", run: a.state("dismissed") }]} />
                    )}
                  </div>
                  {q.state === "open" && <AddToPlan action={a.plan} title={`Ask: ${q.text}`} owner={plan.advisorName} dueOn={addDays(brief.updatedAt, 7)} projects={plan.projects} newProjectName="Follow-ups" owners={plan.owners} compact />}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm" style={muted}>Nothing to clarify.</p>
        )}
      </Section>

      <Section title="Opportunities to help" count={c.opportunities.filter((x) => x.state === "open").length}>
        {visible(c.opportunities).length ? (
          <ul className="space-y-3">
            {visible(c.opportunities).map((o) => {
              const a = bound("opportunities", o.id);
              return (
                <li key={o.id} className="rounded-lg border p-3 space-y-1" style={{ borderColor: "var(--border)" }}>
                  <div className="flex gap-2 items-baseline flex-wrap">
                    <span className="font-semibold text-sm flex-1 min-w-[12rem]" style={fg}>
                      <EditableText text={o.title} save={a.text} label="Opportunity" />
                    </span>
                    <Tag tone="blue">{HELP_LABEL[o.help]}</Tag>
                  </div>
                  <p className="text-sm" style={muted}>{o.detail}</p>
                  {o.state === "added" ? (
                    inPlan
                  ) : (
                    <div className="flex items-start gap-4 flex-wrap pt-1">
                      <AddToPlan action={a.plan} title={o.title} owner={plan.advisorName} dueOn={addDays(brief.updatedAt, 14)} projects={plan.projects} newProjectName={o.title.slice(0, 120)} owners={plan.owners} />
                      <ActionButtons label="Opportunity" buttons={[{ text: "Dismiss", run: a.state("dismissed") }]} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm" style={muted}>None identified.</p>
        )}
      </Section>

      <Section title="Recommended next steps">
        {visible(c.nextSteps).length ? (
          <ul className="space-y-2">
            {visible(c.nextSteps).map((s) => {
              const a = bound("nextSteps", s.id);
              return (
                <li key={s.id} className="space-y-1">
                  <div className="flex gap-3 items-start">
                    <Tag tone={s.owner === "advisor" ? "green" : "muted"}>{s.owner === "advisor" ? "You" : "Founder"}</Tag>
                    <span className="flex-1 text-sm" style={fg}>
                      <EditableText text={s.text} save={a.text} label="Next step" />
                      {s.dueInDays ? <span className="text-xs" style={muted}> · within {s.dueInDays} days</span> : null}
                    </span>
                    {s.state === "added" ? (
                      inPlan
                    ) : s.state === "confirmed" ? (
                      <span className="text-xs font-semibold" style={{ color: "var(--green)" }}>✓ Done</span>
                    ) : (
                      <ActionButtons label="Next step" buttons={[{ text: "Done", run: a.state("confirmed") }, { text: "Dismiss", run: a.state("dismissed") }]} />
                    )}
                  </div>
                  {s.state === "open" && <AddToPlan action={a.plan} title={s.text} owner={owner(s.owner)} dueOn={s.dueInDays ? addDays(brief.updatedAt, s.dueInDays) : null} projects={plan.projects} newProjectName="Follow-ups" owners={plan.owners} compact />}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm" style={muted}>None.</p>
        )}
      </Section>

      {(dismissed > 0 || c.setAside.length > 0) && (
        <details className="text-xs" style={muted}>
          <summary className="cursor-pointer">
            {[dismissed ? `${dismissed} dismissed` : null, c.setAside.length ? `${c.setAside.length} figure${c.setAside.length === 1 ? "" : "s"} set aside by the checks` : null].filter(Boolean).join(" · ")}
          </summary>
          <ul className="mt-2 space-y-1">
            {([["learned", c.learned], ["clarify", c.clarify], ["nextSteps", c.nextSteps]] as const).flatMap(([section, xs]) =>
              xs
                .filter((x) => x.state === "dismissed")
                .map((x) => (
                  <li key={x.id}>
                    Dismissed: {x.text} <ActionButtons label="Restore" buttons={[{ text: "Restore", run: briefItemStateAction.bind(null, companyId, brief.id, section, x.id, "open") }]} />
                  </li>
                )),
            )}
            {c.opportunities.filter((x) => x.state === "dismissed").map((x) => (
              <li key={x.id}>
                Dismissed: {x.title} <ActionButtons label="Restore" buttons={[{ text: "Restore", run: briefItemStateAction.bind(null, companyId, brief.id, "opportunities", x.id, "open") }]} />
              </li>
            ))}
            {c.metricUpdates.filter((x) => x.state === "dismissed").map((x) => (
              <li key={x.id}>Dismissed figure: {measuredAs(x.metric)} {formatMetric(x.metric, x.value)}{x.period ? ` (${x.period})` : ""}</li>
            ))}
            {c.setAside.map((x, i) => (
              <li key={i}>Set aside: {x.metric} {x.value} · {x.reason}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
