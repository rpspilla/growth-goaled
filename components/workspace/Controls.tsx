"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/advisor/ActionForm";

type Result = { ok: true } | { ok: false; error: string };

/** Refreshes the page every few seconds while something is being processed in the background. */
export function AutoRefresh({ active, ms = 4000 }: { active: boolean; ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), ms);
    return () => clearInterval(t);
  }, [active, ms, router]);
  return null;
}

/** A row of small buttons, each running a server action that answers { ok } (errors shown inline). */
export function ActionButtons({ buttons, label }: { buttons: { text: string; run: () => Promise<Result>; tone?: "primary" | "quiet" | "danger"; aria?: string }[]; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-3 flex-wrap" role="group" aria-label={label}>
      {buttons.map((b) => (
        <button
          key={b.text}
          type="button"
          disabled={pending}
          aria-label={b.aria}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await b.run();
              if (!r.ok) setError(r.error);
            })
          }
          className={b.tone === "primary" ? "btn btn-primary btn-sm py-1" : "text-sm font-semibold disabled:opacity-60"}
          style={b.tone === "primary" ? undefined : { color: b.tone === "danger" ? "var(--red)" : "var(--muted-foreground)" }}
        >
          {b.text}
        </button>
      ))}
      {error && (
        <span role="alert" className="text-sm" style={{ color: "var(--red)" }}>
          {error}
        </span>
      )}
    </span>
  );
}

/** Text the advisor can correct in place: shows the text with an Edit link; saving calls the action. */
export function EditableText({ text, save, label, multiline = false, className = "" }: { text: string; save: (t: string) => Promise<Result>; label: string; multiline?: boolean; className?: string }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(text);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!editing)
    return (
      <span className={className}>
        {text}{" "}
        <button type="button" onClick={() => (setValue(text), setEditing(true))} className="text-xs font-semibold align-baseline" style={{ color: "var(--muted-foreground)" }} aria-label={`Edit: ${label}`}>
          Edit
        </button>
      </span>
    );
  const Field = multiline ? "textarea" : "input";
  return (
    <span className="block space-y-1">
      <Field value={value} onChange={(e) => setValue(e.target.value)} aria-label={label} className="field w-full text-sm" {...(multiline ? { rows: 3 } : {})} />
      <span className="flex items-center gap-3">
        <button
          type="button"
          disabled={pending}
          className="btn btn-primary btn-sm py-1"
          onClick={() =>
            start(async () => {
              const r = await save(value);
              if (r.ok) setEditing(false);
              else setError(r.error);
            })
          }
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className="text-sm" style={{ color: "var(--muted-foreground)" }} onClick={() => setEditing(false)}>
          Cancel
        </button>
        {error && (
          <span role="alert" className="text-sm" style={{ color: "var(--red)" }}>
            {error}
          </span>
        )}
      </span>
    </span>
  );
}

export type ProjectOption = { id: string; name: string };

/**
 * "Add to Growth Plan": turns a brief item into a commitment without retyping it. Prefilled with the
 * item's words, owner and due date; the advisor picks an open project or names a new one.
 */
export function AddToPlan({
  action,
  title,
  owner,
  dueOn,
  measure = "",
  projects,
  newProjectName,
  owners,
  compact = false,
  trigger = "Add to Growth Plan",
}: {
  action: (prev: Result | null, form: FormData) => Promise<Result>;
  title: string;
  owner: string;
  dueOn: string | null;
  measure?: string;
  projects: ProjectOption[];
  newProjectName: string;
  /** Suggested owners (the advisor, the founder…); any name can be typed. */
  owners: string[];
  compact?: boolean;
  /** The link that opens the form. */
  trigger?: string;
}) {
  const [project, setProject] = useState(projects[0]?.id ?? "new");
  const listId = useId();
  return (
    <details className="group">
      <summary className={`cursor-pointer list-none text-sm font-semibold ${compact ? "" : "inline-block"}`} style={{ color: "var(--green)" }}>
        {trigger}
      </summary>
      <div className="mt-2 rounded-lg border p-3" style={{ borderColor: "var(--border)", background: "var(--background)" }}>
        <ActionForm action={action} submit="Add to Growth Plan" label="Add to Growth Plan" className="space-y-2">
          <label className="block text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
            Action
            <input name="title" defaultValue={title} required maxLength={300} className="field w-full mt-1 text-sm" />
          </label>
          <div className="grid sm:grid-cols-3 gap-2">
            <label className="block text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
              Owner
              <input name="owner" defaultValue={owner} required maxLength={80} list={listId} className="field w-full mt-1 text-sm" />
              <datalist id={listId}>
                {owners.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </label>
            <label className="block text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
              Due
              <input type="date" name="dueOn" defaultValue={dueOn ?? ""} className="field w-full mt-1 text-sm" />
            </label>
            <label className="block text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
              Project
              <select name="project" value={project} onChange={(e) => setProject(e.target.value)} className="field w-full mt-1 text-sm">
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="new">New project…</option>
              </select>
            </label>
          </div>
          {project === "new" && (
            <label className="block text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
              New project name
              <input name="projectName" defaultValue={newProjectName} required maxLength={120} className="field w-full mt-1 text-sm" />
            </label>
          )}
          <label className="block text-xs font-semibold" style={{ color: "var(--muted-foreground)" }}>
            How you&apos;ll know it worked (optional)
            <input name="measure" defaultValue={measure} maxLength={300} className="field w-full mt-1 text-sm" />
          </label>
        </ActionForm>
      </div>
    </details>
  );
}
