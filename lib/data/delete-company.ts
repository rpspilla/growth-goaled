import "server-only";
import { del, list } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { User } from "@/lib/db/schema";
import { getManagedCompany } from "@/lib/data/companies";
import { companyBlobPrefix } from "@/lib/data/documents";
import { callBlobPrefix } from "@/lib/calls";
import { contractBlobPrefix } from "@/lib/contracts";
import { projectBlobPrefix } from "@/lib/project-files";
import { track } from "@/lib/events";

export type DeleteCompanyResult = { ok: true; filesDeleted: number } | { ok: false; error: string };

/** Every storage folder that holds a company's files. */
export const companyBlobPrefixes = (companyId: string) => [companyBlobPrefix(companyId), callBlobPrefix(companyId), contractBlobPrefix(companyId), projectBlobPrefix(companyId)];

/** Deletes every stored file under the company's folders. Best effort: a storage error never blocks the delete. */
async function deleteCompanyFiles(companyId: string): Promise<number> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return 0;
  let deleted = 0;
  for (const prefix of companyBlobPrefixes(companyId)) {
    try {
      let cursor: string | undefined;
      do {
        const page = await list({ prefix, cursor, limit: 1000 });
        if (page.blobs.length) {
          await del(page.blobs.map((b) => b.url));
          deleted += page.blobs.length;
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
    } catch (err) {
      console.error(`[companies] Couldn't delete files under ${prefix}`, err);
    }
  }
  return deleted;
}

/**
 * Permanently deletes a company the advisor manages (admins: any company) and everything in it:
 * members' links, intake, documents, data, plans, conversations, calls and stored files.
 * The people themselves stay. The sample company can't be deleted. The caller must type the
 * company's name to confirm.
 */
export async function deleteCompany(actor: User, companyId: string, confirmName: string): Promise<DeleteCompanyResult> {
  const company = await getManagedCompany(actor, companyId);
  if (!company) return { ok: false, error: "That company wasn't found in your portfolio." };
  if (company.isSample) return { ok: false, error: "The sample company can't be deleted." };
  if (confirmName.trim() !== company.name.trim()) return { ok: false, error: `Type "${company.name}" exactly to confirm.` };

  await db.delete(schema.companies).where(eq(schema.companies.id, company.id));
  const filesDeleted = await deleteCompanyFiles(company.id);
  await track("company_deleted", { userId: actor.id, props: { companyId: company.id, name: company.name, filesDeleted } });
  return { ok: true, filesDeleted };
}
