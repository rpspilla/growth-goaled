import Link from "next/link";
import { HealthPicker } from "@/components/advisor/CompanyControls";
import { listAdvisoryRequests } from "@/lib/data/advisory";
import { portfolioRows } from "@/lib/data/portfolio";
import { formatMetric, METRICS, type MetricKey } from "@/lib/metrics";
import { getUseCase, targetSummary } from "@/lib/use-cases";
import { STEPS, journeyStage } from "@/lib/use-cases/steps";
import { chooseFigureForCompany, enterFigureForCompany, clearBusinessUpdateAction, setBusinessUpdateDateAction, deleteDataRequestAction, createContractAction, removeContractAction, updateContractAction, uploadContractAction, rereadContractAction, updateContractDetailsAction, cancelCompanyInviteAction, inviteCompanyMemberAction, removeCompanyMemberAction, requestDataAction, setCurrentPlanAction, updateHealth } from "../actions";
import { DataRequestForm } from "@/components/advisor/DataRequestForm";
import { ContractsPanel } from "@/components/advisor/ContractsPanel";
import { listContracts } from "@/lib/data/contracts";
import { BILLING_CYCLES } from "@/lib/contracts";
import { formatPrice } from "@/lib/pricing";
import { listDataRequests, REQUEST_ITEMS } from "@/lib/data/data-requests";
import { BUSINESS_METRICS, businessMetrics, type BusinessKey } from "@/lib/data/business-metrics";
import { TeamPanel } from "@/components/team/TeamPanel";
import { companyPeople } from "@/lib/data/team";
import { companyContext } from "../context";
import { figureChoices } from "@/lib/data/figures";
import { FigureChecker } from "@/components/use-cases/FigureChecker";
import { companyPerformance } from "@/lib/data/performance";
import { primarySlots } from "@/lib/data/primary-metrics";
import { ALL_PRIMARY_METRICS } from "@/lib/primary-metrics";
import { PrimaryMetrics } from "@/components/workspace/PrimaryMetrics";

export const metadata = { title: "Company information" };

const card = { background: "var(--card)", borderColor: "var(--border)" };
const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
/** Supporting figures that can have disagreeing values, checked here (the primary three are reviewed above). */
const SUPPORTING_CHECK: MetricKey[] = ["acv", "customers", "win_rate", "sales_cycle_days"];

function Group({ id, title, note, open = false, children }: { id: string; title: string; note: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details id={id} open={open} className="scroll-mt-6 group">
      <summary className="cursor-pointer list-none flex items-baseline gap-3 py-2">
        <span aria-hidden className="inline-block transition-transform group-open:rotate-90" style={muted}>▸</span>
        <span className="text-lg font-semibold" style={fg}>{title}</span>
        <span className="text-sm" style={muted}>{note}</span>
      </summary>
      <div className="space-y-6 pt-2">{children}</div>
    </details>
  );
}

/**
 * Company Information (advisor workspace, Dec 3, 2026): the reference area. The three primary
 * metrics with their definitions, history and sources first; then supporting data, the profile and
 * team, documents and source material, and staff-only records, each opened when needed.
 */
