import Link from "next/link";
import { Mail } from "lucide-react";
import type { CompanyContact } from "@/lib/data/contacts";

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };

const BADGE: Record<CompanyContact["status"], { label: string; bg: string; color: string } | null> = {
  owner: { label: "Owner", bg: "var(--green-muted)", color: "var(--green)" },
  member: null,
  invited: { label: "Invited", bg: "var(--amber-muted)", color: "#92400E" },
};

/** The people on the account, shown at the top of the advisor's company Overview. */
export function CompanyContacts({ contacts, teamHref }: { contacts: CompanyContact[]; teamHref?: string }) {
  return (
    <section aria-label="Contacts" className="rounded-xl border px-5 py-4" style={{ background: "var(--card)", borderColor: "var(--border)" }}>
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider" style={muted}>
          Contacts{contacts.length ? ` (${contacts.length})` : ""}
        </h2>
        {teamHref && (
          <Link href={teamHref} className="text-xs link">
            Company information →
          </Link>
        )}
      </div>
      {contacts.length === 0 ? (
        <p className="text-sm" style={muted}>
          No one on this account yet. Invite a founder from the Portfolio page.
        </p>
      ) : (
        <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
          {contacts.map((c) => {
            const badge = BADGE[c.status];
            return (
              <li key={c.key} className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold truncate" style={fg}>
                    {c.name ?? c.email}
                  </span>
                  {badge && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0" style={{ background: badge.bg, color: badge.color }}>
                      {badge.label}
                    </span>
                  )}
                </div>
                <div className="text-xs truncate" style={muted}>
                  {c.title ?? (c.status === "invited" ? "Hasn't signed up yet" : "No title on file")}
                </div>
                <a href={`mailto:${c.email}`} className="text-xs inline-flex items-center gap-1 link truncate max-w-full" title={`Email ${c.email}`}>
                  <Mail size={12} aria-hidden className="shrink-0" />
                  <span className="truncate">{c.email}</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
