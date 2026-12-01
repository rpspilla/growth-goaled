import { IMPACT_CONFIDENCE_RULES, type DecisionImpact } from "@/lib/decision-impact";
import { Pill, type Tone } from "@/components/ui/Pill";

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const CONFIDENCE: Record<DecisionImpact["confidence"]["level"], { label: string; tone: Tone }> = {
  high: { label: "High confidence", tone: "green" },
  medium: { label: "Medium confidence", tone: "amber" },
  low: { label: "Low confidence", tone: "red" },
};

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
 * Decision Impact (Rally Beta): a compact card under Rally's answer when the founder faces a
 * consequential decision — what's at stake, what comparable companies do, Rally's take, and how much
 * the evidence supports it. Server component; what's shown was checked in lib/decision-impact.
 */
export function DecisionImpactCard({ impact }: { impact: DecisionImpact }) {
  const c = CONFIDENCE[impact.confidence.level];
  const { stake, peers } = impact;
  return (
    <section className="rounded-xl border px-4 py-4 sm:px-5 space-y-4 max-w-3xl" style={{ background: "var(--card)", borderColor: "var(--border)", borderLeft: "3px solid var(--green)" }} aria-label="Decision impact">
      <header className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--green)", fontFamily: "var(--font-mono)" }}>Decision impact</span>
          <span title={`${IMPACT_CONFIDENCE_RULES[impact.confidence.level]} ${impact.confidence.why}`}>
            <Pill tone={c.tone}>{c.label}</Pill>
          </span>
        </div>
        <p className="text-base font-semibold" style={fg}>{impact.decision}</p>
      </header>

      <div>
        <h4 className="label mb-1.5">Value at stake{stake.estimable ? " · estimate" : ""}</h4>
        {stake.estimable ? (
          <>
            <div className="grid sm:grid-cols-2 gap-2">
              <Stake label="If you get it right" value={stake.upside} color="var(--green)" />
              <Stake label="If you get it wrong" value={stake.downside} color="var(--red)" />
            </div>
            {stake.assumptions.length > 0 && (
              <details className="group/assume mt-2">
                <summary className="cursor-pointer list-none inline-flex items-center gap-1 text-sm" style={muted}>
                  Key assumptions <span aria-hidden className="transition-transform group-open/assume:rotate-90">›</span>
                </summary>
                <ul className="mt-1.5 space-y-1 text-sm list-disc pl-5" style={fg}>
                  {stake.assumptions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        ) : (
          <p className="text-sm rounded-lg px-3 py-2.5" style={{ background: "var(--muted)", ...fg }}>
            The impact can&apos;t yet be reliably estimated.{stake.missing ? <span style={muted}> To estimate it: {stake.missing}</span> : null}
          </p>
        )}
      </div>

      {peers && (
        <div>
          <h4 className="label mb-1">What comparable companies do</h4>
          <p className="text-base" style={fg}>{peers.observation}</p>
          <p className="text-xs mt-1" style={muted}>{peers.basis === "sourced" ? `Source: ${peers.source}` : "Directional: a common industry pattern, not research data."}</p>
        </div>
      )}

      <div className="rounded-lg px-3 py-2.5" style={{ background: "var(--green-muted)" }}>
        <div className="text-sm font-bold" style={{ color: "var(--green)" }}>Rally&apos;s take</div>
        <p className="text-base font-medium mt-0.5" style={fg}>{impact.take}</p>
      </div>

      <p className="text-xs" style={muted}>
        {impact.confidence.why} {stake.estimable ? "Figures are Rally's estimates from your information and the assumptions above, not historical results. " : ""}Challenge any of it below.
      </p>
    </section>
  );
}
