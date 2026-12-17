import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { openShare } from "@/lib/data/shares";
import { ASSET_KINDS } from "@/lib/assets";
import { AssetView, PAGE_SIZES } from "@/components/assets/AssetView";
import { FitToWidth } from "@/components/assets/FitToWidth";
import { PrintButton } from "./PrintButton";
import { blendBrand } from "@/lib/brand-blend";

export const metadata: Metadata = { title: "Shared from Rally · Growth Goaled", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** What someone opens from a Rally share email (Dec 17, 2026): the asset as shared, read-only. No account needed. */
export default async function SharedAssetPage({ params }: { params: Promise<{ token: string }> }) {
  const share = await openShare((await params).token);
  if (!share) notFound();
  const kind = ASSET_KINDS[share.kind];
  return (
    <main className="min-h-screen px-4 py-8" style={{ background: "var(--background)" }}>
      <header className="max-w-5xl mx-auto mb-6 flex items-center justify-between gap-4 flex-wrap print:hidden">
        <div>
          <div className="font-display text-2xl" style={{ color: "var(--foreground)" }}>Growth Goaled</div>
          <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>
            {kind.label} shared by {share.sentByName ?? "Growth Goaled"} from Rally
          </p>
        </div>
        <PrintButton />
      </header>
      {share.note && (
        <blockquote className="max-w-5xl mx-auto mb-6 surface p-4 text-sm whitespace-pre-wrap print:hidden" style={{ color: "var(--foreground)" }}>
          {share.note}
        </blockquote>
      )}
      <FitToWidth width={PAGE_SIZES[kind.format].w}>
        <AssetView content={share.content} format={kind.format} brand={blendBrand(share.brand ?? { name: share.content.client, color: null, logoUrl: null })} />
      </FitToWidth>
      <footer className="text-center text-xs mt-8 print:hidden" style={{ color: "var(--muted-foreground)" }}>
        Rally by Growth Goaled ·{" "}
        <a href="https://www.growthgoaled.com" className="link">
          growthgoaled.com
        </a>
      </footer>
    </main>
  );
}
