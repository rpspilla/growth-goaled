"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Trash2 } from "lucide-react";

type Result = { ok: true; filesDeleted: number } | { ok: false; error: string };

/** Trash button for a portfolio row. Opens a confirm dialog where the company's name must be typed. */
export function DeleteCompany({ name, remove }: { name: string; remove: (confirmName: string) => Promise<Result> }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const matches = typed.trim() === name.trim();

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !pending && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function close() {
    setOpen(false);
    setTyped("");
    setError(null);
  }

  function submit() {
    if (!matches || pending) return;
    run(async () => {
      setError(null);
      const r = await remove(typed);
      if (r.ok) {
        close();
        router.refresh();
      } else setError(r.error);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Delete ${name}`}
        title="Delete company"
        className="p-1.5 rounded-md hover:opacity-70"
        style={{ color: "var(--muted-foreground)" }}
      >
        <Trash2 size={15} />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(13, 27, 42, 0.45)" }} onClick={() => !pending && close()}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-company-title"
            className="w-full max-w-md rounded-xl border p-5 space-y-3"
            style={{ background: "var(--card)", borderColor: "var(--border)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-company-title" className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>
              Delete {name}?
            </h2>
            <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>
              This permanently deletes the company and everything in it: profile, documents and files, data, plans, conversations and calls. Founders keep their accounts but lose access to this company. This can&apos;t be undone.
            </p>
            <label className="block text-sm space-y-1">
              <span style={{ color: "var(--foreground)" }}>
                Type <span className="font-semibold">{name}</span> to confirm
              </span>
              <input
                ref={input}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                className="w-full rounded-md border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                autoComplete="off"
                aria-label="Company name"
              />
            </label>
            {error && (
              <p role="alert" className="text-sm" style={{ color: "var(--red)" }}>
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn btn-secondary text-sm" onClick={close} disabled={pending}>
                Cancel
              </button>
              <button
                type="button"
                className="btn text-sm"
                disabled={!matches || pending}
                onClick={submit}
                style={{ background: "var(--red)", color: "#fff", opacity: !matches || pending ? 0.5 : 1 }}
              >
                {pending ? "Deleting…" : "Delete company"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
