import { PageHeader } from "@/components/PageHeader";
import { requireRole } from "@/lib/auth/session";
import Link from "next/link";
import { listManagedCompanies } from "@/lib/data/companies";
import { portfolioRows } from "@/lib/data/portfolio";
import { formatMetric } from "@/lib/metrics";
import { listOpenInvites } from "@/lib/data/invites";
import { deleteCompanyAction, revokeInviteAction } from "./actions";
import { DeleteCompany } from "@/components/advisor/DeleteCompany";
import { InviteFounderForm, ResendInviteButton } from "./InviteForms";
import { CompanyLogo } from "@/components/brand/CompanyLogo";
import { EditableCell } from "./EditableCell";
import { siteUrl } from "@/lib/site-profile";

/** acme.com from "https://www.acme.com/about"; what was entered if it isn't a web address. */
const webHost = (v: string) => siteUrl(v)?.host.replace(/^www\./, "") ?? v;
const webHref = (v: string) => siteUrl(v)?.toString() ?? null;
import { AddCompany } from "./AddCompany";
import { ENGAGEMENT_TYPES, FOUNDING_YEAR_OPTIONS, STAGE_OPTIONS, foundingYearRank, formatEquity, portfolioTotals, retainerAmount, stageLabel } from "@/lib/portfolio-fields";
import { PortfolioTable } from "./PortfolioTable";

const date = (d: Date) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }).format(d);

/** Sort position of a stage: the portfolio's order, then any other stage after them. */
const stageRank = (v: string) => {
  const i = STAGE_OPTIONS.findIndex((o) => o.value === v);
  return i === -1 ? STAGE_OPTIONS.length : i;
};

const stageOptions = (current: string | null) => [
  ...STAGE_OPTIONS,
  ...(current && !STAGE_OPTIONS.some((o) => o.value === current) ? [{ value: current, label: current }] : []),
];

