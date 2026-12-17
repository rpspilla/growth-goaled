"use client";

import { useRef, useState, useTransition } from "react";
import { upload } from "@vercel/blob/client";
import { Download, FileText, Loader2, Pencil, Star, Trash2, Upload, X } from "lucide-react";
import { RESOURCE_ACCEPT, RESOURCE_CATEGORIES, RESOURCE_PREFIX, opensInline, resourceContentType, resourceFileProblem, titleFromFilename, type ResourceCategory } from "@/lib/resources";
import { addResourceAction, removeResourceAction, setStandardAction, updateResourceAction } from "./actions";

export type ResourceItem = {
  id: string;
  category: ResourceCategory;
  title: string;
  description: string | null;
  filename: string;
  mime: string;
  size: number;
  isStandard: boolean;
  uploader: string | null;
  updatedAt: string;
  canRemove: boolean;
};

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const red = { color: "var(--red)" };
const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const CATS = Object.entries(RESOURCE_CATEGORIES) as [ResourceCategory, (typeof RESOURCE_CATEGORIES)[ResourceCategory]][];

/** Add files to the library: category, optional name and note, and whether it becomes the standard. */
export function ResourceUpload() {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ResourceCategory>("proposal");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [standard, setStandard] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!files.length) return setError("Choose a file.");
    setError(null);
    setBusy(true);
    for (const [i, file] of files.entries()) {
      const mime = resourceContentType(file.name, file.type);
      const problem = resourceFileProblem(file.name, mime, file.size);
      if (problem) {
        setError(`${file.name}: ${problem}`);
        continue;
      }
      setStatus(`Uploading ${file.name}…`);
      try {
        const blob = await upload(`${RESOURCE_PREFIX}${file.name}`, file, { access: "private", handleUploadUrl: "/api/blob/upload", contentType: mime, multipart: file.size > 10 * 1024 * 1024 });
        const r = await addResourceAction({ pathname: blob.pathname, filename: file.name, category, title: files.length === 1 ? title : undefined, description: description || undefined, standard: standard && i === 0 });
        if (!r.ok) setError(`${file.name}: ${r.error}`);
      } catch {
        setError(`${file.name}: the upload failed. Try again.`);
      }
    }
    setBusy(false);
    setStatus(null);
    setFiles([]);
    setTitle("");
    setDescription("");
    setStandard(false);
    if (input.current) input.current.value = "";
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        <Upload size={16} aria-hidden /> Add files
      </button>
    );
  }
  return (
    <form onSubmit={submit} aria-label="Add to the resource library" className="surface p-4 space-y-3 w-full md:w-[28rem]">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold" style={fg}>Add to the library</h2>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1" style={muted}>
          <X size={16} aria-hidden />
        </button>
      </div>
      <label className="block text-xs font-semibold" style={muted}>
        Category
        <select value={category} onChange={(e) => setCategory(e.target.value as ResourceCategory)} className="field w-full text-sm mt-1">
          {CATS.map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-semibold" style={muted}>
        Files
        <input ref={input} type="file" multiple accept={RESOURCE_ACCEPT} onChange={(e) => setFiles([...(e.target.files ?? [])])} className="block w-full text-sm mt-1" aria-label="Files to add" />
      </label>
      {files.length <= 1 && (
        <label className="block text-xs font-semibold" style={muted}>
          Name
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder={files[0] ? titleFromFilename(files[0].name) : "Defaults to the file name"} className="field w-full text-sm mt-1" />
        </label>
      )}
      <label className="block text-xs font-semibold" style={muted}>
        Note (optional)
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="When to use it" className="field w-full text-sm mt-1" />
      </label>
      <label className="flex items-center gap-2 text-sm" style={fg}>
        <input type="checkbox" checked={standard} onChange={(e) => setStandard(e.target.checked)} /> Make it the standard {RESOURCE_CATEGORIES[category].one}
      </label>
      {status && (
        <p role="status" className="text-xs flex items-center gap-1.5" style={muted}>
          <Loader2 size={12} className="animate-spin" aria-hidden /> {status}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs" style={red}>
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !files.length}>
          {busy ? "Adding…" : "Add to library"}
        </button>
      </div>
    </form>
  );
}

/** One category's files, with open, rename, make standard and remove. */
export function ResourceList({ category, items }: { category: ResourceCategory; items: ResourceItem[] }) {
  if (!items.length) {
    return (
      <div className="surface p-4 text-sm" style={muted}>
        Nothing here yet.
      </div>
    );
  }
  return (
    <ul aria-label={RESOURCE_CATEGORIES[category].label} className="surface divide-y" style={{ borderColor: "var(--border)" }}>
      {items.map((r) => (
        <Row key={r.id} r={r} />
      ))}
    </ul>
  );
}

function Row({ r }: { r: ResourceItem }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) setError(res.error ?? "That didn't work.");
      else setEditing(false);
    });

  if (editing) {
    return (
      <li className="p-4" style={{ borderColor: "var(--border)" }}>
        <form
          className="grid md:grid-cols-[1fr_1fr_10rem_auto] gap-2 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run(() => updateResourceAction(r.id, { title: String(f.get("title")), description: String(f.get("description")), category: String(f.get("category")) }));
          }}
        >
          <input name="title" defaultValue={r.title} maxLength={160} aria-label="Name" className="field text-sm" required />
          <input name="description" defaultValue={r.description ?? ""} maxLength={1000} aria-label="Note" placeholder="When to use it" className="field text-sm" />
          <select name="category" defaultValue={r.category} aria-label="Category" className="field text-sm">
            {CATS.map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
              Save
            </button>
          </div>
        </form>
        {error && <p role="alert" className="text-xs mt-1" style={red}>{error}</p>}
      </li>
    );
  }

  return (
    <li className="p-4 flex items-start gap-3" style={{ borderColor: "var(--border)" }}>
      <FileText size={18} className="shrink-0 mt-0.5" style={muted} aria-hidden />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <a href={`/api/resources/${r.id}`} target={opensInline(r.mime) ? "_blank" : undefined} rel="noopener noreferrer" className="font-semibold link">
            {r.title}
          </a>
          {r.isStandard && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1" style={{ background: "var(--green-muted)", color: "var(--green)" }}>
              <Star size={11} aria-hidden /> Standard
            </span>
          )}
        </div>
        {r.description && <p className="text-sm" style={fg}>{r.description}</p>}
        <p className="text-xs" style={muted}>
          {r.filename} · {mb(r.size)} · {r.uploader ? `${r.uploader}, ` : ""}
          {day(r.updatedAt)}
        </p>
        {error && <p role="alert" className="text-xs mt-1" style={red}>{error}</p>}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => setStandardAction(r.id, !r.isStandard))} aria-label={r.isStandard ? `Unmark ${r.title} as standard` : `Make ${r.title} the standard`}>
          <Star size={14} aria-hidden /> {r.isStandard ? "Unmark" : "Make standard"}
        </button>
        <a href={`/api/resources/${r.id}`} download className="btn btn-ghost btn-sm" aria-label={`Download ${r.title}`}>
          <Download size={14} aria-hidden />
        </a>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${r.title}`}>
          <Pencil size={14} aria-hidden />
        </button>
        {r.canRemove && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            aria-label={`Remove ${r.title}`}
            onClick={() => {
              if (confirm(`Remove "${r.title}" from the library?`)) run(() => removeResourceAction(r.id));
            }}
          >
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Trash2 size={14} aria-hidden />}
          </button>
        )}
      </div>
    </li>
  );
}
