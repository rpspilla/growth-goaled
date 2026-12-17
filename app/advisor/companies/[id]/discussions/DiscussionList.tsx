"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { FileText, Loader2, Trash2 } from "lucide-react";
import { deleteDiscussionsAction } from "./actions";

type Item = { id: string; title: string; updatedAt: string };

const muted = { color: "var(--muted-foreground)" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * The advisor's Strategize discussions on the Rally page (Dec 17, 2026): open one, delete one, or
 * select several and delete them together. Advisor-only; founders never saw these.
 */
export function DiscussionList({ companyId, items }: { companyId: string; items: Item[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const base = `/advisor/companies/${companyId}/discussions`;
  const visible = items;

  function remove(ids: string[]) {
    const names = ids.length === 1 ? `"${items.find((i) => i.id === ids[0])?.title ?? "this discussion"}"` : `${ids.length} discussions`;
    if (!confirm(`Delete ${names}, with everything dropped into and built from ${ids.length === 1 ? "it" : "them"}? This can't be undone.`)) return;
    setError(null);
    start(async () => {
      const r = await deleteDiscussionsAction(companyId, ids);
      if (r.ok) setSelected(new Set());
      else setError(r.error);
    });
  }

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const chosen = visible.filter((i) => selected.has(i.id)).map((i) => i.id);
  const all = chosen.length === visible.length && visible.length > 0;

  return (
    <div className="space-y-2">
      {visible.length > 1 && (
        <div className="flex items-center gap-3 text-xs px-1" style={muted}>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={all} onChange={() => setSelected(all ? new Set() : new Set(visible.map((i) => i.id)))} aria-label="Select all discussions" />
            Select all
          </label>
          {chosen.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ color: "var(--red)" }} onClick={() => remove(chosen)} disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Trash2 size={14} aria-hidden />} Delete {chosen.length} selected
            </button>
          )}
        </div>
      )}
      <ol aria-label="Advisor discussions" className="surface divide-y" style={{ borderColor: "var(--border)" }}>
        {visible.map((d) => (
          <li key={d.id} className="p-4 flex gap-3 items-center" style={{ borderColor: "var(--border)" }}>
            {visible.length > 1 && <input type="checkbox" checked={selected.has(d.id)} onChange={() => toggle(d.id)} aria-label={`Select ${d.title}`} />}
            <FileText size={16} className="shrink-0" style={muted} aria-hidden />
            <Link href={`${base}/${d.id}`} className="font-semibold link flex-1 min-w-0 truncate">
              {d.title}
            </Link>
            <span className="text-xs shrink-0" style={muted}>{day(d.updatedAt)}</span>
            <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => remove([d.id])} disabled={busy} aria-label={`Delete ${d.title}`}>
              <Trash2 size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-xs" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
