import Link from "next/link";
import { Palette, Star } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { listResources } from "@/lib/data/resources";
import { RESOURCE_CATEGORIES, type ResourceCategory } from "@/lib/resources";
import { PALETTE } from "@/lib/brand";
import { ResourceList, ResourceUpload, type ResourceItem } from "./ResourceLibrary";

export const metadata = { title: "Resource library" };

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };

/**
 * Resource library (Dec 17, 2026): Growth Goaled's own proposals, templates, brand assets and
 * guidelines, so client work is built the same way every time. Staff only.
 */
export default async function ResourcesPage() {
  const user = await requireRole(["advisor", "admin"]);
  const all = await listResources();
  const items: ResourceItem[] = all.map((r) => ({
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    filename: r.filename,
    mime: r.mime,
    size: r.size,
    isStandard: r.isStandard,
    uploader: r.uploader,
    updatedAt: r.updatedAt.toISOString(),
    canRemove: user.role === "admin" || r.uploadedBy === user.id,
  }));
  const standardProposal = items.find((r) => r.category === "proposal" && r.isStandard) ?? null;

  return (
    <div className="page space-y-8 max-w-6xl">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl" style={fg}>Resource library</h1>
          <p className="text-sm mt-1 max-w-2xl" style={muted}>
            Proposals, templates and brand assets, so everything you build for clients looks and reads the same. Only advisors see these. In a Rally discussion, add the standard proposal and brand guideline as content to draft from them.
          </p>
        </div>
        <ResourceUpload />
      </header>

      <div className="grid md:grid-cols-2 gap-4">
        <Link href="/advisor/resources/brand" className="surface p-5 block hover:shadow-md transition-shadow">
          <div className="flex items-center gap-2 text-sm font-semibold" style={fg}>
            <Palette size={16} aria-hidden /> Brand guideline
          </div>
          <p className="text-sm mt-1" style={muted}>Palette, type, layout and the seven-page proposal structure, from the standard proposal.</p>
          <div className="flex gap-1.5 mt-3" aria-hidden>
            {PALETTE.map((s) => (
              <span key={s.hex} className="w-7 h-7 rounded-md border" style={{ background: s.hex, borderColor: "var(--border)" }} />
            ))}
          </div>
        </Link>
        <div className="surface p-5">
          <div className="flex items-center gap-2 text-sm font-semibold" style={fg}>
            <Star size={16} aria-hidden /> Standard proposal
          </div>
          {standardProposal ? (
            <>
              <a href={`/api/resources/${standardProposal.id}`} target="_blank" rel="noopener noreferrer" className="link text-sm mt-1 inline-block">
                {standardProposal.title}
              </a>
              <p className="text-xs mt-1" style={muted}>Every new proposal starts from this one.</p>
            </>
          ) : (
            <p className="text-sm mt-1" style={muted}>Upload a proposal and mark it as the standard. New proposals start from it.</p>
          )}
        </div>
      </div>

      {(Object.keys(RESOURCE_CATEGORIES) as ResourceCategory[]).map((c) => (
        <section key={c} aria-labelledby={`h-${c}`} className="space-y-2">
          <div>
            <h2 id={`h-${c}`} className="text-base font-semibold" style={fg}>{RESOURCE_CATEGORIES[c].label}</h2>
            <p className="text-xs" style={muted}>{RESOURCE_CATEGORIES[c].blurb}</p>
          </div>
          <ResourceList category={c} items={items.filter((r) => r.category === c)} />
        </section>
      ))}
    </div>
  );
}
