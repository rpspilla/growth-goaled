import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/advisor/ActionForm";
import { RecommendationCardView } from "@/components/chat/RecommendationCardView";
import { CommitmentList } from "@/components/projects/CommitmentList";
import { commitmentItems } from "@/lib/commitments";
import { getConversation } from "@/lib/data/chat";
import { companyCommitments } from "@/lib/data/commitments";
import { ArticleLinks } from "@/components/chat/ArticleLinks";
import { articlesForAnswers } from "@/lib/data/articles";
import { attributionFor, getCroProfile, reviewedAnswers, unbacked } from "@/lib/data/cro";
import { companyProjects, today } from "@/lib/data/projects";
import { companyContext } from "../../context";
import { adoptAnswerAction, advisorNoteAction, correctionAction } from "../../actions";
import { after } from "next/server";
import { AdvisorBriefView } from "@/components/workspace/AdvisorBriefView";
import { claimConversationBrief, getBrief, writeBrief } from "@/lib/data/briefs";
import { primarySlots } from "@/lib/data/primary-metrics";
import { planChoices } from "@/lib/data/workspace";

export const metadata = { title: "Conversation" };
// The brief is written after the page responds, within this budget.
export const maxDuration = 300;

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };

/**
 * One of the founder's conversations with their AI CRO, for their advisor (Nov 24, 2026): its
 * Advisor Brief first (Dec 3, 2026), then every message and decision card, what it was committed
 * to, and a note from the advisor, which the AI follows from then on and the founder is emailed about.
 */
