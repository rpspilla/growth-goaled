import Link from "next/link";
import { notFound } from "next/navigation";
import { getAsset } from "@/lib/data/assets";
import { ASSET_KINDS } from "@/lib/assets";
import { PAGE_SIZES } from "@/components/assets/AssetView";
import { EditableAsset } from "./EditableAsset";
import { FitToWidth } from "@/components/assets/FitToWidth";
import { companyContext } from "../../../../context";
import { AssetToolbar } from "./AssetToolbar";
import { ShareAsset } from "./ShareAsset";
import { listShares } from "@/lib/data/shares";
import { RALLY_CC } from "@/lib/email";
import { ClientBranding } from "./ClientBranding";
import { clientBrand } from "@/lib/data/company-site";
import { blendBrand } from "@/lib/brand-blend";

export const metadata = { title: "Asset · Rally" };
// Revising rebuilds the asset with the discussion's content.
export const maxDuration = 300;

/** An asset built from an advisor discussion (Dec 17, 2026): review, revise, print or save as PDF. */
export default async function AssetPage({ params }: { params: Promise<{ id: string; did: string; aid: string }> }) {
  const { id, did, aid } = await params;
  const { company } = await companyContext(id);
  if (!/^[0-9a-f-]{36}$/.test(did) || !/^[0-9a-f-]{36}$/.test(aid)) notFound();
  const asset = await getAsset(company, did, aid);
  if (!asset) notFound();
  const kind = ASSET_KINDS[asset.kind];
  const shares = await listShares(company, did, aid);
  return (
    <div className="page space-y-5">
      <div className="print:hidden">
        <Link href={`/advisor/companies/${company.id}/discussions/${did}`} className="link text-sm">
          ← Discussion
        </Link>
      </div>
      <AssetToolbar companyId={company.id} discussionId={did} assetId={asset.id} title={asset.title} kind={kind.label} version={asset.version} pages={asset.content.pages.length} slides={kind.format === "slides"} revisions={asset.revisions}
        share={
          <>
          <ClientBranding companyId={company.id} name={company.name} color={company.brandColor} logoUrl={company.brandLogoUrl} websiteLogo={company.logoUrl} />
          <ShareAsset
            companyId={company.id}
            discussionId={did}
            assetId={asset.id}
            version={asset.version}
            cc={RALLY_CC()}
            shares={shares.map((s) => ({ id: s.id, recipients: s.recipients, note: s.note, version: s.version, sentAt: s.createdAt.toISOString(), views: s.views, firstViewedAt: s.firstViewedAt?.toISOString() ?? null, revoked: Boolean(s.revokedAt) }))}
          />
          </>
        }
      />
      <div className="pb-8">
        <FitToWidth width={PAGE_SIZES[kind.format].w}>
          {/* Remounts after a Revise (new version), so the page shows Rally's rebuild. */}
          <EditableAsset key={asset.version} companyId={company.id} discussionId={did} assetId={asset.id} initial={asset.content} format={kind.format} brand={blendBrand(clientBrand(company))} />
        </FitToWidth>
      </div>
    </div>
  );
}
