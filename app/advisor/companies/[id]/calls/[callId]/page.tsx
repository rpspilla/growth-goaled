import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/advisor/ActionForm";
import { AdvisorBriefView } from "@/components/workspace/AdvisorBriefView";
import { ActionButtons, AutoRefresh } from "@/components/workspace/Controls";
import { getBrief, getCall } from "@/lib/data/briefs";
import { primarySlots } from "@/lib/data/primary-metrics";
import { planChoices } from "@/lib/data/workspace";
import { clock } from "@/lib/briefs";
import { companyContext } from "../../context";
import { retryCallAction, saveTranscriptAction } from "../../workspace-actions";

export const metadata = { title: "Recorded call" };
// Retrying or re-briefing a call runs after the action responds, within this budget.
export const maxDuration = 300;

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };

const STEPS = [
  { key: "uploaded", label: "Received" },
  { key: "transcribing", label: "Transcribing" },
  { key: "analyzing", label: "Writing the brief" },
  { key: "ready", label: "Ready for your review" },
] as const;

/** One uploaded call: where processing is, its Advisor Brief, and the transcript (editable, which rewrites the brief). */
export default async function CallPage({ params }: { params: Promise<{ id: string; callId: string }> }) {
  const { id, callId } = await params;
  const { user, company } = await companyContext(id);
  if (!/^[0-9a-f-]{36}$/.test(callId)) notFound();
  const call = await getCall(company, callId);
  if (!call) notFound();
  const [brief, slots, plan] = await Promise.all([getBrief(company, { callId: call.id }), primarySlots(company), planChoices(company, user)]);
  const working = call.status === "uploaded" || call.status === "transcribing" || call.status === "analyzing";
  const step = STEPS.findIndex((s) => s.key === call.status);

  return (
    <div className="page space-y-6 max-w-5xl">
      <AutoRefresh active={working} />
      <div>
        <Link href={`/advisor/companies/${company.id}/rally`} className="link text-sm">
          ← Rally
        </Link>
        <h1 className="font-display text-3xl mt-2" style={fg}>{call.title}</h1>
        <p className="text-sm mt-1" style={muted}>
          Recorded call · {new Date(`${call.heldOn}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}
          {call.durationSeconds ? ` · ${clock(call.durationSeconds)}` : ""}
          {call.filename ? ` · ${call.filename}` : call.transcriptSource === "pasted" ? " · transcript pasted" : call.transcriptSource === "file" ? " · transcript file" : ""}
        </p>
      </div>

      {working && (
        <ol aria-label="Processing" className="flex gap-2 flex-wrap text-sm">
          {STEPS.map((s, i) => (
            <li key={s.key} className="px-3 py-1 rounded-full" style={{ background: i < step ? "var(--green-muted)" : i === step ? "var(--amber-muted)" : "var(--muted)", color: i < step ? "var(--green)" : i === step ? "#92400E" : "var(--muted-foreground)", fontWeight: i === step ? 600 : 400 }}>
              {i < step ? "✓ " : ""}
              {s.label}
              {i === step ? "…" : ""}
            </li>
          ))}
        </ol>
      )}

      {call.status === "failed" && (
        <div role="alert" className="surface p-4 space-y-2" style={{ borderColor: "var(--red)" }}>
          <p className="text-sm" style={{ color: "var(--red)" }}>{call.error ?? "Processing the call failed."}</p>
          <ActionButtons label="Call" buttons={[{ text: "Try again", run: retryCallAction.bind(null, company.id, call.id), tone: "primary" }]} />
          {!call.transcript && <p className="text-xs" style={muted}>You can also paste the transcript below instead.</p>}
        </div>
      )}

      {(brief || call.status === "ready") && <AdvisorBriefView companyId={company.id} brief={brief} kind="call" sourceId={call.id} slots={slots} plan={plan} />}

      <section aria-label="Transcript" className="surface p-5 space-y-3">
        <details open={!call.transcript && call.status === "failed"}>
          <summary className="text-lg font-semibold cursor-pointer" style={fg}>
            Transcript {call.transcript ? <span className="text-sm font-normal" style={muted}>· {call.transcriptSource === "recording" ? "from the recording" : "as provided"}</span> : <span className="text-sm font-normal" style={muted}>· not available yet</span>}
          </summary>
          {call.transcript && <pre className="mt-3 whitespace-pre-wrap text-sm font-sans max-h-[32rem] overflow-y-auto" style={fg}>{call.transcript}</pre>}
          {!working && (
            <details className="mt-3">
              <summary className="text-sm link cursor-pointer">{call.transcript ? "Correct the transcript" : "Paste the transcript"}</summary>
              <ActionForm action={saveTranscriptAction.bind(null, company.id, call.id)} submit="Save and rewrite the brief" label="Transcript" className="space-y-2 mt-2">
                <textarea name="transcript" rows={14} maxLength={400000} required defaultValue={call.transcript ?? ""} aria-label="Transcript text" className="field w-full text-sm" />
                <p className="text-xs" style={muted}>The brief is rewritten from the corrected text. Items you&apos;ve already confirmed, dismissed or added to the Growth Plan are kept.</p>
              </ActionForm>
            </details>
          )}
        </details>
      </section>
    </div>
  );
}
