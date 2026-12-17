"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Loader2, Send, X } from "lucide-react";
import { revokeShareAction, shareAssetAction } from "../../../actions";

export type ShareRow = { id: string; recipients: string[]; note: string | null; version: number; sentAt: string; views: number; firstViewedAt: string | null; revoked: boolean };

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Share from Rally (Dec 17, 2026): any email addresses, an optional note. The email comes from
 * "Rally by Growth Goaled", replies go to the advisor, and Growth Goaled is cc'd.
 */
export function ShareAsset({ companyId, discussionId, assetId, version, cc, shares }: { companyId: string; discussionId: string; assetId: string; version: number; cc: string[]; shares: ShareRow[] }) {
  const [open, setOpen] = useState(false);
  const [recipients, setRecipients] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ sent: string[]; failed: string[]; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, start] = useTransition();

  function share(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await shareAssetAction(companyId, discussionId, assetId, { recipients, note });
      if (r.ok) {
        setResult({ sent: r.sent, failed: r.failed, url: r.url });
        setRecipients("");
        setNote("");
      } else setError(r.error);
    });
  }

  function revoke(id: string) {
    if (!confirm("Turn off this link? Anyone who has it won't be able to open it.")) return;
    start(async () => {
      const r = await revokeShareAction(companyId, discussionId, assetId, id);
      if (!r.ok) setError(r.error);
    });
  }

  return (
    <>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Send size={16} aria-hidden /> Share
      </button>
      {open && (
        <div role="dialog" aria-label="Share" className="fixed inset-0 z-40 flex items-start justify-center p-4 pt-24 print:hidden" style={{ background: "rgba(20,25,35,0.35)" }} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="surface p-5 w-full max-w-lg space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold" style={fg}>Share</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={muted}>
                <X size={18} aria-hidden />
              </button>
            </div>

            {result ? (
              <div className="space-y-3 text-sm" role="status">
                {result.sent.length > 0 && (
                  <p style={fg}>
                    <Check size={16} className="inline -mt-0.5 mr-1" style={{ color: "var(--green)" }} aria-hidden />
                    Sent to {result.sent.join(", ")}.
                  </p>
                )}
                {result.failed.length > 0 && (
                  <p style={{ color: "var(--red)" }}>
                    Couldn&apos;t email {result.failed.join(", ")}. Copy the link below and send it yourself.
                  </p>
                )}
                <div className="flex gap-2">
                  <input readOnly value={result.url} aria-label="Share link" className="field flex-1 text-xs font-mono" onFocus={(e) => e.currentTarget.select()} />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(result.url);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResult(null)}>
                    Share with someone else
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(false)}>
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={share} className="space-y-3">
                <label className="block text-xs font-semibold" style={muted}>
                  Email addresses
                  <textarea value={recipients} onChange={(e) => setRecipients(e.target.value)} rows={2} required placeholder="name@company.com, another@company.com" className="field w-full text-sm mt-1" aria-label="Email addresses" />
                </label>
                <label className="block text-xs font-semibold" style={muted}>
                  Note (optional)
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="A line or two to go with it" className="field w-full text-sm mt-1" aria-label="Note" />
                </label>
                <p className="text-xs" style={muted}>
                  Sent from <b>Rally by Growth Goaled</b>, cc {cc.join(", ")}. Replies come to you. They get a link to version {version} as it is now; later revisions aren&apos;t shared unless you share again.
                </p>
                {error && (
                  <p role="alert" className="text-sm" style={{ color: "var(--red)" }}>
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !recipients.trim()}>
                    {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />} Send
                  </button>
                </div>
              </form>
            )}

            {shares.length > 0 && (
              <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--border)" }}>
                <h3 className="text-xs font-semibold" style={muted}>Shared so far</h3>
                <ul aria-label="Shared so far" className="space-y-2">
                  {shares.map((s) => (
                    <li key={s.id} className="text-xs flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="truncate" style={fg}>{s.recipients.join(", ")}</div>
                        <div style={muted}>
                          v{s.version} · {when(s.sentAt)} · {s.revoked ? "link turned off" : s.views ? `opened ${s.views} time${s.views === 1 ? "" : "s"}` : "not opened yet"}
                        </div>
                      </div>
                      {!s.revoked && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => revoke(s.id)} disabled={busy} aria-label={`Turn off link for ${s.recipients.join(", ")}`}>
                          Turn off
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