export default async function PortfolioPage() {
  const user = await requireRole(["advisor", "admin"]);
  const [companies, invites] = await Promise.all([listManagedCompanies(user), listOpenInvites(user)]);
  const rows = await portfolioRows(companies);
  const totals = portfolioTotals(rows);
  const inactive = rows.filter((r) => !r.isSample && r.engagementType === "inactive").length;
  const card = { background: "var(--card)", borderColor: "var(--border)" };
  rows.sort((a, b) => b.attention.length - a.attention.length || a.name.localeCompare(b.name));

  return (
    <div className="px-4 sm:px-8 py-8 w-full space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <PageHeader
          title="Portfolio overview"
          subtitle={user.role === "admin" ? "Every company on Growth Goaled." : "Companies assigned to you."}
        />
        <AddCompany />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: "Total Active Companies",
            value: String(totals.active),
            note: inactive ? `${inactive} marked Inactive not counted` : "Every company not marked Inactive",
          },
          {
            label: "Total Revenue",
            value: formatMetric("arr", totals.revenue.total),
            note: `ARR summed across ${totals.revenue.counted} of ${totals.active} active ${totals.active === 1 ? "company" : "companies"}`,
          },
          {
            label: "Total Capital Raised",
            value: formatMetric("arr", totals.capital.total),
            note: `Across ${totals.capital.counted} of ${totals.active} active ${totals.active === 1 ? "company" : "companies"}`,
          },
          {
            label: "Total Equity",
            value: totals.equity.shareHoldings ? `${totals.equity.shares.toLocaleString("en-US")} shares` : totals.equity.percentHoldings ? "—" : "None yet",
            note: [
              totals.equity.shareHoldings ? `Shares in ${totals.equity.shareHoldings} ${totals.equity.shareHoldings === 1 ? "company" : "companies"}` : null,
              totals.equity.percentHoldings ? `${totals.equity.shareHoldings ? "plus " : ""}a percent stake in ${totals.equity.percentHoldings} ${totals.equity.percentHoldings === 1 ? "company" : "companies"}` : null,
            ].filter(Boolean).join(", ") || "Add equity in the table below",
          },
        ].map(({ label, value, note }) => (
          <section key={label} aria-label={label} className="rounded-xl border p-4" style={card}>
            <div className="text-sm font-medium mb-1" style={{ color: "var(--muted-foreground)" }}>{label}</div>
            <div className={`text-3xl font-semibold ${/^[$\d]/.test(value) ? "font-mono" : ""}`} style={{ color: "var(--foreground)" }}>{value}</div>
            <div className="text-xs mt-1" style={{ color: "var(--muted-foreground)" }}>{note}</div>
          </section>
        ))}
      </div>

      <div className="rounded-xl border overflow-x-auto" style={card}>
        <PortfolioTable
          empty={<div className="px-5 py-6 text-sm" style={{ color: "var(--muted-foreground)" }}>No companies yet. Add one, invite a founder, or claim one from the Unassigned queue.</div>}
          rows={rows.map((r) => {
          const cell = { companyId: r.id, readOnly: r.isSample };
          return {
            id: r.id,
            sort: {
              company: r.name,
              website: r.website ? webHost(r.website) : null,
              founded: foundingYearRank(r.foundedYear),
              stage: r.stage ? stageRank(r.stage) : null,
              arr: r.arr,
              growth: r.growth,
              funding: r.funding,
              engagement: r.engagementType ? ENGAGEMENT_TYPES[r.engagementType] : null,
              // Percents sort before share counts; each by size.
              equity: r.equity.value != null && r.equity.unit ? (r.equity.unit === "percent" ? r.equity.value : 1e6 + r.equity.value) : null,
              retainer: retainerAmount(r.monthlyRetainer) ?? r.monthlyRetainer,
              gp: r.gpContact,
              next: r.nextStep,
            },
            node: (
            <div role="group" aria-label={r.name} className="flex items-center border-b" style={{ borderColor: "var(--border)" }}>
              <div className="flex-1 min-w-0 grid gap-3 items-center pr-4 py-3" style={{ gridTemplateColumns: "var(--pf-cols)" }}>
                <Link href={`/advisor/companies/${r.id}`} title={r.name} className="sticky left-0 z-10 pl-5 -my-3 py-3 self-stretch flex items-center gap-3 min-w-0 hover:opacity-80" style={{ background: "var(--card)", boxShadow: "1px 0 0 var(--border)" }}>
                  <CompanyLogo name={r.name} src={r.logoUrl} size={32} />
                  <div className="min-w-0 text-sm font-semibold truncate" style={{ color: "var(--foreground)" }}>
                    {r.name}
                    {r.isSample && <span className="ml-1 text-xs font-normal" style={{ color: "var(--muted-foreground)" }}>(sample)</span>}
                  </div>
                  {r.attention.length > 0 && <div className="w-2 h-2 rounded-full shrink-0" title={r.attention.join(", ")} style={{ background: "var(--red)" }} />}
                </Link>
                <EditableCell {...cell} field="website" label="Website" display={r.website ? webHost(r.website) : null} raw={r.website ?? ""} placeholder="acme.com" href={r.website ? webHref(r.website) : null} />
                <EditableCell {...cell} field="foundedYear" label="Founding year" mono display={r.foundedYear} raw={r.foundedYear ?? ""} options={FOUNDING_YEAR_OPTIONS.map((v) => ({ value: v, label: v }))} />
                <EditableCell {...cell} field="stage" label="Stage" display={stageLabel(r.stage)} raw={r.stage ?? ""} options={stageOptions(r.stage)} />
                <EditableCell {...cell} field="arr" label="ARR" mono display={r.arr != null ? formatMetric("arr", r.arr) : null} raw={r.arr != null ? String(r.arr) : ""} placeholder="e.g. 4.2M" />
                <EditableCell {...cell} field="growth" label="YoY growth" mono display={r.growth != null ? formatMetric("arr_growth", r.growth) : null} raw={r.growth != null ? String(r.growth) : ""} placeholder="e.g. 72%" />
                <EditableCell {...cell} field="funding" label="Total capital raised" mono display={r.funding != null ? formatMetric("arr", r.funding) : null} raw={r.funding != null ? String(r.funding) : ""} placeholder="e.g. 8.5M" />
                <EditableCell {...cell} field="engagementType" label="Engagement type" display={r.engagementType ? ENGAGEMENT_TYPES[r.engagementType] : null} raw={r.engagementType ?? ""} options={Object.entries(ENGAGEMENT_TYPES).map(([value, label]) => ({ value, label }))} />
                <EditableCell {...cell} field="equity" label="Equity" mono display={formatEquity(r.equity)} raw={r.equity.value != null && r.equity.unit ? (r.equity.unit === "percent" ? `${r.equity.value}%` : `${r.equity.value} shares`) : ""} placeholder="120,000 shares or 2.5%" />
                <EditableCell {...cell} field="monthlyRetainer" label="Monthly retainer" display={r.monthlyRetainer} raw={r.monthlyRetainer ?? ""} placeholder="e.g. $5,000" />
                <EditableCell {...cell} field="gpContact" label="GP contact" display={r.gpContact} raw={r.gpContact ?? ""} placeholder="Name" />
                <EditableCell {...cell} field="nextStep" label="Next step" multiline display={r.nextStep} raw={r.nextStep ?? ""} placeholder="What happens next" />
              </div>
              <div className="w-12 shrink-0 flex justify-center">
                {!r.isSample && <DeleteCompany name={r.name} remove={deleteCompanyAction.bind(null, r.id)} />}
              </div>
            </div>
            ),
          };
        })}
        />
      </div>

      <div className="grid lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 rounded-xl border p-5" style={card}>
            <h2 className="text-lg font-semibold mb-1" style={{ color: "var(--foreground)" }}>Invite a founder</h2>
            <p className="text-sm mb-4" style={{ color: "var(--muted-foreground)" }}>
              Creates the company in your portfolio and sends the founder a single-use sign-up link.
            </p>
            <InviteFounderForm />
        </div>
        <div className="lg:col-span-3">
          <div className="rounded-xl border overflow-hidden" style={card}>
            <div className="px-5 py-3 border-b label" style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--muted-foreground)" }}>
              Open invites ({invites.length})
            </div>
            {invites.length === 0 && (
              <div className="px-5 py-4 text-sm" style={{ color: "var(--muted-foreground)" }}>No open invites.</div>
            )}
            {invites.map((i) => (
              <div key={i.id} className="px-5 py-3 border-b space-y-2" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate" style={{ color: "var(--foreground)" }}>{i.companyName}</div>
                    <div className="text-xs truncate" style={{ color: "var(--muted-foreground)" }}>{i.email}</div>
                  </div>
                  <span
                    className="text-xs px-2 py-0.5 rounded-full font-medium shrink-0"
                    style={i.status === "valid" ? { background: "var(--amber-muted)", color: "var(--amber)" } : { background: "var(--red-muted)", color: "var(--red)" }}
                  >
                    {i.status === "valid" ? `Expires ${date(i.expiresAt)}` : "Expired"}
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <ResendInviteButton inviteId={i.id} />
                  </div>
                  <form action={revokeInviteAction}>
                    <input type="hidden" name="inviteId" value={i.id} />
                    <button type="submit" className="text-xs font-medium px-3 py-1.5 rounded-md" style={{ color: "var(--red)" }}>
                      Revoke
                    </button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