export default async function CompanyInformationPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, company, useCases } = await companyContext((await params).id);
  const isAdmin = user.role === "admin";
  const [slots, [row], advisory, people, requests, biz, contracts, perf, checks] = await Promise.all([
    primarySlots(company),
    portfolioRows([company]),
    listAdvisoryRequests([company.id]),
    companyPeople(company.id),
    listDataRequests(company.id),
    businessMetrics(company),
    listContracts(company.id),
    companyPerformance(company),
    figureChoices(company, SUPPORTING_CHECK),
  ]);
  const disagreeing = checks.filter((f) => f.state === "conflict");
  const supporting = [...perf.metrics.values()].filter((m) => !ALL_PRIMARY_METRICS.includes(m.metric));
  const todayIso = new Date().toISOString().slice(0, 10);
  const bizKeys = Object.keys(BUSINESS_METRICS) as BusinessKey[];
  const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const base = `/advisor/companies/${company.id}`;

  return (
    <div className="page space-y-6">
      <header>
        <h1 className="font-display text-3xl font-normal" style={fg}>Company information</h1>
        <p className="text-sm mt-1" style={muted}>Reference for {company.name}: confirmed figures and where they come from, the profile and team, and source material.</p>
      </header>

      <section id="metrics" aria-label="Primary metrics" className="space-y-2 scroll-mt-6">
        <h2 className="text-lg font-semibold" style={fg}>Primary metrics</h2>
        <p className="text-sm" style={muted}>One confirmed value each. Values from files, calls and the founder wait for your review; confirming one keeps the previous value in its history, and nothing is deleted.</p>
        <PrimaryMetrics companyId={company.id} slots={slots} detail />
      </section>

      <Group id="supporting" title="Supporting data" note={`${supporting.length} other figure${supporting.length === 1 ? "" : "s"} on file${disagreeing.length ? ` · ${disagreeing.length} disagree` : ""}`} open={disagreeing.length > 0}>
        {supporting.length > 0 ? (
          <div className="rounded-xl border overflow-hidden" style={card}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left" style={muted}>
                  <th className="px-4 py-2 font-semibold">Metric</th>
                  <th className="px-4 py-2 font-semibold">Value</th>
                  <th className="px-4 py-2 font-semibold">Period</th>
                  <th className="px-4 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {supporting.map((m) => (
                  <tr key={m.metric} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="px-4 py-2" style={fg} title={METRICS[m.metric].definition}>{METRICS[m.metric].label}</td>
                    <td className="px-4 py-2 font-mono" style={fg}>{formatMetric(m.metric, m.value)}</td>
                    <td className="px-4 py-2" style={muted}>{m.period ?? "—"}</td>
                    <td className="px-4 py-2" style={muted}>{m.confirmed ? "Confirmed" : m.origin === "calculated" ? "Calculated" : "Unconfirmed"} · {day(m.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={muted}>No other figures yet.</p>
        )}
        {disagreeing.length > 0 && (
          <section id="check-figures" aria-labelledby="check-figures-h" className="rounded-xl border p-5 space-y-2 scroll-mt-6" style={{ ...card, borderColor: "var(--amber)" }}>
            <h3 id="check-figures-h" className="font-semibold" style={fg}>Choose the right figure</h3>
            <p className="text-sm" style={muted}>These have more than one value on file. Press <strong>Use this one</strong> on the correct value; the others are set aside (kept, not deleted).</p>
            <FigureChecker choices={disagreeing} choose={chooseFigureForCompany.bind(null, company.id)} enter={enterFigureForCompany.bind(null, company.id)} />
          </section>
        )}
      {!company.isSample && (
        <section id="business-updates" aria-label="Business updates" className="rounded-xl border p-5 space-y-3 scroll-mt-6" style={card}>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>Business updates</h2>
              <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>What {company.name} sees under Business metrics on Performance. Remove an update that&apos;s wrong; the one before it shows again.</p>
            </div>
            {biz.updates.length > 1 && (
              <form action={clearBusinessUpdateAction.bind(null, company.id, "all")}>
                <button type="submit" className="btn btn-secondary text-sm">Clear all</button>
              </form>
            )}
          </div>
          {biz.updates.length ? (
            <ul aria-label="Business updates" className="divide-y text-sm" style={{ borderColor: "var(--border)" }}>
              {biz.updates.map((u) => (
                <li key={u.key} className="py-2.5 flex items-center gap-4 flex-wrap" style={{ borderColor: "var(--border)" }}>
                  {isAdmin ? (
                    <form action={setBusinessUpdateDateAction.bind(null, company.id, u.key)} className="flex items-center gap-1 shrink-0">
                      <input type="date" name="day" required defaultValue={u.at.toISOString().slice(0, 10)} max={todayIso} aria-label={`Date entered for the update from ${day(u.at)}`} className="field text-sm py-1" />
                      <button type="submit" className="link text-sm" aria-label={`Save the date for the update from ${day(u.at)}`}>Save</button>
                    </form>
                  ) : (
                    <span className="font-semibold w-28 shrink-0" style={{ color: "var(--foreground)" }}>{day(u.at)}</span>
                  )}
                  <span className="flex-1 min-w-[10rem]" style={{ color: "var(--muted-foreground)" }}>{u.source}</span>
                  <span className="flex gap-3 flex-wrap" style={{ color: "var(--foreground)" }}>
                    {bizKeys.filter((k) => u.values[k]).map((k) => <span key={k}>{BUSINESS_METRICS[k].label}: <span className="font-mono">{formatMetric(u.values[k]!.metric as MetricKey, u.values[k]!.value)}</span></span>)}
                  </span>
                  <form action={clearBusinessUpdateAction.bind(null, company.id, u.key)}>
                    <button type="submit" className="text-sm font-medium" style={{ color: "var(--red)" }} aria-label={`Remove the update from ${day(u.at)}`}>Remove</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>No updates yet.</p>
          )}
        </section>
      )}

      </Group>

      <Group id="profile" title="Profile and team" note={[company.industry, company.stage, `${people.members.length} member${people.members.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}>
        <section className="rounded-xl border p-5 space-y-3" style={card} aria-label="Profile">
          <p className="text-sm" style={fg}>
            {[company.industry, company.website?.replace(/^https?:\/\//, ""), company.salesModel, company.stage].filter(Boolean).join(" · ") || "No profile details yet"}
            {company.isSample && <span style={muted}> (sample)</span>}
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="label">Health</span>
            <HealthPicker companyId={company.id} health={company.health} update={updateHealth} />
          </div>
          {row && row.attention.length > 0 && (
            <ul className="text-sm space-y-1" style={fg}>
              {row.attention.map((t) => <li key={t}>• {t}</li>)}
            </ul>
          )}
        </section>
      {!company.isSample && (
        <section id="people" aria-label="People" className="rounded-xl border p-5 space-y-3 scroll-mt-6" style={card}>
          <div>
            <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>People</h2>
            <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>Who at {company.name} has access. Invite a co-founder or teammate; they join as a member and see everything the company has.</p>
          </div>
          <TeamPanel
            members={people.members.map((m) => ({ ...m, since: m.since.toISOString() }))}
            invites={people.invites}
            meId={null}
            canRemove
            invite={inviteCompanyMemberAction.bind(null, company.id)}
            cancel={cancelCompanyInviteAction.bind(null, company.id)}
            remove={removeCompanyMemberAction.bind(null, company.id)}
          />
        </section>
      )}

      <div className="grid md:grid-cols-3 gap-6">
        <div className="rounded-xl border p-5" style={card}>
          <div className="label mb-3" style={{ color: "var(--muted-foreground)" }}>Growth Intelligence Score</div>
          <div className="font-mono text-4xl font-semibold mb-1" style={{ color: "var(--foreground)" }}>{row?.score != null ? Math.round(row.score) : "—"}</div>
          {row?.score != null && (
            <div className="h-1.5 rounded-full mb-2" style={{ background: "var(--muted)" }}>
              <div className="h-1.5 rounded-full" style={{ width: `${Math.min(100, row.score)}%`, background: "var(--green)" }} />
            </div>
          )}
        </div>
      </div>

      </Group>

      <Group id="documents" title="Documents and source material" note={`${requests.filter((r) => !r.fulfilledAt).length} data request${requests.filter((r) => !r.fulfilledAt).length === 1 ? "" : "s"} waiting`}>
        <nav aria-label="Source material" className="flex gap-3 flex-wrap">
          <Link href={`${base}/data`} className="btn btn-secondary btn-sm">Data and files</Link>
          <Link href={`${base}/documents`} className="btn btn-secondary btn-sm">Documents</Link>
          <Link href={`${base}/library`} className="btn btn-secondary btn-sm">Assessments</Link>
        </nav>
      <section>
        <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--foreground)" }}>Growth questions</h2>
        <div className="rounded-xl border divide-y" style={card}>
          {useCases.length === 0 && (
            <div className="p-4 text-sm" style={{ color: "var(--muted-foreground)" }}>
              The founder hasn&apos;t picked a use case yet. <Link href={`${base}/library`} style={{ color: "var(--green)" }}>Open the library</Link> to grant one for a pilot.
            </div>
          )}
          {useCases.flatMap((u) => {
            const def = getUseCase(u.useCase);
            if (!def) return [];
            const n = 1 + journeyStage(u.activatedAt ? { useCase: def.id, status: u.status } : null);
            const step = STEPS[n]!;
            const target = targetSummary(u.objective);
            return [
              <div key={u.id} className="flex items-center gap-4 px-4 py-3 text-base flex-wrap" style={{ borderColor: "var(--border)" }}>
                <div className="flex-1">
                  <div className="font-medium" style={{ color: "var(--foreground)" }}>{def.shortTitle}</div>
                  <div className="text-sm" style={{ color: "var(--muted-foreground)" }}>
                    {u.activatedAt ? `Purchased ${u.activatedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · ${u.activation === "advisor" ? "granted by advisor" : "paid"}` : "Free Snapshot only"}
                    {target && ` · founder's target: ${target}`}
                  </div>
                </div>
                <span className="text-sm font-medium" style={{ color: "var(--muted-foreground)" }}>Step {n + 1} · {step.label}</span>
              </div>,
            ];
          })}
        </div>
      </section>

      {!company.isSample && (
        <div className="grid lg:grid-cols-2 gap-6">
          <section aria-label="Current plan" className="rounded-xl border p-5 space-y-3" style={card}>
            <div>
              <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>Current plan</h2>
              <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>What {company.name} is working on with you. It leads their Overview and Performance pages; leave it empty to show their latest action plan instead.</p>
            </div>
            <form action={setCurrentPlanAction.bind(null, company.id)} className="flex gap-2 flex-wrap">
              <input name="plan" defaultValue={company.currentPlan ?? ""} placeholder="e.g. Sales Hiring" aria-label="Current plan name" className="field flex-1 min-w-[12rem]" maxLength={120} />
              <button type="submit" className="btn btn-secondary">Save</button>
            </form>
          </section>
          <section aria-label="Request data" className="rounded-xl border p-5 space-y-3" style={card}>
            <div>
              <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>Request data</h2>
              <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>Everyone at {company.name} gets an email with a button that opens their upload page. You&apos;re emailed when they share files.</p>
            </div>
            <DataRequestForm items={REQUEST_ITEMS} send={requestDataAction.bind(null, company.id)} />
            {requests.length > 0 && (
              <div className="border-t pt-2 space-y-1" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold" style={{ color: "var(--foreground)" }}>Sent requests</span>
                  {requests.length > 1 && (
                    <form action={deleteDataRequestAction.bind(null, company.id, "all")}>
                      <button type="submit" className="text-sm" style={{ color: "var(--red)" }}>Clear all</button>
                    </form>
                  )}
                </div>
                <ul aria-label="Data requests" className="text-sm divide-y" style={{ borderColor: "var(--border)" }}>
                  {requests.map((r) => (
                    <li key={r.id} className="py-2 flex gap-3 items-baseline" style={{ borderColor: "var(--border)" }}>
                      <span className="font-semibold shrink-0" style={{ color: r.fulfilledAt ? "var(--green)" : "var(--amber)" }}>{r.fulfilledAt ? `Received ${day(r.fulfilledAt)}` : "Waiting"}</span>
                      <span className="flex-1 min-w-0" style={{ color: "var(--foreground)" }}>{[...r.items, r.message].filter(Boolean).join(" · ")}</span>
                      <span className="shrink-0" style={{ color: "var(--muted-foreground)" }}>{day(r.createdAt)}</span>
                      <form action={deleteDataRequestAction.bind(null, company.id, r.id)} className="shrink-0">
                        <button type="submit" className="text-sm" style={{ color: "var(--red)" }} aria-label={`Delete the request from ${day(r.createdAt)}`}>Delete</button>
                      </form>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}

      </Group>

      {advisory.length > 0 && (
        <section id="requests" className="scroll-mt-6">
          <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--foreground)" }}>Advisory requests</h2>
          <div className="rounded-xl border divide-y" style={card}>
            {advisory.map((a) => (
              <div key={a.id} className="px-4 py-3 text-sm" style={{ borderColor: "var(--border)" }}>
                <div className="flex gap-2 flex-wrap text-xs" style={{ color: "var(--muted-foreground)" }}>
                  <span className="font-semibold" style={{ color: a.status === "new" ? "var(--amber)" : "var(--muted-foreground)" }}>{a.status === "new" ? "New" : a.status}</span>
                  <span>{a.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                  {a.useCase && getUseCase(a.useCase) && <span>· {getUseCase(a.useCase)!.shortTitle}</span>}
                </div>
                <div style={{ color: "var(--foreground)" }}>{a.message ?? "No message."}</div>
              </div>
            ))}
          </div>
        </section>
      )}


      {!company.isSample && (
        <Group id="contracts" title="Contracts and billing" note="Only Growth Goaled staff see this">
      {!company.isSample && (
        <section aria-label="Contracts and billing" className="rounded-xl border p-5 space-y-3" style={card}>
          <div>
            <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>Contracts and billing</h2>
            <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>Drop in what {company.name} has signed with Growth Goaled: we read it and show the terms, billing and dates here. Only Growth Goaled staff see this.</p>
          </div>
          <ContractsPanel
            companyId={company.id}
            contracts={contracts.map((c) => ({
              id: c.id,
              title: c.title,
              status: c.status,
              cycleId: c.billingCycle,
              cycle: BILLING_CYCLES.find((b) => b.id === c.billingCycle)!.label,
              amount: c.amountCents === null ? null : formatPrice(c.amountCents),
              amountRaw: c.amountCents === null ? "" : String(c.amountCents / 100),
              keyTerms: c.keyTerms,
              readStatus: (c.readStatus as "reading" | "done" | "failed" | null) ?? null,
              readError: c.readError,
              start: c.startDate,
              end: c.endDate,
              next: c.nextBillingDate,
              overdue: Boolean(c.status === "active" && c.nextBillingDate && c.nextBillingDate < todayIso),
              filename: c.filename,
              notes: c.notes,
            }))}
            create={createContractAction.bind(null, company.id)}
            uploaded={uploadContractAction.bind(null, company.id)}
            edit={updateContractDetailsAction.bind(null, company.id)}
            reread={rereadContractAction.bind(null, company.id)}
            update={updateContractAction.bind(null, company.id)}
            remove={removeContractAction.bind(null, company.id)}
          />
        </section>
      )}

        </Group>
      )}
    </div>
  );
}
