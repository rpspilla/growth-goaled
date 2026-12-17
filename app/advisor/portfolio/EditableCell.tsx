"use client";

import { useRef, useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { savePortfolioFieldAction } from "./actions";
import type { PortfolioField } from "@/lib/portfolio-fields";

type Option = { value: string; label: string };

/**
 * One inline-editable cell on the portfolio overview. Click (or Enter) to edit; Enter or leaving the
 * field saves, Escape cancels. Selects save as soon as an option is picked.
 */
export function EditableCell({
  companyId,
  field,
  label,
  display,
  raw,
  options,
  placeholder,
  mono,
  multiline,
  readOnly,
  href,
}: {
  companyId: string;
  field: PortfolioField;
  /** The column name, for screen readers. */
  label: string;
  /** What the cell shows (null: empty). */
  display: string | null;
  /** The value the editor starts with. */
  raw: string;
  /** A select instead of a text box. */
  options?: readonly Option[];
  placeholder?: string;
  mono?: boolean;
  multiline?: boolean;
  readOnly?: boolean;
  /** Shows an "open" link beside the value (the website). */
  href?: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cancelled = useRef(false);

  const save = (value: string) => {
    if (value.trim() === raw.trim()) {
      setEditing(false);
      setError(null);
      return;
    }
    start(async () => {
      const r = await savePortfolioFieldAction(companyId, field, value);
      if (r.ok) {
        setEditing(false);
        setError(null);
      } else {
        setError(r.error);
      }
    });
  };

  const text = display;
  const valueClass = `text-sm ${mono ? "font-mono" : ""}`;

  const open = href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${text ?? label} in a new tab`} title={`Open ${text ?? ""}`} className="shrink-0 p-1 rounded hover:bg-[var(--muted)]" style={{ color: "var(--muted-foreground)" }}>
      <ExternalLink size={13} aria-hidden />
    </a>
  ) : null;

  if (readOnly) {
    return (
      <div className="flex items-center gap-0.5 min-w-0">
        <div className={`${valueClass} truncate`} style={{ color: text ? "var(--foreground)" : "var(--muted-foreground)" }}>{text ?? "—"}</div>
        {open}
      </div>
    );
  }


  if (!editing && open) {
    return (
      <div className="flex items-center gap-0.5 min-w-0">
        <button
          type="button"
          onClick={() => {
            cancelled.current = false;
            setEditing(true);
          }}
          aria-label={`Edit ${label}${text ? `: ${text}` : ""}`}
          title={text ?? undefined}
          className={`${valueClass} min-w-0 flex-1 truncate text-left rounded px-1.5 py-1 -mx-1.5 hover:bg-[var(--muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--green)]`}
          style={{ color: "var(--foreground)", opacity: pending ? 0.6 : 1 }}
        >
          {text}
        </button>
        {open}
      </div>
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          cancelled.current = false;
          setEditing(true);
        }}
        aria-label={`Edit ${label}${text ? `: ${text}` : ""}`}
        title={text ?? undefined}
        className={`${valueClass} group w-full text-left rounded px-1.5 py-1 -mx-1.5 hover:bg-[var(--muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--green)] ${multiline ? "line-clamp-2" : "truncate"}`}
        style={{ color: text ? "var(--foreground)" : "var(--muted-foreground)", opacity: pending ? 0.6 : 1 }}
      >
        {text ?? <span className="opacity-60 group-hover:opacity-100">—</span>}
      </button>
    );
  }

  const common = {
    autoFocus: true,
    disabled: pending,
    "aria-label": label,
    "aria-invalid": error ? true : undefined,
    className: `field w-full text-sm py-1 px-1.5 ${mono ? "font-mono" : ""}`,
  };

  return (
    <div className="w-full">
      {options ? (
        <select
          {...common}
          defaultValue={raw}
          onChange={(e) => save(e.target.value)}
          onBlur={() => !pending && !error && setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setEditing(false);
              setError(null);
            }
          }}
        >
          <option value="">—</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type="text"
          defaultValue={raw}
          placeholder={placeholder}
          onBlur={(e) => {
            if (!cancelled.current) save(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save(e.currentTarget.value);
            } else if (e.key === "Escape") {
              cancelled.current = true;
              setEditing(false);
              setError(null);
            }
          }}
        />
      )}
      {pending && <div className="text-xs mt-0.5" style={{ color: "var(--muted-foreground)" }}>Saving…</div>}
      {error && (
        <div role="alert" className="text-xs mt-0.5" style={{ color: "var(--red)" }}>{error}</div>
      )}
    </div>
  );
}
