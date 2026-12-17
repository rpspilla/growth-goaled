"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

/** The portfolio overview's columns, left to right, with their default and smallest widths (px). */
const COLUMNS = [
  { key: "company", label: "Company", width: 190, min: 120 },
  { key: "website", label: "Website", width: 150, min: 90 },
  { key: "founded", label: "Founding Year", width: 115, min: 80 },
  { key: "stage", label: "Stage", width: 110, min: 80 },
  { key: "arr", label: "ARR", width: 95, min: 70 },
  { key: "growth", label: "YoY Growth", width: 105, min: 70 },
  { key: "funding", label: "Total Capital Raised", width: 160, min: 80 },
  { key: "engagement", label: "Engagement Type", width: 135, min: 90 },
  { key: "equity", label: "Equity", width: 130, min: 80 },
  { key: "retainer", label: "Monthly Retainer", width: 140, min: 80 },
  { key: "gp", label: "GP Contact", width: 140, min: 80 },
  { key: "next", label: "Next Step", width: 220, min: 120 },
] as const;

export type SortKey = (typeof COLUMNS)[number]["key"];
type SortValue = string | number | null;
/** One table row: its rendered cells and the value each column sorts on (null: empty, always last). */
export type PortfolioTableRow = { id: string; sort: Record<SortKey, SortValue>; node: ReactNode };
type Sort = { key: SortKey; dir: "asc" | "desc" } | null;
const SORT_KEY = "gg.portfolio.sort.v1";

function compare(a: SortValue, b: SortValue): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en", { sensitivity: "base", numeric: true });
}

const DEFAULTS = COLUMNS.map((c) => c.width);
const STORE_KEY = "gg.portfolio.columns.v4";
const GAP = 12;
const EXTRA = (COLUMNS.length - 1) * GAP + 16 + 48; // gaps, right padding, delete column

// Each column is at least its width and shares any extra screen width in proportion to it.
const template = (w: readonly number[]) => w.map((px) => `minmax(${px}px, ${px}fr)`).join(" ");

function stored(): number[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
    return Array.isArray(v) && v.length === COLUMNS.length && v.every((n) => typeof n === "number" && n > 0) ? v : null;
  } catch {
    return null;
  }
}

/**
 * The portfolio table: a header whose column edges can be dragged (or moved with the arrow keys) to
 * widen a column, and whose labels sort the rows. Every row lays out on `var(--pf-cols)`. Widths and
 * sort are kept in this browser; double-click an edge to reset that column.
 */
export function PortfolioTable({ rows, empty }: { rows: PortfolioTableRow[]; empty: ReactNode }) {
  const [widths, setWidths] = useState<number[]>(DEFAULTS);
  const [sort, setSort] = useState<Sort>(null);
  const drag = useRef<{ i: number; x: number; w: number } | null>(null);
  const cells = useRef<(HTMLDivElement | null)[]>([]);

  /** The widths as drawn (columns stretch to fill the screen), so a resize starts from what you see. */
  const measure = (): number[] => {
    const drawn = cells.current.map((el, i) => (el ? Math.round(el.getBoundingClientRect().width) : widths[i]!));
    setWidths(drawn);
    return drawn;
  };

  useEffect(() => {
    const s = stored();
    let saved: Sort = null;
    try {
      const v = JSON.parse(localStorage.getItem(SORT_KEY) ?? "null");
      if (v && COLUMNS.some((c) => c.key === v.key) && (v.dir === "asc" || v.dir === "desc")) saved = v;
    } catch {}
    // Read once after mount: the server renders the defaults.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (s) setWidths(s);
    if (saved) setSort(saved);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  /** Click: ascending, then descending, then back to the default order (needs attention first). */
  const cycle = (key: SortKey) => {
    const next: Sort = sort?.key !== key ? { key, dir: "asc" } : sort.dir === "asc" ? { key, dir: "desc" } : null;
    setSort(next);
    try {
      if (next) localStorage.setItem(SORT_KEY, JSON.stringify(next));
      else localStorage.removeItem(SORT_KEY);
    } catch {}
  };

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const sign = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((x, y) => {
      const a = x.sort[sort.key];
      const b = y.sort[sort.key];
      if (a == null || a === "") return b == null || b === "" ? 0 : 1;
      if (b == null || b === "") return -1;
      return sign * compare(a, b) || compare(x.sort.company, y.sort.company);
    });
  }, [rows, sort]);

  const set = (i: number, px: number) =>
    setWidths((prev) => {
      // (prev holds the measured widths once a resize has started.)
      const next = [...prev];
      next[i] = Math.max(COLUMNS[i]!.min, Math.min(1600, Math.round(px)));
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

  const onDown = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { i, x: e.clientX, w: measure()[i]! };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) set(d.i, d.w + e.clientX - d.x);
  };
  const onUp = () => {
    drag.current = null;
  };
  const onKey = (i: number) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      set(i, measure()[i]! + (e.key === "ArrowRight" ? 20 : -20));
    }
  };

  const total = widths.reduce((a, b) => a + b, 0) + EXTRA;
  const style = { "--pf-cols": template(widths), minWidth: total } as CSSProperties;

  return (
    <div style={style}>
      <div className="flex items-center border-b label" style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--muted-foreground)" }}>
        <div role="group" aria-label="Portfolio columns" className="flex-1 grid gap-3 pr-4" style={{ gridTemplateColumns: "var(--pf-cols)" }}>
          {COLUMNS.map((c, i) => (
            <div
              key={c.label}
              ref={(el) => {
                cells.current[i] = el;
              }}
              className={`relative py-3 flex items-center min-w-0 ${i === 0 ? "sticky left-0 z-20 pl-5" : ""}`}
              style={i === 0 ? { background: "var(--muted)", boxShadow: "1px 0 0 var(--border)" } : undefined}
            >
              <button
                type="button"
                onClick={() => cycle(c.key)}
                aria-label={`Sort by ${c.label}${sort?.key === c.key ? (sort.dir === "asc" ? ", sorted ascending" : ", sorted descending") : ""}`}
                title={`Sort by ${c.label}`}
                className="flex items-center gap-1 min-w-0 text-left hover:text-[var(--foreground)] focus:outline-none focus-visible:underline"
                style={sort?.key === c.key ? { color: "var(--foreground)" } : undefined}
              >
                <span className="truncate">{c.label}</span>
                <span aria-hidden className="shrink-0 text-[10px]" style={{ opacity: sort?.key === c.key ? 1 : 0.35 }}>
                  {sort?.key === c.key ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}
                </span>
              </button>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize ${c.label} column`}
                aria-valuenow={widths[i]}
                aria-valuemin={c.min}
                aria-valuemax={1600}
                tabIndex={0}
                title="Drag to resize · double-click to reset"
                onPointerDown={onDown(i)}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
                onDoubleClick={() => set(i, DEFAULTS[i]!)}
                onKeyDown={onKey(i)}
                className="group absolute top-0 bottom-0 -right-[9px] w-[12px] z-30 flex justify-center cursor-col-resize touch-none select-none focus:outline-none"
              >
                <span className="w-[2px] h-full transition-colors group-hover:bg-[var(--green)] group-focus-visible:bg-[var(--green)] group-active:bg-[var(--green)]" style={{ background: "var(--border)" }} />
              </div>
            </div>
          ))}
        </div>
        <div className="w-12 shrink-0" aria-hidden />
      </div>
      {rows.length === 0 ? empty : sorted.map((r) => <div key={r.id}>{r.node}</div>)}
    </div>
  );
}
