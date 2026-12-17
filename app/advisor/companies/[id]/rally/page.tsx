import Link from "next/link";
import { after } from "next/server";
import { FileText, Lock, MessagesSquare, Mic } from "lucide-react";
import { ActionForm } from "@/components/advisor/ActionForm";
import { CallUpload } from "@/components/workspace/CallUpload";
import { AutoRefresh } from "@/components/workspace/Controls";
import { openCount } from "@/lib/briefs";
import { listConversations } from "@/lib/data/chat";
import { claimRecentBriefs, listBriefs, listCalls, writeBrief } from "@/lib/data/briefs";
import { voiceConfigured } from "@/lib/ai/voice";
import { companyContext } from "../context";
import { startConversationAction, uploadCallAction } from "../workspace-actions";
import { listDiscussions } from "@/lib/data/discussions";
import { startDiscussionAction } from "../discussions/actions";

export const metadata = { title: "Rally" };
// Uploaded calls are transcribed and briefed after the upload action responds, within this budget.
export const maxDuration = 300;

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

type Row = { id: string; kind: "conversation" | "call"; title: string; at: Date; href: string; status: string; summary: string | null; open: number; working: boolean; failed: string | null };

/**
 * Rally (advisor workspace, Dec 3, 2026): every interaction with the founder in one timeline, the
 * founder's Rally conversations and the calls the advisor uploaded, each with its Advisor Brief.
 */
export default async function RallyPage({ params }: { params: Promise<{ id: string }> }) {
  const { company } = await companyContext((await params).id);
  const claimed = await claimRecentBriefs(company);
  if (claimed.length) after(() => Promise.all(claimed.map((id) => writeBrief(id))));
  const [conversations, calls, briefs, discussions] = await Promise.all([listConversations(company, 50), listCalls(company), listBriefs(company, 100), listDiscussions(company)]);
  const byConversation = new Map(briefs.filter((b) => b.conversationId).map((b) => [b.conversationId!, b]));
  const byCall = new Map(briefs.filter((b) => b.callId).map((b) => [b.callId!, b]));
  const base = `/advisor/companies/${company.id}`;

  const rows: Row[] = [
    ...conversations.map((c): Row => {
      const b = byConversation.get(c.id);
      return {
        id: c.id,
        kind: "conversation",
        title: c.title,
        at: c.updatedAt,
        href: `${base}/conversations/${c.id}`,
        status: !b ? "No brief yet" : b.status === "generating" ? "Writing brief…" : b.status === "failed" && !b.content ? "Brief failed" : "Brief ready",
        summary: b?.content?.summary ?? null,
        open: openCount(b?.content),
        working: b?.status === "generating",
        failed: b?.status === "failed" ? b.error : null,
      };
    }),
    ...calls.map((c): Row => {
      const b = byCall.get(c.id);
      const working = c.status === "uploaded" || c.status === "transcribing" || c.status === "analyzing";
      return {
        id: c.id,
        kind: "call",
        title: c.title,
        at: new Date(`${c.heldOn}T12:00:00Z`),
        href: `${base}/calls/${c.id}`,
        status: c.status === "transcribing" ? "Transcribing…" : c.status === "analyzing" || c.status === "uploaded" ? "Writing brief…" : c.status === "failed" ? "Needs attention" : "Brief ready",
        summary: b?.content?.summary ?? null,
        open: openCount(b?.content),
        working,
        failed: c.status === "failed" ? c.error : null,
      };
    }),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <div className="page space-y-6 max-w-5xl">
      <AutoRefresh active={rows.some((r) => r.working)} ms={5000} />
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl" style={fg}>Rally</h1>
          <p className="text-sm mt-1" style={muted}>Every conversation with {company.name}, newest first. Each one gets an Advisor Brief: what was learned, what to clarify, where you can help, and what to do next.</p>
        </div>
        <div className="flex items-start gap-3 flex-wrap">
          <form action={startDiscussionAction.bind(null, company.id)}>
            <button type="submit" className="btn btn-primary btn-sm" title="Drop in a file, link or text and discuss it with Rally. Only advisors see it.">
              <FileText size={16} aria-hidden /> Discuss content
            </button>
          </form>
          <details className="relative">
            <summary className="btn btn-secondary btn-sm cursor-pointer list-none">
              <MessagesSquare size={16} aria-hidden /> New conversation
            </summary>
            <div className="absolute right-0 z-10 mt-2 w-[28rem] max-w-[90vw] surface p-4 shadow-lg">
              <ActionForm action={startConversationAction.bind(null, company.id)} submit="Send to the founder" label="New conversation" className="space-y-2">
                <input name="title" required maxLength={120} placeholder="Subject, e.g. Your Q4 hiring plan" aria-label="Subject" className="field w-full text-sm" />
                <textarea name="message" required rows={5} maxLength={4000} aria-label="Message" placeholder="Your message. The founder is emailed and replies in Rally; the AI CRO follows your lead." className="field w-full text-sm" />
              </ActionForm>
            </div>
          </details>
          <CallUpload companyId={company.id} transcription={voiceConfigured()} save={uploadCallAction.bind(null, company.id)} />
        </div>
      </header>

      {discussions.length > 0 && (
        <section aria-labelledby="discussions-h" className="space-y-2">
          <h2 id="discussions-h" className="text-sm font-semibold flex items-center gap-1.5" style={fg}>
            <Lock size={14} aria-hidden /> Your discussions with Rally <span className="font-normal" style={muted}>· only advisors see these</span>
          </h2>
          <ol aria-label="Advisor discussions" className="surface divide-y" style={{ borderColor: "var(--border)" }}>
            {discussions.map((d) => (
              <li key={d.id} className="p-4 flex gap-4 items-baseline" style={{ borderColor: "var(--border)" }}>
                <FileText size={16} className="shrink-0 self-center" style={muted} aria-hidden />
                <Link href={`${base}/discussions/${d.id}`} className="font-semibold link flex-1 min-w-0 truncate">
                  {d.title}
                </Link>
                <span className="text-xs shrink-0" style={muted}>{day(d.updatedAt)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {rows.length === 0 ? (
        <div className="surface p-6 text-sm" style={muted}>
          No conversations yet. Start one, or upload a recorded call with the founder.
        </div>
      ) : (
        <ol aria-label="Conversation history" className="surface divide-y" style={{ borderColor: "var(--border)" }}>
          {rows.map((r) => (
            <li key={`${r.kind}-${r.id}`} className="p-4 flex gap-4 items-start" style={{ borderColor: "var(--border)" }}>
              <span className="mt-0.5 shrink-0" style={muted} aria-hidden>
                {r.kind === "call" ? <Mic size={18} /> : <MessagesSquare size={18} />}
              </span>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <Link href={r.href} className="font-semibold link">
                    {r.title}
                  </Link>
                  <span className="text-xs" style={muted}>
                    {r.kind === "call" ? "Recorded call" : "Rally conversation"} · {day(r.at)}
                  </span>
                </div>
                {r.summary && <p className="text-sm" style={fg}>{r.summary}</p>}
                {r.failed && <p className="text-xs" style={{ color: "var(--red)" }}>{r.failed}</p>}
              </div>
              <div className="shrink-0 text-right text-xs space-y-1">
                <div style={{ color: r.failed ? "var(--red)" : muted.color }}>{r.status}</div>
                {r.open > 0 && (
                  <Link href={r.href} className="inline-block font-semibold px-2 py-0.5 rounded-full" style={{ background: "var(--amber-muted)", color: "#92400E" }}>
                    {r.open} to review
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