export default async function AdvisorConversationPage({ params }: { params: Promise<{ id: string; cid: string }> }) {
  const { id, cid } = await params;
  const { user, company } = await companyContext(id);
  if (!/^[0-9a-f-]{36}$/.test(cid)) notFound();
  const view = await getConversation(company, cid);
  if (!view) notFound();
  // Every conversation gets an Advisor Brief: written now if missing, rewritten when there are new messages.
  const claimed = await claimConversationBrief(company, view.conversation.id);
  if (claimed) after(() => writeBrief(claimed));
  const [brief, slots, plan] = await Promise.all([getBrief(company, { conversationId: view.conversation.id }), primarySlots(company), planChoices(company, user)]);
  const newest = view.messages.at(-1)?.createdAt ?? null;
  const stale = Boolean(brief?.content && newest && (!brief.coversUntil || newest > brief.coversUntil));
  const [cro, projects, commitments, reviewed] = await Promise.all([
    view.conversation.croId ? getCroProfile(view.conversation.croId) : Promise.resolve(null),
    companyProjects(company),
    companyCommitments(company).then((all) => all.filter((c) => c.conversationId === view.conversation.id)),
    reviewedAnswers(view.messages.filter((m) => m.role === "assistant").map((m) => m.id)),
  ]);
  const sources = await attributionFor([...view.recommendations.values()].flatMap((r) => (r.card.sources ?? []).map((x) => x.id)));
  const articles = await articlesForAnswers(view.messages.filter((m) => m.role === "assistant"));
  const informedBy = (card: { sources?: { id: string; how: string }[] }) =>
    (card.sources ?? []).flatMap((x) => {
      const a = sources.get(x.id);
      return a ? [{ title: a.title, cro: a.cro ?? "Rally Collective Brain", how: x.how }] : [];
    });
  const names = new Map(projects.map((p) => [p.id, p.name]));

  return (
    <div className="page space-y-6 max-w-5xl">
      <div>
        <Link href={`/advisor/companies/${company.id}/rally`} className="link text-sm">← Rally</Link>
        <h1 className="font-display text-3xl mt-2" style={fg}>{view.conversation.title}</h1>
        <p className="text-sm mt-1" style={muted}>
          {cro ? `With ${cro.name}'s CRO-Brain` : "With the Rally Collective Brain"} · started {view.conversation.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
        </p>
      </div>

      {view.messages.length > 0 && <AdvisorBriefView companyId={company.id} brief={brief} kind="conversation" sourceId={view.conversation.id} slots={slots} plan={plan} stale={stale} />}

      <h2 className="text-lg font-semibold" style={fg}>Conversation</h2>
      <ol aria-label="Conversation" className="space-y-4">
        {view.messages.map((m) => {
          const rec = m.recommendationId ? view.recommendations.get(m.recommendationId) : undefined;
          const done = reviewed.get(m.id);
          return (
            <li key={m.id} id={`m-${m.id}`} className="space-y-3 scroll-mt-6">
              <div className="rounded-xl px-4 py-3" style={{ background: m.role === "user" ? "var(--muted)" : m.role === "advisor" ? "var(--green-muted)" : "transparent", border: m.role === "assistant" ? "1px solid var(--border)" : undefined }}>
                <div className="text-sm font-semibold mb-1" style={{ color: m.role === "advisor" ? "var(--green)" : "var(--muted-foreground)" }}>
                  {m.role === "user" ? "Founder" : m.role === "advisor" ? `Advisor${m.authorId && view.authors.get(m.authorId) ? ` · ${view.authors.get(m.authorId)}` : ""}` : cro ? `${cro.name}'s CRO-Brain` : "AI CRO"}
                </div>
                <div className="text-base whitespace-pre-wrap" style={fg}>{m.content}</div>
                {articles.has(m.id) && (
                  <div className="mt-2">
                    <ArticleLinks articles={articles.get(m.id)!} />
                  </div>
                )}
                {m.role === "assistant" && unbacked(m.intelligenceIds) && !done && (
                  <p className="mt-2 inline-block text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: "var(--amber-muted)", color: "var(--amber)" }}>
                    No CRO judgment behind this answer: adopt it or correct it
                  </p>
                )}
                {m.role === "assistant" && done && (
                  <p className="mt-2 text-sm">
                    <Link href={`/advisor/intelligence/${done.id}`} className="link">
                      ✓ {done.type === "correction" ? "Corrected" : "Adopted"}
                      {done.cro ? ` by ${done.cro}` : ""} →
                    </Link>
                  </p>
                )}
                {m.role === "assistant" && !done && (
                  <details className="mt-2">
                    <summary className="text-sm link cursor-pointer">Adopt this answer</summary>
                    <ActionForm action={adoptAnswerAction.bind(null, company.id, m.id)} submit="Adopt as my answer" label="Adopt this answer" className="space-y-2 mt-2">
                      <textarea name="answer" rows={8} maxLength={6000} required defaultValue={m.content} aria-label="Your answer" className="field w-full" />
                      <p className="text-xs" style={muted}>Edit it into your own words. It becomes a record attributed to you and submitted for review. Once validated, your CRO-Brain and the Collective use it.</p>
                    </ActionForm>
                  </details>
                )}
                {m.role === "assistant" && (
                  <details className="mt-2">
                    <summary className="text-sm link cursor-pointer">Correct this answer</summary>
                    <ActionForm action={correctionAction.bind(null, company.id, m.id)} submit="Save correction" label="Correct this answer" resetOnSuccess className="space-y-2 mt-2">
                      <textarea name="wrong" rows={2} maxLength={2000} required aria-label="What was wrong" placeholder="What was wrong" className="field w-full" />
                      <textarea name="right" rows={3} maxLength={4000} required aria-label="The right guidance" placeholder="The right guidance, as you'd give it" className="field w-full" />
                      <p className="text-xs" style={muted}>Becomes a Correction record, attributed to you and submitted for review. Once validated, the AI follows it on this topic.</p>
                    </ActionForm>
                  </details>
                )}
              </div>
              {rec && <RecommendationCardView id={rec.id} card={rec.card} given={(view.feedback.get(rec.id) ?? []).map((f) => f.kind)} deeper={null} compact informedBy={informedBy(rec.card)} />}
            </li>
          );
        })}
      </ol>

      {commitments.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold" style={fg}>Committed from this conversation</h2>
          <CommitmentList items={commitmentItems(commitments, names, today())} label="Committed from this conversation" />
        </section>
      )}

      <section className="surface p-5 space-y-3">
        <h2 className="text-lg font-semibold" style={fg}>Add a note</h2>
        <p className="text-sm" style={muted}>The founder sees it in the conversation and gets an email. The AI CRO follows your direction from here on.</p>
        <ActionForm action={advisorNoteAction.bind(null, company.id, view.conversation.id)} submit="Post note" label="Advisor note" resetOnSuccess>
          <textarea name="note" rows={4} maxLength={4000} required aria-label="Note" className="field w-full" placeholder="e.g. Before hiring, let's look at your last 20 closed deals together. I'll set up time this week." />
        </ActionForm>
      </section>
    </div>
  );
}
