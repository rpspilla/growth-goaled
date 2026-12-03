import { ActionForm } from "@/components/advisor/ActionForm";
import { METRICS } from "@/lib/metrics";
import { primaryDef, RELATION_LABEL, type PrimarySlot, type ReviewValue } from "@/lib/primary-metrics";
import { enterValueAction, reviewValueAction } from "@/app/advisor/companies/[id]/workspace-actions";
import { ActionButtons } from "./Controls";

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function ReviewRow({ companyId, v }: { companyId: string; v: ReviewValue }) {
  const tone = v.relation === "conflicts" ? "#92400E" : "var(--muted-foreground)";
  return (
    <li className="py-2 space-y-1">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-mono font-semibold" style={fg}>{v.formatted}</span>
        <span className="text-xs" style={muted}>{METRICS[v.metric].label}{v.period ? ` · ${v.period}` : ""}</span>
        <span className="text-xs font-semibold" style={{ color: tone }}>{RELATION_LABEL[v.relation]}</span>
      </div>
      <div className="text-xs" style={muted}>
        {v.source} · {day(v.createdAt)}
        {v.confidence === "low" ? " · low confidence" : ""}
        {v.rawText ? <> · &ldquo;{v.rawText.slice(0, 160)}&rdquo;</> : null}
      </div>
      <div className="flex items-start gap-4 flex-wrap">
        <ActionButtons
          label={`Review ${v.formatted}`}
          buttons={[
            { text: "Confirm", run: reviewValueAction.bind(null, companyId, v.id, "confirm"), tone: "primary" },
            { text: "Dismiss", run: reviewValueAction.bind(null, companyId, v.id, "dismiss") },
          ]}
        />
        <details>
          <summary className="text-sm font-semibold cursor-pointer" style={muted}>Edit</summary>
          <ActionForm action={enterValueAction.bind(null, companyId)} submit="Save and confirm" label="Edit and confirm" className="flex gap-2 items-end flex-wrap mt-2">
            <input type="hidden" name="metric" value={v.metric} />
            <input type="hidden" name="replaces" value={v.id} />
            <input type="hidden" name="source" value={v.source} />
            <input name="value" defaultValue={String(v.value)} required aria-label="Figure" className="field text-sm w-32" />
            <input name="period" defaultValue={v.period ?? ""} aria-label="Period" placeholder="Period" maxLength={40} className="field text-sm w-32" />
          </ActionForm>
        </details>
      </div>
    </li>
  );
}

/** Enter a confirmed figure by hand (e.g. from a board deck the advisor has seen). */
export function EnterValue({ companyId, slot }: { companyId: string; slot: PrimarySlot }) {
  const def = primaryDef(slot.key);
  return (
    <details>
      <summary className="text-sm font-semibold cursor-pointer" style={{ color: "var(--green)" }}>Enter a value</summary>
      <ActionForm action={enterValueAction.bind(null, companyId)} submit="Save as confirmed" label={`Enter ${slot.label}`} resetOnSuccess className="space-y-2 mt-2">
        <div className="flex gap-2 flex-wrap">
          <select name="metric" aria-label="Measured as" className="field text-sm" defaultValue={slot.current?.metric ?? def.metrics[0]}>
            {def.metrics.map((m) => (
              <option key={m} value={m}>
                {def.measuredAs[m]}
              </option>
            ))}
          </select>
          <input name="value" required aria-label="Figure" placeholder="e.g. $1.2M or 104%" className="field text-sm w-36" />
          <input name="period" aria-label="Period" placeholder="Period, e.g. Oct 2026" maxLength={40} className="field text-sm w-40" />
        </div>
        <input name="source" aria-label="Source" placeholder="Where it comes from, e.g. October board deck" maxLength={200} className="field text-sm w-full" />
      </ActionForm>
    </details>
  );
}

/**
 * Revenue, Revenue Growth and Retention. Each shows one confirmed value, what it actually measures,
 * its period and source; unconfirmed values wait under "to review" (never shown as equal to the
 * confirmed one). `detail` adds the definition, history, set-aside values and manual entry.
 */
export function PrimaryMetrics({ companyId, slots, detail = false }: { companyId: string; slots: PrimarySlot[]; detail?: boolean }) {
  return (
    <div className={`grid gap-4 ${detail ? "lg:grid-cols-3" : "md:grid-cols-3"}`}>
      {slots.map((s) => {
        const conflicts = s.toReview.filter((v) => v.relation === "conflicts").length;
        return (
          <section key={s.key} aria-label={s.label} className="rounded-xl border p-4 space-y-2" style={{ background: "var(--card)", borderColor: conflicts ? "var(--amber)" : "var(--border)" }}>
            <div className="label">{s.label}</div>
            {s.current ? (
              <>
                <div className="font-mono text-2xl font-semibold" style={fg}>{s.current.formatted}</div>
                <div className="text-sm" style={fg}>
                  {s.current.measuredAs}
                  {s.current.period ? ` · ${s.current.period}` : ""}
                </div>
                <div className="text-xs" style={muted}>
                  Confirmed {day(s.current.updatedAt)} · {s.current.source}
                </div>
              </>
            ) : (
              <>
                <div className="font-mono text-2xl font-semibold" style={muted}>—</div>
                <div className="text-xs" style={muted}>No confirmed value yet.</div>
              </>
            )}
            {detail && s.current && <p className="text-xs" style={muted}>{s.current.definition}</p>}

            {s.toReview.length > 0 && (
              <details open={detail && conflicts > 0}>
                <summary className="text-sm font-semibold cursor-pointer" style={{ color: conflicts ? "#92400E" : "var(--green)" }}>
                  {s.toReview.length} value{s.toReview.length === 1 ? "" : "s"} to review{conflicts ? ` · ${conflicts} differ${conflicts === 1 ? "s" : ""}` : ""}
                </summary>
                <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {s.toReview.map((v) => (
                    <ReviewRow key={v.id} companyId={companyId} v={v} />
                  ))}
                </ul>
              </details>
            )}

            {detail && (
              <>
                {s.history.length > 0 && (
                  <details>
                    <summary className="text-sm font-semibold cursor-pointer" style={muted}>History ({s.history.length})</summary>
                    <ul className="mt-1 space-y-1 text-xs" style={muted}>
                      {s.history.map((h) => (
                        <li key={h.id}>
                          <span className="font-mono" style={fg}>{h.formatted}</span> {h.measuredAs}
                          {h.period ? ` · ${h.period}` : ""} · confirmed {day(h.updatedAt)} · {h.source}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {s.dismissed.length > 0 && (
                  <details>
                    <summary className="text-sm cursor-pointer" style={muted}>Set aside ({s.dismissed.length})</summary>
                    <ul className="mt-1 space-y-1 text-xs" style={muted}>
                      {s.dismissed.map((h) => (
                        <li key={h.id}>
                          <span className="font-mono">{h.formatted}</span> {h.measuredAs}
                          {h.period ? ` · ${h.period}` : ""} · {h.source} · {day(h.createdAt)}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <EnterValue companyId={companyId} slot={s} />
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
