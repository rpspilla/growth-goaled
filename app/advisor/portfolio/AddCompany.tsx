"use client";

import { useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { STAGE_OPTIONS } from "@/lib/portfolio-fields";
import { addCompanyAction } from "./actions";

/** Add a portfolio company by hand: name, and website and stage if known. No founder email needed. */
export function AddCompany() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!open) {
    return (
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden /> Add company
      </button>
    );
  }
  return (
    <form
      aria-label="Add a company"
      className="surface p-4 flex flex-wrap items-end gap-3 w-full"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const form = e.currentTarget;
        setError(null);
        start(async () => {
          const r = await addCompanyAction({ name: String(f.get("name") ?? ""), website: String(f.get("website") ?? ""), stage: String(f.get("stage") ?? "") });
          if (r.ok) {
            form.reset();
            setOpen(false);
          } else setError(r.error);
        });
      }}
    >
      <label className="text-xs font-semibold flex-1 min-w-48" style={{ color: "var(--muted-foreground)" }}>
        Company name
        <input name="name" required maxLength={120} autoFocus className="field w-full text-sm mt-1" />
      </label>
      <label className="text-xs font-semibold flex-1 min-w-48" style={{ color: "var(--muted-foreground)" }}>
        Website (optional)
        <input name="website" maxLength={300} placeholder="acme.com" className="field w-full text-sm mt-1" />
      </label>
      <label className="text-xs font-semibold w-40" style={{ color: "var(--muted-foreground)" }}>
        Stage (optional)
        <select name="stage" defaultValue="" className="field w-full text-sm mt-1">
          <option value="">—</option>
          {STAGE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} aria-label="Cancel adding a company">
          <X size={16} aria-hidden />
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? "Adding…" : "Add to portfolio"}
        </button>
      </div>
      {error && (
        <p role="alert" className="w-full text-xs" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}
      <p className="w-full text-xs" style={{ color: "var(--muted-foreground)" }}>
        It goes straight into your portfolio. Invite the founder whenever you&apos;re ready; everything else can be filled in from the table.
      </p>
    </form>
  );
}
