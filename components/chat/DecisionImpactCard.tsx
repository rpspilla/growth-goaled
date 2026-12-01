import type { DecisionImpact } from "@/lib/decision-impact";

function Stake({ label, value, color }: { label: string; value: string | null; color: string }) {
  if (!value) return null;
  return (
    <div className="rounded-lg px-3 py-2.5" style={{ background: "var(--muted)" }}>
      <div className="label">{label}</div>
      <div className="text-lg font-semibold leading-snug mt-0.5" style={{ color }}>{value}</div>
    </div>
  );
}

/**
 * Decision Impact (Rally Beta): the value at stake in a consequential decision, under Rally's answer.
 * Just the two numbers; the conversation carries on to gather what's needed to get it right.
 */
export function DecisionImpactCard({ impact }: { impact: DecisionImpact }) {
  const upside = impact.stake?.upside ?? null;
  const downside = impact.stake?.downside ?? null;
  // Cards stored before Dec 1, 2026 could be "not estimable yet": nothing to show.
  if (!upside && !downside) return null;
  return (
    <section className="rounded-xl border px-4 py-3.5 space-y-2 max-w-3xl" style={{ background: "var(--card)", borderColor: "var(--border)", borderLeft: "3px solid var(--green)" }} aria-label="Value at stake">
      <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--green)", fontFamily: "var(--font-mono)" }}>Value at stake</div>
      <div className="grid sm:grid-cols-2 gap-2">
        <Stake label="If you get it right" value={upside} color="var(--green)" />
        <Stake label="If you get it wrong" value={downside} color="var(--red)" />
      </div>
    </section>
  );
}
