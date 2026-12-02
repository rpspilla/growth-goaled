import Link from "next/link";
import { SubstackImport } from "@/components/advisor/SubstackImport";
import { requireRole } from "@/lib/auth/session";
import { croForUser, listCroProfiles } from "@/lib/data/cro";
import { importSubstackBatchAction, substackFeedAction, substackImportedAction, validateImportedAction } from "../../cros/actions";

export const metadata = { title: "Import Substack posts" };
// Each batch of posts runs AI extraction; the conflict checks after validating run in the background.
export const maxDuration = 300;

const muted = { color: "var(--muted-foreground)" };

/** Import a CRO's Substack posts into the intelligence library (admins for any CRO; a CRO for themselves). */
export default async function SubstackImportPage() {
  const user = await requireRole(["advisor", "admin"]);
  const [cros, mine] = await Promise.all([listCroProfiles(), croForUser(user.id)]);
  const canImport = user.role === "admin" || Boolean(mine);
  return (
    <div className="page space-y-6 max-w-4xl">
      <header>
        <Link href="/advisor/intelligence" className="link text-sm">← Intelligence library</Link>
        <h1 className="font-display text-3xl mt-2" style={{ color: "var(--foreground)" }}>Import Substack posts</h1>
        <p className="text-sm mt-1" style={muted}>
          Each post is read for the separate pieces of advice in it: decisions, diagnoses, frameworks, lessons and views. Each becomes a record attributed to the CRO, in their words, linked to the post and tagged so Rally can find it when a founder asks about that topic. Posts already imported are skipped.
        </p>
      </header>
      {canImport && cros.length === 0 ? (
        <p className="surface p-5 text-sm" style={muted}>
          There are no CRO profiles yet, so there&apos;s nobody to import posts for. <Link href="/advisor/cros" className="link">Add a CRO in the CRO network</Link> first.
        </p>
      ) : canImport ? (
        <SubstackImport
          cros={cros.map((c) => ({ id: c.id, name: c.name }))}
          lockedCroId={user.role === "admin" ? null : (mine?.id ?? null)}
          canValidate={user.role === "admin"}
          importedAction={substackImportedAction}
          feedAction={substackFeedAction}
          batchAction={importSubstackBatchAction}
          validateAction={validateImportedAction}
        />
      ) : (
        <p className="surface p-5 text-sm" style={muted}>To import your posts, an admin links your login to your CRO profile.</p>
      )}
    </div>
  );
}
