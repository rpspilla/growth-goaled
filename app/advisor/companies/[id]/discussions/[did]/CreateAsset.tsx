"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileText, Loader2, Presentation, ScrollText, Sparkles, StickyNote } from "lucide-react";
import { ASSET_KINDS, type AssetKind } from "@/lib/assets";
import { createAssetAction } from "../actions";

export type AssetLink = { id: string; kind: AssetKind; title: string; version: number };

const muted = { color: "var(--muted-foreground)" };
const ICONS: Record<AssetKind, typeof FileText> = { one_pager: StickyNote, document: FileText, slides: Presentation, proposal: ScrollText };

/**
 * Create a one-pager, document, slides or a proposal from the discussion (Dec 17, 2026). Rally builds
 * it in the brand standard; it opens in its own page to review, revise and print.
 */
export function CreateAsset({ companyId, discussionId, assets, hasStandardProposal }: { companyId: string; discussionId: string; assets: AssetLink[]; hasStandardProposal: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<AssetKind | null>(null);
  const [brief, setBrief] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [building, start] = useTransition();
  const base = `/advisor/companies/${companyId}/discussions/${discussionId}/assets`;

  function pick(k: AssetKind) {
    setKind(k);
    setBrief(ASSET_KINDS[k].brief);
    setError(null);
  }

  function build() {
    if (!kind) return;
    setError(null);
    start(async () => {
      const r = await createAssetAction(companyId, discussionId, kind, brief);
      if (r.ok) router.push(`${base}/${r.id}`);
      else setError(r.error);
    });
  }

  return (
    <section aria-label="Create from this discussion" className="space-y-3">
      <h2 className="text-sm font-semibold flex items-center gap-1.5" style={{ color: "var(--foreground)" }}>
        <Sparkles size={14} aria-hidden /> Create
      </h2>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(ASSET_KINDS) as AssetKind[]).map((k) => {
          const Icon = ICONS[k];
          return (
            <button key={k} type="button" onClick={() => pick(k)} aria-pressed={kind === k} disabled={building} className="btn btn-secondary btn-sm justify-start" style={kind === k ? { borderColor: "var(--green)", color: "var(--green)" } : undefined}>
              <Icon size={14} aria-hidden /> {ASSET_KINDS[k].label}
            </button>
          );
        })}
      </div>
      {kind && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            build();
          }}
        >
          <label className="block text-xs font-semibold" style={muted}>
            What should it cover?
            <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={4} maxLength={4000} className="field w-full text-sm mt-1" aria-label="Brief" />
          </label>
          {kind === "proposal" && !hasStandardProposal && <p className="text-xs" style={muted}>Tip: add the standard proposal from the resource library first, and Rally will mirror it.</p>}
          {error && (
            <p role="alert" className="text-xs" style={{ color: "var(--red)" }}>
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setKind(null)} disabled={building}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={building || !brief.trim()}>
              {building ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Sparkles size={14} aria-hidden />} {building ? "Building… (up to a minute)" : `Build ${ASSET_KINDS[kind].label.toLowerCase()}`}
            </button>
          </div>
        </form>
      )}
      {assets.length > 0 && (
        <ul aria-label="Created from this discussion" className="space-y-1">
          {assets.map((a) => {
            const Icon = ICONS[a.kind];
            return (
              <li key={a.id} className="text-sm flex items-center gap-2">
                <Icon size={14} className="shrink-0" style={muted} aria-hidden />
                <Link href={`${base}/${a.id}`} className="link truncate">
                  {a.title}
                </Link>
                <span className="text-xs shrink-0" style={muted}>
                  {ASSET_KINDS[a.kind].label}
                  {a.version > 1 ? ` · v${a.version}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
