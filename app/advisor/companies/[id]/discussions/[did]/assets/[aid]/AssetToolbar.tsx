"use client";

import { useState, useTransition } from "react";
import { Loader2, Printer, Trash2, Wand2 } from "lucide-react";
import { EditableText } from "@/components/assets/EditableText";
import { deleteAssetAction, editAssetTextAction, reviseAssetAction } from "../../../actions";

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };

/** Title, Save as PDF (the browser's print to PDF, page size set by the asset), revise and delete. */
export function AssetToolbar({ companyId, discussionId, assetId, title, kind, version, pages, slides, revisions, share }: { companyId: string; discussionId: string; assetId: string; title: string; kind: string; version: number; pages: number; slides: boolean; revisions: string[]; share?: React.ReactNode }) {
  const [change, setChange] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revising, start] = useTransition();

  function revise(e: React.FormEvent) {
    e.preventDefault();
    if (!change.trim()) return;
    setError(null);
    start(async () => {
      const r = await reviseAssetAction(companyId, discussionId, assetId, change);
      if (r.ok) setChange("");
      else setError(r.error);
    });
  }

  return (
    <div className="print:hidden space-y-3 max-w-5xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl" style={fg} title="Click to rename">
            <EditableText
              value={title}
              label="Asset title"
              multiline={false}
              required
              onSave={(next) => {
                setError(null);
                void editAssetTextAction(companyId, discussionId, assetId, ["title"], next).then((r) => !r.ok && setError(r.error));
              }}
            />
          </h1>
          <p className="text-xs mt-1" style={muted}>
            {kind} · {pages} {slides ? (pages === 1 ? "slide" : "slides") : pages === 1 ? "page" : "pages"}
            {version > 1 ? ` · version ${version}` : ""} · only advisors see this until you share it
          </p>
        </div>
        <div className="flex gap-2">
          {share}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> Save as PDF
          </button>
          <form
            action={deleteAssetAction.bind(null, companyId, discussionId, assetId)}
            onSubmit={(e) => {
              if (!confirm(`Delete "${title}"? This can't be undone.`)) e.preventDefault();
            }}
          >
            <button type="submit" className="btn btn-ghost btn-sm" aria-label="Delete asset">
              <Trash2 size={16} aria-hidden />
            </button>
          </form>
        </div>
      </div>
      <form onSubmit={revise} className="flex gap-2 items-start">
        <textarea
          value={change}
          onChange={(e) => setChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          rows={2}
          maxLength={4000}
          aria-label="What to change"
          placeholder="For bigger changes, ask Rally: e.g. add a page on hiring, cut it to one page, make it about retention…"
          className="field flex-1 text-sm"
        />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={revising || !change.trim()}>
          {revising ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Wand2 size={14} aria-hidden />} {revising ? "Revising…" : "Revise with Rally"}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}
      {revisions.length > 0 && (
        <details className="text-xs" style={muted}>
          <summary className="cursor-pointer">Changes so far ({revisions.length})</summary>
          <ol className="list-decimal pl-5 mt-1 space-y-0.5">
            {revisions.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
