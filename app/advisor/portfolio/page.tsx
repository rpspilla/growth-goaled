import { PageHeader } from "@/components/PageHeader";
import { requireRole } from "@/lib/auth/session";
import Link from "next/link";
import { listManagedCompanies } from "@/lib/data/companies";
import { portfolioCounts, portfolioRows } from "@/lib/data/portfolio";
import { formatMetric } from "@/lib/metrics";
import { listOpenInvites } from "@/lib/data/invites";
import { deleteCompanyAction, revokeInviteAction } from "./actions";
import { DeleteCompany } from "@/components/advisor/DeleteCompany";
import { InviteFounderForm, ResendInviteButton } from "./InviteForms";
import { CompanyLogo } from "@/components/brand/CompanyLogo";
import { EditableCell } from "./EditableCell";
import { ENGAGEMENT_TYPES, STAGE_OPTIONS, formatEquity } from "@/lib/portfolio-fields";

const date = (d: Date) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }).format(d);

// Company · Stage · ARR · YoY Growth · Total Capital Raised · Engagement Type · Equity · GP Contact · Next Step
const stageOptions = (current: string | null) =>
  [...STAGE_OPTIONS, ...(current && !(STAGE_OPTIONS as readonly string[]).includes(current) ? [current] : [])].map((v) => ({ value: v, label: v }));

const GRID = "190px minmax(90px, 0.8fr) 85px 85px minmax(100px, 0.9fr) minmax(100px, 0.9fr) minmax(115px, 1fr) minmax(120px, 1.1fr) minmax(170px, 1.8fr)";

export default async function PortfolioPage() {
  const user = await requireRole(["advisor", "admin"]);
  const [companies, invites] = await Promise.all([listManagedCompanies(user), listOpenInvites(user)]);
  const rows = await portfolioRows(companies);
  const counts = portfolioCounts(rows);
  const card = { background: "var(--card)", borderColor: "var(--border)" };
  rows.sort((a, b) => b.attention.length - a.attention.length || a.name.localeCompare(b.name));

  return (
    <div className="px-4 sm:px-8 py-8 max-w-[1600px] space-y-6">
      <PageHeader
        title="Portfolio overview"
        subtitle={user.role === "admin" ? "Every company on Growth Goaled." : "Companies assigned to you."}
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {[
          { label: "Active companies", value: counts.active, color: "var(--foreground)" },
          { label: "Require attention", value: counts.attention, color: "var(--red)" },
          { label: "Awaiting founder input", value: counts.awaitingFounder, color: "var(--amber)" },
          { label: "In advisor review", value: counts.inReview, color: "var(--blue)" },
          { label: "Complete", value: counts.complete, color: "var(--green)" },
        ].map(({ label, value, color }) => (
          <div key={label} className="rounded-xl border p-4" style={card}>
            <div className="text-3xl font-semibold mb-0.5" style={{ color }}>{value}</div>
            <div className="text-sm font-medium" style={{ color: "var(--muted-foreground)" }}>{label}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border overflow-x-auto" style={card}>
        <div className="min-w-[1180px]">
        <div className="flex items-center border-b label" style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--muted-foreground)" }}>
          <div role="group" aria-label="Portfolio columns" className="flex-1 grid gap-3 pr-4 py-3" style={{ gridTemplateColumns: GRID }}>
            <div className="sticky left-0 z-10 pl-5 -my-3 py-3 flex items-center" style={{ background: "var(--muted)", boxShadow: "1px 0 0 var(--border)" }}>Company</div>
            <div>Stage</div>
            <div>ARR</div>
            <div>YoY Growth</div>
            <div>Total Capital Raised</div>
            <div>Engagement Type</div>
            <div>Equity</div>
            <div>GP Contact</div>
            <div>Next Step</div>
          </div>
          <div className="w-12 shrink-0" aria-hidden />
        </div>
        {rows.length === 0 && (
          <div className="px-5 py-6 text-sm" style={{ color: "var(--muted-foreground)" }}>No companies yet. Invite a founder or claim one from the Unassigned queue.</div>
        )}
        {rows.map((r) => {
          const cell = { companyId: r.id, readOnly: r.isSample };
          return (
            <div key={r.id} role="group" aria-label={r.name} className="flex items-center border-b" style={{ borderColor: "var(--border)" }}>
              <div className="flex-1 min-w-0 grid gap-3 items-center pr-4 py-3" style={{ gridTemplateColumns: GRID }}>
                <Link href={`/advisor/companies/${r.id}`} className="sticky left-0 z-10 pl-5 -my-3 py-3 self-stretch flex items-center gap-3 min-w-0 hover:opacity-80" style={{ background: "var(--card)", boxShadow: "1px 0 0 var(--border)" }}>
                  <CompanyLogo name={r.name} src={r.logoUrl} size={32} />
                  <div className="min-w-0 text-sm font-semibold truncate" style={{ color: "var(--foreground)" }}>
                    {r.name}
                    {r.isSample && <span className="ml-1 text-xs font-normal" style={{ color: "var(--muted-foreground)" }}>(sample)</span>}
                  </div>
                  {r.attention.length > 0 && <div className="w-2 h-2 rounded-full shrink-0" title={r.attention.join(", ")} style={{ background: "var(--red)" }} />}
                </Link>
                <EditableCell {...cell} field="stage" label="Stage" display={r.stage} raw={r.stage ?? ""} options={stageOptions(r.stage)} />
                <EditableCell {...cell} field="arr" label="ARR" mono display={r.arr != null ? formatMetric("arr", r.arr) : null} raw={r.arr != null ? String(r.arr) : ""} placeholder="e.g. 4.2M" />
                <EditableCell {...cell} field="growth" label="YoY growth" mono display={r.growth != null ? formatMetric("arr_growth", r.growth) : null} raw={r.growth != null ? String(r.growth) : ""} placeholder="e.g. 72%" />
                <EditableCell {...cell} field="funding" label="Total capital raised" mono display={r.funding != null ? formatMetric("arr", r.funding) : null} raw={r.funding != null ? String(r.funding) : ""} placeholder="e.g. 8.5M" />
                <EditableCell {...cell} field="engagementType" label="Engagement type" display={r.engagementType ? ENGAGEMENT_TYPES[r.engagementType] : null} raw={r.engagementType ?? ""} options={Object.entries(ENGAGEMENT_TYPES).map(([value, label]) => ({ value, label }))} />
                <EditableCell {...cell} field="equity" label="Equity" mono display={formatEquity(r.equity)} raw={r.equity.value != null && r.equity.unit ? (r.equity.unit === "percent" ? `${r.equity.value}%` : `${r.equity.value} shares`) : ""} placeholder="120,000 shares or 2.5%" />
                <EditableCell {...cell} field="gpContact" label="GP contact" display={r.gpContact} raw={r.gpContact ?? ""} placeholder="Name" />
                <EditableCell {...cell} field="nextStep" label="Next step" multiline display={r.nextStep} raw={r.nextStep ?? ""} placeholder="What happens next" />
              </div>
              <div className="w-12 shrink-0 flex justify-center">
                {!r.isSample && <DeleteCompany name={r.name} remove={deleteCompanyAction.bind(null, r.id)} />}
              </div>
            </div>
          );
        })}
        </div>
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
