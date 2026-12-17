"use client";

import { useState, useTransition } from "react";
import { Globe, Loader2, Palette, X } from "lucide-react";
import { blendBrand } from "@/lib/brand-blend";
import { readBrandAction, saveBrandAction } from "../../../actions";

const muted = { color: "var(--muted-foreground)" };

/**
 * The client's colour and logo for co-branded assets (Dec 17, 2026), set per company. Growth Goaled's
 * frame stays; these mark what's the client's. Read from their website, or set by hand.
 */
export function ClientBranding({ companyId, name, color, logoUrl, websiteLogo }: { companyId: string; name: string; color: string | null; logoUrl: string | null; websiteLogo: string | null }) {
  const [open, setOpen] = useState(false);
  const [c, setC] = useState(color ?? "");
  const [logo, setLogo] = useState(logoUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const preview = blendBrand({ name, color: c || null, logoUrl: logo || websiteLogo });

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await saveBrandAction(companyId, { color: c, logoUrl: logo });
      if (r.ok) setOpen(false);
      else setError(r.error);
    });
  }
  function readSite() {
    setError(null);
    start(async () => {
      const r = await readBrandAction(companyId);
      if (r.ok) {
        setC(r.color ?? "");
        setLogo("");
        if (!r.color) setError("The website doesn't declare a brand colour. Pick one by hand.");
      } else setError(r.error);
    });
  }

  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="inline-block w-3.5 h-3.5 rounded-full border" style={{ background: preview?.band ?? "#38CF83", borderColor: "var(--border)" }} aria-hidden />
        Client branding
      </button>
      {open && (
        <div role="dialog" aria-label="Client branding" className="fixed inset-0 z-40 flex items-start justify-center p-4 pt-24 print:hidden" style={{ background: "rgba(20,25,35,0.35)" }} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <form onSubmit={save} className="surface p-5 w-full max-w-md space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold flex items-center gap-2" style={{ color: "var(--foreground)" }}>
                <Palette size={16} aria-hidden /> {name} branding
              </h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={muted}>
                <X size={18} aria-hidden />
              </button>
            </div>
            <p className="text-xs" style={muted}>
              Growth Goaled&apos;s look stays the frame. {name}&apos;s colour and logo mark what&apos;s theirs: a band on each page, the logo in the header and on the cover, and their name. Used on every asset for {name}.
            </p>
            <div className="flex items-end gap-3">
              <label className="text-xs font-semibold flex-1" style={muted}>
                Brand colour
                <div className="flex gap-2 mt-1">
                  <input type="color" value={/^#[0-9a-f]{6}$/i.test(c) ? c : "#38cf83"} onChange={(e) => setC(e.target.value)} aria-label="Pick brand colour" className="h-9 w-12 rounded border" style={{ borderColor: "var(--border)" }} />
                  <input value={c} onChange={(e) => setC(e.target.value)} placeholder="#1F6FEB" maxLength={7} aria-label="Brand colour" className="field flex-1 text-sm font-mono" />
                </div>
              </label>
              <button type="button" className="btn btn-secondary btn-sm" onClick={readSite} disabled={busy}>
                <Globe size={14} aria-hidden /> Read from website
              </button>
            </div>
            <label className="block text-xs font-semibold" style={muted}>
              Logo address (optional)
              <input value={logo} onChange={(e) => setLogo(e.target.value)} placeholder={websiteLogo ? "Using the website's icon" : "https://…/logo.png"} className="field w-full text-sm mt-1" aria-label="Logo address" />
            </label>
            {preview && (
              <div className="rounded-lg overflow-hidden border" style={{ borderColor: "var(--border)" }} aria-label="Preview">
                <div style={{ height: 5, background: preview.custom ? `linear-gradient(90deg, ${preview.band} 0 70%, #38CF83 70% 100%)` : "#38CF83" }} />
                <div className="flex items-center gap-2 px-3 py-2.5" style={{ background: "#141923" }}>
                  <span className="font-display text-white">Growth Goaled</span>
                  <span style={{ color: "#A5ADBE" }}>×</span>
                  {preview.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- the client's logo from their site
                    <img src={preview.logoUrl} alt="" className="h-5 w-auto rounded bg-white p-0.5" referrerPolicy="no-referrer" />
                  ) : null}
                  <span className="font-display" style={{ color: preview.onInk }}>{name}</span>
                </div>
                <div className="px-3 py-2 text-xs font-mono uppercase tracking-widest" style={{ background: "#F3F5F1", color: preview.onPaper }}>
                  Growth Goaled × {name}
                </div>
              </div>
            )}
            {error && (
              <p role="alert" className="text-xs" style={{ color: "var(--red)" }}>
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null} Save branding
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
