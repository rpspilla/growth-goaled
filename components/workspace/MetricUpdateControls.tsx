"use client";

import { useActionState, useState } from "react";

type Result = { ok: true } | { ok: false; error: string };

/**
 * Confirm, edit or dismiss one value: a metric update heard in an interaction, or an unconfirmed
 * value from a file. Edit opens the figure and its period before confirming.
 */
export function MetricUpdateControls({ action, value, period, label }: { action: (prev: Result | null, form: FormData) => Promise<Result>; value: string; period: string | null; label: string }) {
  const [state, run, pending] = useActionState(action, null);
  const [editing, setEditing] = useState(false);
  return (
    <form action={run} aria-label={label} className="space-y-2">
      {editing && (
        <div className="flex gap-2 flex-wrap items-end">
          <label className="text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
            Figure
            <input name="value" defaultValue={value} required className="field mt-1 text-sm w-36 block" />
          </label>
          <label className="text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
            Period
            <input name="period" defaultValue={period ?? ""} placeholder="e.g. Oct 2026" maxLength={40} className="field mt-1 text-sm w-36 block" />
          </label>
        </div>
      )}
      <div className="flex items-center gap-3 flex-wrap">
        <button type="submit" name="decision" value="confirm" disabled={pending} className="btn btn-primary btn-sm py-1">
          {editing ? "Save and confirm" : "Confirm"}
        </button>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="text-sm font-semibold" style={{ color: "var(--muted-foreground)" }}>
            Edit
          </button>
        )}
        <button type="submit" name="decision" value="dismiss" disabled={pending} formNoValidate className="text-sm font-semibold disabled:opacity-60" style={{ color: "var(--muted-foreground)" }}>
          Dismiss
        </button>
        {state && !state.ok && (
          <span role="alert" className="text-sm" style={{ color: "var(--red)" }}>
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
