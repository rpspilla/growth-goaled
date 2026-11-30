import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { unbackedAnswers } from "@/lib/data/cro";
import { qualityReport, type QualityRow } from "@/lib/data/quality";

export const metadata = { title: "CRO-Brain quality" };

const muted = { color: "var(--muted-foreground)" };
const fg = { color: "var(--foreground)" };
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");

function Table({ label, first, rows }: { label: string; first: string; rows: QualityRow[] }) {
  if (!rows.length) return <p className="surface p-4 text-sm" style={muted}>Nothing yet.</p>;
  return (
    <div className="surface overflow-x-auto">
      <table aria-label={label} className="w-full text-sm">
        <thead>
          <tr className="text-left" style={muted}>
            {[first, "Conversations", "Recommendations", "Committed", "Rated helpful", "Pushed back", "Worked", "Partly", "Didn't"].map((h) => (
              <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t" style={{ borderColor: "var(--border)" }}>
              <td className="px-3 py-2 font-medium" style={fg}>{r.label}</td>
              <td className="px-3 py-2 font-mono">{r.conversations}</td>
              <td className="px-3 py-2 font-mono">{r.recommendations}</td>
              <td className="px-3 py-2 font-mono">{r.committed} <span style={muted}>({pct(r.committed, r.recommendations)})</span></td>
              <td className="px-3 py-2 font-mono">{r.helpful}</td>
              <td className="px-3 py-2 font-mono" style={r.pushback ? { color: "var(--amber)" } : undefined}>{r.pushback}</td>
              <td className="px-3 py-2 font-mono" style={{ color: "var(--green)" }}>{r.worked}</td>
              <td className="px-3 py-2 font-mono">{r.partly}</td>
              <td className="px-3 py-2 font-mono" style={r.didnt ? { color: "var(--red)" } : undefined}>{r.didnt}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The AI CRO's track record (Nov 24, 2026): by question, by CRO and by intelligence record, from what
 * founders did with the advice: committed to it, rated it, and how the commitments went.
 */
export default async function QualityPage() {
  const user = await requireRole(["advisor", "admin"]);
  const [{ topics, cros, records, contributions }, waiting] = await Promise.all([qualityReport(), unbackedAnswers(user)]);
  return (
    <div className="page space-y-8">
      <header>
        <h1 className="font-display text-3xl" style={fg}>CRO-Brain quality</h1>
        <p className="text-sm mt-1 max-w-3xl" style={muted}>
          What founders did with the advice: how often a recommendation became commitments, how they rated it, and how the commitments went. Pushed back means rated incorrect, incomplete, not relevant or disagree. Sample companies are left out.
        </p>
      </header>
      <section className="space-y-2" aria-label="Answers with no CRO judgment">
        <h2 className="text-lg font-semibold" style={fg}>Answers with no CRO judgment behind them{waiting.length ? ` · ${waiting.length}` : ""}</h2>
        <p className="text-sm max-w-3xl" style={muted}>
          Recent answers to founders that drew on no CRO&apos;s record. Open one to adopt it as your answer (edited in your words) or correct it. Either becomes a record for review; once validated, the AI uses it next time.
        </p>
        {waiting.length ? (
          <ul className="surface divide-y text-sm" style={{ borderColor: "var(--border)" }}>
            {waiting.map((a) => (
              <li key={a.messageId} className="p-3 space-y-1" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center gap-3 flex-wrap">
                  <Link href={`/advisor/companies/${a.companyId}/conversations/${a.conversationId}#m-${a.messageId}`} className="link font-semibold">{a.question}</Link>
                  <span style={muted}>{a.company} · {a.at.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                </div>
                <p style={muted}>{a.excerpt}{a.excerpt.length >= 220 ? "…" : ""}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="surface p-4 text-sm" style={muted}>None waiting: every recent answer drew on a CRO&apos;s record or has been adopted or corrected.</p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold" style={fg}>By question</h2>
        <Table label="By question" first="Question" rows={topics} />
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold" style={fg}>By CRO</h2>
        <Table label="By CRO" first="Who answered" rows={cros} />
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold" style={fg}>Contributions by CRO</h2>
        {contributions.length ? (
          <div className="surface overflow-x-auto">
            <table aria-label="Contributions by CRO" className="w-full text-sm">
              <thead>
                <tr className="text-left" style={muted}>
                  {["CRO", "Records", "Validated", "Awaiting review", "Corrections", "Answers that used them", "Worked", "Partly", "Didn't"].map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {contributions.map((c) => (
                  <tr key={c.croId} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="px-3 py-2"><Link href={`/advisor/cros/${c.croId}`} className="link">{c.name}</Link></td>
                    <td className="px-3 py-2 font-mono">{c.records}</td>
                    <td className="px-3 py-2 font-mono">{c.validated}</td>
                    <td className="px-3 py-2 font-mono" style={c.awaitingReview ? { color: "var(--amber)" } : undefined}>{c.awaitingReview}</td>
                    <td className="px-3 py-2 font-mono">{c.corrections}</td>
                    <td className="px-3 py-2 font-mono">{c.uses}</td>
                    <td className="px-3 py-2 font-mono" style={{ color: "var(--green)" }}>{c.worked}</td>
                    <td className="px-3 py-2 font-mono">{c.partly}</td>
                    <td className="px-3 py-2 font-mono" style={c.didnt ? { color: "var(--red)" } : undefined}>{c.didnt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="surface p-4 text-sm" style={muted}>No CROs yet.</p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold" style={fg}>Intelligence records in use</h2>
        {records.length ? (
          <div className="surface overflow-x-auto">
            <table aria-label="Intelligence records in use" className="w-full text-sm">
              <thead>
                <tr className="text-left" style={muted}>
                  {["Record", "CRO", "Answers that used it", "Worked", "Partly", "Didn't"].map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="px-3 py-2"><Link href={`/advisor/intelligence/${r.id}`} className="link">{r.title}</Link></td>
                    <td className="px-3 py-2" style={muted}>{r.cro}</td>
                    <td className="px-3 py-2 font-mono">{r.uses}</td>
                    <td className="px-3 py-2 font-mono" style={{ color: "var(--green)" }}>{r.worked}</td>
                    <td className="px-3 py-2 font-mono">{r.partly}</td>
                    <td className="px-3 py-2 font-mono" style={r.didnt ? { color: "var(--red)" } : undefined}>{r.didnt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="surface p-4 text-sm" style={muted}>No answer has drawn on a record yet.</p>
        )}
      </section>
    </div>
  );
}
