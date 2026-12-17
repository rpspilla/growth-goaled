import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getFounderCompany, getManagedCompany } from "@/lib/data/companies";
import { contractBlobPrefix } from "@/lib/contracts";
import { projectBlobPrefix } from "@/lib/project-files";
import { companyBlobPrefix } from "@/lib/data/documents";
import { ACCEPTED_TYPES, INBOX_FOLDER, MAX_UPLOAD_BYTES } from "@/lib/documents";
import { PROJECT_FILE_TYPES } from "@/lib/project-files";
import { CALL_TYPES, MAX_CALL_BYTES, callBlobPrefix } from "@/lib/calls";
import { DISCUSSION_CONTENT_TYPES, MAX_DISCUSSION_FILE_BYTES, discussionBlobPrefix } from "@/lib/discussions";
import { MAX_RESOURCE_BYTES, RESOURCE_CONTENT_TYPES, RESOURCE_PREFIX } from "@/lib/resources";

/**
 * Issues client-upload tokens for the private Blob store: founders for paths under their own
 * company's prefix, staff for contracts, growth project documents and recorded calls of companies they manage.
 * Uploads are registered afterwards by the upload page's server action.
 */
export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const user = await getCurrentUser();
        // Staff upload signed contracts to a company they manage (contracts/<companyId>/…).
        if (user && (user.role === "advisor" || user.role === "admin") && pathname.startsWith("contracts/")) {
          const companyId = pathname.split("/")[1] ?? "";
          if (!/^[0-9a-f-]{36}$/.test(companyId) || !(await getManagedCompany(user, companyId)) || !pathname.startsWith(contractBlobPrefix(companyId))) throw new Error("Not allowed");
          return { allowedContentTypes: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword", "image/png", "image/jpeg"], maximumSizeInBytes: MAX_UPLOAD_BYTES, addRandomSuffix: true };
        }
        // Staff share plans and documents on a company's growth projects (projects/<companyId>/…).
        if (user && (user.role === "advisor" || user.role === "admin") && pathname.startsWith("projects/")) {
          const companyId = pathname.split("/")[1] ?? "";
          if (!/^[0-9a-f-]{36}$/.test(companyId) || !(await getManagedCompany(user, companyId)) || !pathname.startsWith(projectBlobPrefix(companyId))) throw new Error("Not allowed");
          return { allowedContentTypes: PROJECT_FILE_TYPES, maximumSizeInBytes: MAX_UPLOAD_BYTES, addRandomSuffix: true };
        }
        // Staff upload recorded founder calls for a company they manage (calls/<companyId>/…).
        if (user && (user.role === "advisor" || user.role === "admin") && pathname.startsWith("calls/")) {
          const companyId = pathname.split("/")[1] ?? "";
          if (!/^[0-9a-f-]{36}$/.test(companyId) || !(await getManagedCompany(user, companyId)) || !pathname.startsWith(callBlobPrefix(companyId))) throw new Error("Not allowed");
          return { allowedContentTypes: CALL_TYPES, maximumSizeInBytes: MAX_CALL_BYTES, addRandomSuffix: true };
        }
        // Staff drop content into a private Rally discussion of a company they manage (discussions/<companyId>/…).
        if (user && (user.role === "advisor" || user.role === "admin") && pathname.startsWith("discussions/")) {
          const companyId = pathname.split("/")[1] ?? "";
          if (!/^[0-9a-f-]{36}$/.test(companyId) || !(await getManagedCompany(user, companyId)) || !pathname.startsWith(discussionBlobPrefix(companyId))) throw new Error("Not allowed");
          return { allowedContentTypes: DISCUSSION_CONTENT_TYPES, maximumSizeInBytes: MAX_DISCUSSION_FILE_BYTES, addRandomSuffix: true };
        }
        // Staff add Growth Goaled's own proposals, templates and brand assets to the resource library (resources/…).
        if (user && (user.role === "advisor" || user.role === "admin") && pathname.startsWith(RESOURCE_PREFIX)) {
          return { allowedContentTypes: RESOURCE_CONTENT_TYPES, maximumSizeInBytes: MAX_RESOURCE_BYTES, addRandomSuffix: true };
        }
        if (!user || user.role !== "founder") throw new Error("Not allowed");
        const company = await getFounderCompany(user);
        if (!company || !pathname.startsWith(companyBlobPrefix(company.id))) throw new Error("Not allowed");
        // The inbox ("upload whatever you have") takes any file type; checklist uploads only readable ones.
        const inbox = pathname.startsWith(companyBlobPrefix(company.id) + INBOX_FOLDER);
        return {
          allowedContentTypes: inbox ? undefined : Object.keys(ACCEPTED_TYPES),
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Upload failed" }, { status: 400 });
  }
}
