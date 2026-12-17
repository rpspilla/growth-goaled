import Link from "next/link";
import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { getDiscussion } from "@/lib/data/discussions";
import { readingFor } from "@/lib/discussions";
import { requireRole } from "@/lib/auth/session";
import { croForUser } from "@/lib/data/cro";
import { brainRecordsFor } from "@/lib/data/brain-from-discussion";
import { companyContext } from "../../context";
import { DiscussionWorkspace, type SourceItem, type ThreadMessage } from "./DiscussionWorkspace";

export const metadata = { title: "Discussion · Rally" };
// Rally reads every piece of content with each answer; long PDFs can take a while.
export const maxDuration = 300;

const muted = { color: "var(--muted-foreground)" };

/**
 * An advisor's private discussion with Rally (Dec 17, 2026): content dropped in on one side, the
 * conversation about it on the other. Only advisors reach this page; founders never see it.
 */
export default async function DiscussionPage({ params }: { params: Promise<{ id: string; did: string }> }) {
  const { id, did } = await params;
  const { company } = await companyContext(id);
  if (!/^[0-9a-f-]{36}$/.test(did)) notFound();
  const view = await getDiscussion(company, did);
  if (!view) notFound();
  const user = await requireRole(["advisor", "admin"]);
  const [cro, inBrain] = await Promise.all([croForUser(user.id), brainRecordsFor(view.messages.filter((m) => m.role === "assistant").map((m) => m.id))]);

  const sources: SourceItem[] = view.sources.map((s) => ({
    id: s.id,
    kind: s.kind,
    name: s.name,
    url: s.url,
    size: s.size,
    reading: s.mime ? readingFor(s.mime) : "text",
    chars: s.text?.length ?? null,
  }));
  const messages: ThreadMessage[] = view.messages.map((m) => ({
    id: m.id,
    role: m.role === "assistant" ? "assistant" : "user",
    content: m.content,
    author: m.authorId ? (view.authors.get(m.authorId) ?? null) : null,
    at: m.createdAt.toISOString(),
    brain: inBrain.get(m.id) ?? null,
  }));

  return (
    <div className="page space-y-4 max-w-6xl">
      <div>
        <Link href={`/advisor/companies/${company.id}/rally`} className="link text-sm">
          ← Rally
        </Link>
      </div>
      <p className="text-xs flex items-center gap-1.5" style={muted}>
        <Lock size={12} aria-hidden /> Only advisors see this discussion. Nothing here is shared with {company.name} or added to their data.
      </p>
      <DiscussionWorkspace companyId={company.id} companyName={company.name} discussionId={view.discussion.id} title={view.discussion.title} sources={sources} messages={messages} brain={cro ? { cro: cro.name, validates: user.role === "admin" } : null} />
    </div>
  );
}
