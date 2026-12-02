"use client";

import Link from "next/link";
import { FileArchive, Rss } from "lucide-react";
import { useRef, useState } from "react";
import { distinctTitles, postsFromExport, postsToImport, publicationOrigin, SubstackError, type SubstackPost } from "@/lib/substack";
import type { BatchResult, PostOutcome } from "@/lib/data/substack-import";

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const BATCH = 3;
const VALIDATE_CHUNK = 20;

type Loaded = { posts: SubstackPost[]; toImport: SubstackPost[]; already: number; tooShort: number; from: string };

/**
 * Import a CRO's Substack posts into the intelligence library: from Substack's export (.zip, every post)
 * or the publication's feed (recent posts). Posts go to the server a few at a time; each becomes the
 * records extracted from it, submitted for review, and can be validated in one go at the end.
 */
export function SubstackImport({
  cros,
  lockedCroId,
  canValidate,
  importedAction,
  feedAction,
  batchAction,
  validateAction,
}: {
  cros: { id: string; name: string }[];
  /** A CRO importing their own posts. */
  lockedCroId: string | null;
  canValidate: boolean;
  importedAction: (croId: string) => Promise<string[] | null>;
  feedAction: (address: string) => Promise<{ ok: true; origin: string; posts: SubstackPost[] } | { ok: false; error: string }>;
  batchAction: (croId: string, posts: SubstackPost[]) => Promise<BatchResult>;
  validateAction: (ids: string[]) => Promise<{ validated: number; refused: number }>;
}) {
  const [croId, setCroId] = useState(lockedCroId ?? "");
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState<"zip" | "feed" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [outcomes, setOutcomes] = useState<PostOutcome[]>([]);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const stop = useRef(false);
  const [validating, setValidating] = useState(false);
  const [validated, setValidated] = useState<{ validated: number; refused: number } | null>(null);
  const zipInput = useRef<HTMLInputElement>(null);

  const cro = cros.find((c) => c.id === croId);

  async function prepare(posts: SubstackPost[], from: string) {
    const keys = await importedAction(croId);
    if (!keys) return setError("You can't import posts for that CRO.");
    const { toImport, already, tooShort } = postsToImport(distinctTitles(posts), new Set(keys));
    setLoaded({ posts, toImport, already, tooShort, from });
    setOutcomes([]);
    setFinished(false);
    setValidated(null);
  }

  async function readZip(file: File) {
    setError(null);
    if (!croId) return setError("Choose whose posts these are first.");
    if (!/\.zip$/i.test(file.name)) return setError("Upload the .zip file Substack gave you (Settings → Exports).");
    setLoading("zip");
    try {
      const { unzipSync, strFromU8 } = await import("fflate");
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /(^|\/)posts\.csv$/i.test(f.name) || /(^|\/)posts\/[^/]+\.html$/i.test(f.name) });
      const files: Record<string, string> = {};
      for (const [path, bytes] of Object.entries(entries)) files[path] = strFromU8(bytes);
      const posts = postsFromExport(files, publicationOrigin(address));
      if (!posts.length) return setError("That export has no published posts.");
      await prepare(posts, file.name);
    } catch (err) {
      setError(err instanceof SubstackError ? err.message : "That file couldn't be read. Upload the .zip exactly as Substack gave it to you.");
    } finally {
      setLoading(null);
      if (zipInput.current) zipInput.current.value = "";
    }
  }

  async function readFeed() {
    setError(null);
    if (!croId) return setError("Choose whose posts these are first.");
    setLoading("feed");
    try {
      const r = await feedAction(address);
      if (!r.ok) return setError(r.error);
      if (!r.posts.length) return setError("That feed has no posts.");
      await prepare(r.posts, r.origin.replace("https://", ""));
    } catch {
      setError("The feed couldn't be read. Try again.");
    } finally {
      setLoading(null);
    }
  }

  async function run() {
    if (!loaded) return;
    stop.current = false;
    setRunning(true);
    setError(null);
    const done = new Set(outcomes.filter((o) => o.status !== "failed").map((o) => o.key));
    const queue = loaded.toImport.filter((p) => !done.has(p.key));
    let all = outcomes.filter((o) => o.status !== "failed");
    for (let i = 0; i < queue.length && !stop.current; i += BATCH) {
      const batch = queue.slice(i, i + BATCH);
      let r: BatchResult;
      try {
        r = await batchAction(croId, batch);
      } catch {
        r = { ok: true, outcomes: batch.map((p) => ({ key: p.key, title: p.title, status: "failed", records: 0, recordIds: [] })) };
      }
      if (!r.ok) {
        setError(r.error);
        break;
      }
      all = [...all, ...r.outcomes];
      setOutcomes(all);
    }
    setRunning(false);
    setFinished(true);
  }

  async function validateAll(ids: string[]) {
    setValidating(true);
    const total = { validated: 0, refused: 0 };
    for (let i = 0; i < ids.length; i += VALIDATE_CHUNK) {
      const r = await validateAction(ids.slice(i, i + VALIDATE_CHUNK));
      total.validated += r.validated;
      total.refused += r.refused;
      setValidated({ ...total });
    }
    setValidating(false);
  }

  const recordIds = outcomes.flatMap((o) => o.recordIds);
  const imported = outcomes.filter((o) => o.status === "imported");
  const failed = outcomes.filter((o) => o.status === "failed");
  const empty = outcomes.filter((o) => o.status === "no_knowledge");
  const total = loaded?.toImport.length ?? 0;
  const processed = outcomes.length;

  return (
    <div className="space-y-5">
      <section className="surface p-5 space-y-4" aria-label="Choose the posts">
        <label className="block">
          <span className="label">Whose posts</span>
          {lockedCroId ? (
            <input disabled value={cro?.name ?? ""} className="field mt-1" aria-label="CRO" />
          ) : (
            <select value={croId} onChange={(e) => (setCroId(e.target.value), setLoaded(null))} className="field mt-1" aria-label="CRO" disabled={running}>
              <option value="">Choose a CRO…</option>
              {cros.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}
        </label>

        <label className="block">
          <span className="label">Substack address</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="yourname.substack.com" className="field mt-1" aria-label="Substack address" disabled={running} />
          <span className="block text-xs mt-1" style={muted}>Used to link each record back to its post, and to read the feed.</span>
        </label>

        <div className="grid sm:grid-cols-2 gap-3">
          <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-2 font-semibold" style={fg}>
              <FileArchive aria-hidden className="w-5 h-5" style={{ color: "var(--green)" }} /> Every post: upload your export
            </div>
            <p className="text-sm" style={muted}>In Substack: Settings → Exports → Create new export, then download the .zip. Includes paid posts.</p>
            <label className="btn btn-primary text-sm cursor-pointer inline-flex" aria-disabled={running || loading !== null}>
              {loading === "zip" ? "Reading…" : "Upload the .zip"}
              <input ref={zipInput} type="file" accept=".zip" className="sr-only" aria-label="Substack export file" disabled={running || loading !== null} onChange={(e) => e.target.files?.[0] && readZip(e.target.files[0])} />
            </label>
          </div>
          <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-2 font-semibold" style={fg}>
              <Rss aria-hidden className="w-5 h-5" style={{ color: "var(--green)" }} /> Recent posts: read the feed
            </div>
            <p className="text-sm" style={muted}>No file needed. Covers your latest posts; paid posts only up to the paywall. Run it again to add new posts.</p>
            <button type="button" className="btn btn-secondary text-sm" disabled={running || loading !== null || !address.trim()} onClick={readFeed}>
              {loading === "feed" ? "Reading…" : "Read the feed"}
            </button>
          </div>
        </div>
        {error && <p role="alert" className="text-sm" style={{ color: "var(--red)" }}>{error}</p>}
      </section>

      {loaded && (
        <section role="status" aria-label="Import progress" className="surface p-5 space-y-3">
          <p className="text-base" style={fg}>
            <strong>{loaded.posts.length}</strong> posts in {loaded.from}: <strong>{total}</strong> to import
            {loaded.already ? `, ${loaded.already} already imported` : ""}
            {loaded.tooShort ? `, ${loaded.tooShort} too short to hold advice` : ""}.
          </p>

          {total > 0 && !finished && !running && (
            <>
              <p className="text-sm" style={muted}>
                Each post is read for the separate pieces of advice in it, saved as records attributed to {cro?.name ?? "the CRO"}, linked to the post and submitted for review. About 30 seconds per {BATCH} posts; keep this page open.
              </p>
              <button type="button" className="btn btn-primary" onClick={run}>Import {total} posts</button>
            </>
          )}

          {(running || processed > 0) && total > 0 && (
            <div className="space-y-1.5">
              <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--muted)" }} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={processed} aria-label="Posts processed">
                <div className="h-full transition-all" style={{ width: `${Math.round((processed / total) * 100)}%`, background: "var(--green)" }} />
              </div>
              <div className="flex items-center justify-between gap-3 text-sm" style={muted}>
                <span>
                  {processed} of {total} posts · <strong style={fg}>{recordIds.length}</strong> records added
                </span>
                {running && (
                  <button type="button" className="link text-sm" onClick={() => (stop.current = true)}>Stop</button>
                )}
              </div>
            </div>
          )}

          {finished && (
            <div className="space-y-2">
              <p className="text-base" style={fg}>
                {running ? "" : processed < total ? "Stopped. " : "Done. "}
                <strong>{recordIds.length}</strong> records from {imported.length} {imported.length === 1 ? "post" : "posts"}
                {empty.length ? `; ${empty.length} ${empty.length === 1 ? "post had" : "posts had"} no advice to extract` : ""}
                {failed.length ? `; ${failed.length} failed` : ""}.
              </p>
              {(failed.length > 0 || processed < total) && (
                <button type="button" className="btn btn-secondary text-sm" onClick={run}>
                  {failed.length && processed >= total ? `Retry ${failed.length} failed` : "Continue"}
                </button>
              )}
              <p className="text-sm" style={muted}>The records are submitted for review; Rally uses them in conversations once they&apos;re validated.</p>
              <div className="flex items-center gap-3 flex-wrap">
                <Link href="/advisor/intelligence?status=submitted" className="link text-sm">Review them in the library →</Link>
                {canValidate && recordIds.length > 0 && !validated && (
                  <button type="button" className="btn btn-secondary text-sm" disabled={validating} onClick={() => validateAll(recordIds)}>
                    Validate all {recordIds.length} records
                  </button>
                )}
                {validated && (
                  <span className="text-sm" style={{ color: "var(--green)" }}>
                    {validating ? "Validating… " : ""}
                    {validated.validated} validated{validated.refused ? ` · ${validated.refused} need another reviewer` : ""}
                  </span>
                )}
              </div>
            </div>
          )}

          {outcomes.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer" style={muted}>Posts processed</summary>
              <ul className="mt-2 space-y-1">
                {outcomes.map((o) => (
                  <li key={o.key} className="flex justify-between gap-3" style={fg}>
                    <span className="truncate">{o.title}</span>
                    <span className="shrink-0" style={o.status === "failed" ? { color: "var(--red)" } : muted}>
                      {o.status === "imported" ? `${o.records} record${o.records === 1 ? "" : "s"}` : o.status === "no_knowledge" ? "no advice found" : o.status === "already" ? "already imported" : "failed"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
