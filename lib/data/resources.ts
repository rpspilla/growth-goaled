import "server-only";
import { head } from "@vercel/blob";
import { and, desc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Resource, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { RESOURCE_PREFIX, isResourceCategory, resourceContentType, resourceFileProblem, titleFromFilename, type ResourceCategory } from "@/lib/resources";

/** Resource library (Dec 17, 2026). Staff only: callers check the role; founders never reach these. */

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Staff = Pick<User, "id" | "role">;

export async function listResources(): Promise<(Resource & { uploader: string | null })[]> {
  const rows = await db
    .select({ r: schema.resources, name: schema.users.name, email: schema.users.email })
    .from(schema.resources)
    .leftJoin(schema.users, eq(schema.users.id, schema.resources.uploadedBy))
    .orderBy(desc(schema.resources.isStandard), desc(schema.resources.updatedAt));
  return rows.map((x) => ({ ...x.r, uploader: x.name || x.email || null }));
}

export async function getResource(id: string): Promise<Resource | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(schema.resources).where(eq(schema.resources.id, id)).limit(1);
  return r ?? null;
}

/** The standard file in a category (e.g. the standard proposal), if one is set. */
export async function standardResource(category: ResourceCategory): Promise<Resource | null> {
  const [r] = await db.select().from(schema.resources).where(and(eq(schema.resources.category, category), eq(schema.resources.isStandard, true))).limit(1);
  return r ?? null;
}

/** Registers a file uploaded under resources/ (client upload). */
export async function addResource(
  user: Staff,
  input: { pathname: string; filename: string; category: string; title?: string | null; description?: string | null; standard?: boolean },
  headImpl: typeof head = head,
): Promise<Result<{ id: string }>> {
  if (!isResourceCategory(input.category)) return { ok: false, error: "Choose a category." };
  if (!input.pathname.startsWith(RESOURCE_PREFIX)) return { ok: false, error: "That file isn't in the resource library." };
  const blob = await headImpl(input.pathname).catch(() => null);
  if (!blob) return { ok: false, error: "The upload didn't finish. Try again." };
  const mime = resourceContentType(input.filename, blob.contentType);
  const problem = resourceFileProblem(input.filename, mime, blob.size);
  if (problem) return { ok: false, error: problem };
  const [row] = await db
    .insert(schema.resources)
    .values({
      category: input.category,
      title: (input.title?.trim() || titleFromFilename(input.filename)).slice(0, 160),
      description: input.description?.trim().slice(0, 1000) || null,
      blobUrl: blob.url,
      filename: input.filename.slice(0, 300),
      mime,
      size: blob.size,
      uploadedBy: user.id,
    })
    .returning({ id: schema.resources.id });
  if (input.standard) await setStandard(user, row!.id, true);
  await track("resource_added", { userId: user.id, props: { category: input.category } });
  return { ok: true, id: row!.id };
}

export async function updateResource(_user: Staff, id: string, input: { title: string; description: string | null; category: string }): Promise<Result> {
  const r = await getResource(id);
  if (!r) return { ok: false, error: "That file wasn't found." };
  if (!isResourceCategory(input.category)) return { ok: false, error: "Choose a category." };
  const title = input.title.trim().slice(0, 160);
  if (!title) return { ok: false, error: "Give it a name." };
  const moved = input.category !== r.category;
  await db
    .update(schema.resources)
    .set({ title, description: input.description?.trim().slice(0, 1000) || null, category: input.category, ...(moved ? { isStandard: false } : {}), updatedAt: new Date() })
    .where(eq(schema.resources.id, id));
  return { ok: true };
}

/** Makes this the one standard file in its category (or clears it). */
export async function setStandard(user: Staff, id: string, standard: boolean): Promise<Result> {
  const r = await getResource(id);
  if (!r) return { ok: false, error: "That file wasn't found." };
  if (standard) await db.update(schema.resources).set({ isStandard: false }).where(and(eq(schema.resources.category, r.category), ne(schema.resources.id, id)));
  await db.update(schema.resources).set({ isStandard: standard, updatedAt: new Date() }).where(eq(schema.resources.id, id));
  await track("resource_standard_set", { userId: user.id, props: { category: r.category, standard } });
  return { ok: true };
}

/** Removes a file from the library. The uploader or an admin; the blob is kept for anything that still points at it. */
export async function removeResource(user: Staff, id: string): Promise<Result> {
  const r = await getResource(id);
  if (!r) return { ok: false, error: "That file wasn't found." };
  if (user.role !== "admin" && r.uploadedBy !== user.id) return { ok: false, error: "Only the person who uploaded it, or an admin, can remove it." };
  await db.delete(schema.resources).where(eq(schema.resources.id, id));
  return { ok: true };
}
