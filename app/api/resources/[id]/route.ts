import { get } from "@vercel/blob";
import { requireRole } from "@/lib/auth/session";
import { getResource } from "@/lib/data/resources";
import { opensInline } from "@/lib/resources";

/** Open or download a resource library file: advisors and admins only. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireRole(["advisor", "admin"]);
  const r = await getResource((await params).id);
  if (!r) return new Response("Not found", { status: 404 });
  const blob = r.blobUrl.startsWith("e2e://") ? null : await get(r.blobUrl, { access: "private" }).catch(() => null);
  if (!blob) return new Response("This file is no longer available.", { status: 404 });
  const name = r.filename.replace(/["\\\r\n]/g, "_");
  return new Response(blob.stream, {
    headers: {
      "Content-Type": r.mime || "application/octet-stream",
      "Content-Disposition": `${opensInline(r.mime) ? "inline" : "attachment"}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(r.filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    },
  });
}
