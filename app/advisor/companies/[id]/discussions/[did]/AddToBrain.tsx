"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Brain, Check, Loader2 } from "lucide-react";
import { BRAIN_TYPES, EXPERTISE, INTELLIGENCE_TYPES } from "@/lib/cro";
import { draftBrainAction, saveBrainAction } from "../actions";

export type BrainState = { id: string; status: string; title: string } | null;
export type BrainAccess = { cro: string; validates: boolean } | null;

const muted = { color: "var(--muted-foreground)" };
const STATUS: Record<string, string> = { validated: "in the CRO Brain", submitted: "submitted for review", draft: "a draft", rejected: "rejected in review", retired: "retired" };

type Draft = { type: string; title: string; content: string; expertise: string[]; tags: string };

/**
 * "Add to CRO Brain" under a Rally answer (Dec 17, 2026): Rally drafts an anonymised record from the
 * discussion so far, the advisor edits it, and it's saved under their CRO profile.
 */
export function AddToBrain({ companyId, discussionId, messageId, existing, access }: { companyId: string; discussionId: string; messageId: string; existing: BrainState; access: BrainAccess }) {
  const [saved, setSaved] = useState<BrainState>(existing);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafting, startDraft] = useTransition();
  const [saving, startSave] = useTransition();

  if (saved) {
    return (
      <p className="mt-2 text-xs" style={{ color: "var(--green)" }}>
        <Check size={14} className="inline -mt-0.5 mr-1" aria-hidden />
        Added: <Link href={`/advisor/intelligence/${saved.id}`} className="link">{saved.title}</Link> <span style={muted}>({STATUS[saved.status] ?? saved.status})</span>
      </p>
    );
  }

  if (!access) {
    return (
      <p className="mt-2 text-xs" style={muted} title="Adding to the CRO Brain needs a CRO profile linked to your login.">
        <Brain size={12} className="inline mr-1" aria-hidden /> Link a CRO profile to your login to add answers to the CRO Brain.
      </p>
    );
  }

  function start() {
    setError(null);
    startDraft(async () => {
      const r = await draftBrainAction(companyId, discussionId, messageId);
      if (r.ok) setDraft({ ...r.draft, tags: r.draft.tags.join(", ") });
      else setError(r.error);
    });
  }

  function save() {
    if (!draft) return;
    setError(null);
    startSave(async () => {
      const r = await saveBrainAction(companyId, discussionId, messageId, {
        type: draft.type,
        title: draft.title,
        content: draft.content,
        expertise: draft.expertise,
        tags: draft.tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      if (r.ok) {
        setSaved({ id: r.id, status: r.status, title: draft.title });
        setDraft(null);
      } else setError(r.error);
    });
  }

  if (!draft) {
    return (
      <div className="mt-2 flex items-center gap-3 flex-wrap">
        <button type="button" className="btn btn-ghost btn-sm" onClick={start} disabled={drafting} aria-label="Add to CRO Brain">
          {drafting ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Brain size={14} aria-hidden />} {drafting ? "Drafting a record…" : "Add to CRO Brain"}
        </button>
        {error && (
          <span role="alert" className="text-xs" style={{ color: "var(--red)" }}>
            {error}
          </span>
        )}
      </div>
    );
  }

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  return (
    <form
      aria-label="CRO Brain record"
      className="mt-3 rounded-xl border p-4 space-y-3"
      style={{ borderColor: "var(--green)", background: "var(--green-muted)" }}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--green)" }}>
        <Brain size={16} aria-hidden /> Add to the CRO Brain as {access.cro}
      </div>
      <p className="text-xs" style={muted}>
        Rally drafted this from the discussion, without the company&apos;s name. Check nothing identifies the company, then save.{" "}
        {access.validates ? "Saving validates it: Rally starts using it in answers for every founder." : "Another CRO or an admin validates it before Rally uses it."}
      </p>
      <label className="block text-xs font-semibold" style={muted}>
        Type
        <select value={draft.type} onChange={(e) => set({ type: e.target.value })} className="field w-full text-sm mt-1">
          {BRAIN_TYPES.map((t) => (
            <option key={t} value={t}>
              {INTELLIGENCE_TYPES[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-semibold" style={muted}>
        Title
        <input value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} required className="field w-full text-sm mt-1" />
      </label>
      <label className="block text-xs font-semibold" style={muted}>
        Guidance
        <textarea value={draft.content} onChange={(e) => set({ content: e.target.value })} rows={9} maxLength={8000} required className="field w-full text-sm mt-1" />
      </label>
      <fieldset>
        <legend className="text-xs font-semibold mb-1" style={muted}>
          Expertise
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {EXPERTISE.map((x) => {
            const on = draft.expertise.includes(x);
            return (
              <button
                key={x}
                type="button"
                aria-pressed={on}
                onClick={() => set({ expertise: on ? draft.expertise.filter((e) => e !== x) : [...draft.expertise, x].slice(0, 3) })}
                className="text-xs px-2 py-0.5 rounded-full border"
                style={on ? { background: "var(--green)", color: "#fff", borderColor: "var(--green)" } : { borderColor: "var(--border)", background: "var(--card)", ...muted }}
              >
                {x}
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className="block text-xs font-semibold" style={muted}>
        Tags (comma-separated)
        <input value={draft.tags} onChange={(e) => set({ tags: e.target.value })} maxLength={300} className="field w-full text-sm mt-1" />
      </label>
      {error && (
        <p role="alert" className="text-xs" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}
      <div className="flex gap-2 justify-end">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !draft.title.trim() || !draft.content.trim()}>
          {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Brain size={14} aria-hidden />} {access.validates ? "Save to CRO Brain" : "Submit to CRO Brain"}
        </button>
      </div>
    </form>
  );
}
