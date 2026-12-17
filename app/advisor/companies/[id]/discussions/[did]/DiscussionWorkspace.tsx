"use client";

import { useRef, useState, useTransition, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from "react";
import { upload } from "@vercel/blob/client";
import { FileImage, FileSpreadsheet, FileText, Globe, Link2, Loader2, Presentation, Send, Trash2, Type, Upload, X } from "lucide-react";
import { RichReply } from "@/components/chat/RichReply";
import { DISCUSSION_ACCEPT, MAX_SOURCES, messageLinks, discussionBlobPrefix, discussionContentType, discussionFileProblem, type DiscussionReading } from "@/lib/discussions";
import {
  addFileAction,
  addLibraryAction,
  addLinkAction,
  addTextAction,
  deleteDiscussionAction,
  removeSourceAction,
  renameDiscussionAction,
  sendDiscussionMessageAction,
} from "../actions";
import { AddToBrain, type BrainAccess, type BrainState } from "./AddToBrain";

export type SourceItem = { id: string; kind: "file" | "link" | "text"; name: string; url: string | null; size: number | null; reading: DiscussionReading | null; chars: number | null };
export type LibraryItem = { id: string; title: string; category: string; isStandard: boolean };
export type ThreadMessage = { id: string; role: "user" | "assistant"; content: string; author: string | null; at: string; brain: BrainState };

const fg = { color: "var(--foreground)" };
const muted = { color: "var(--muted-foreground)" };
const red = { color: "var(--red)" };

const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function describe(s: SourceItem): string {
  if (s.kind === "text") return `Pasted text${s.chars ? ` · ${s.chars.toLocaleString("en-US")} characters` : ""}`;
  const what = { pdf: "PDF", image: "Image", docx: "Word", pptx: "PowerPoint", xlsx: "Spreadsheet", text: s.kind === "link" ? "Web page" : "Text" }[s.reading ?? "text"];
  const host = s.url ? (() => { try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return null; } })() : null;
  return [what, host, s.size ? mb(s.size) : null].filter(Boolean).join(" · ");
}

function SourceIcon({ s }: { s: SourceItem }) {
  const p = { size: 16, "aria-hidden": true, className: "shrink-0 mt-0.5" } as const;
  if (s.kind === "text") return <Type {...p} />;
  if (s.kind === "link" && (s.reading === "text" || !s.reading)) return <Globe {...p} />;
  if (s.reading === "image") return <FileImage {...p} />;
  if (s.reading === "xlsx") return <FileSpreadsheet {...p} />;
  if (s.reading === "pptx") return <Presentation {...p} />;
  return <FileText {...p} />;
}

type Pending = { key: string; name: string; state: "uploading" | "reading" | "failed"; error?: string };

/**
 * The discussion: content on the right (drop files anywhere, paste images, add links or text), the
 * conversation with Rally on the left. Rally reads all of the content with every answer.
 */
export function DiscussionWorkspace({ companyId, companyName, discussionId, title, sources, messages, brain, library, creator }: { companyId: string; companyName: string; discussionId: string; title: string; sources: SourceItem[]; messages: ThreadMessage[]; brain: BrainAccess; library: LibraryItem[]; creator?: React.ReactNode }) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [pastedName, setPastedName] = useState("");
  const [busy, startBusy] = useTransition();
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [answering, startAnswer] = useTransition();
  const [editingTitle, setEditingTitle] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const depth = useRef(0);

  const full = sources.length + pending.filter((p) => p.state !== "failed").length >= MAX_SOURCES;
  const lastIsUnanswered = messages.at(-1)?.role === "user";

  async function addFiles(files: File[]) {
    setContentError(null);
    for (const file of files) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      const mime = discussionContentType(file.name, file.type);
      const problem = discussionFileProblem(file.name, mime, file.size);
      if (problem) {
        setPending((p) => [...p, { key, name: file.name, state: "failed", error: problem }]);
        continue;
      }
      setPending((p) => [...p, { key, name: file.name, state: "uploading" }]);
      try {
        const blob = await upload(`${discussionBlobPrefix(companyId)}${file.name}`, file, { access: "private", handleUploadUrl: "/api/blob/upload", contentType: mime, multipart: file.size > 10 * 1024 * 1024 });
        setPending((p) => p.map((x) => (x.key === key ? { ...x, state: "reading" } : x)));
        const r = await addFileAction(companyId, discussionId, { pathname: blob.pathname, filename: file.name });
        setPending((p) => (r.ok ? p.filter((x) => x.key !== key) : p.map((x) => (x.key === key ? { ...x, state: "failed", error: r.error } : x))));
      } catch (err) {
        setPending((p) => p.map((x) => (x.key === key ? { ...x, state: "failed", error: err instanceof Error && /not allowed|content type/i.test(err.message) ? "That file type can't be uploaded here." : "The upload failed. Try again." } : x)));
      }
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    const files = [...(e.dataTransfer.files ?? [])];
    if (files.length) return void addFiles(files);
    // A link dragged from another tab
    const uri = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    if (/^https?:\/\//i.test(uri.trim())) addLink(uri.trim().split("\n")[0]!);
  }

  function addLink(url: string) {
    setContentError(null);
    startBusy(async () => {
      const r = await addLinkAction(companyId, discussionId, url);
      if (r.ok) setLink("");
      else setContentError(r.error);
    });
  }

  function addPasted(e: FormEvent) {
    e.preventDefault();
    setContentError(null);
    startBusy(async () => {
      const r = await addTextAction(companyId, discussionId, pasted, pastedName);
      if (r.ok) {
        setPasted("");
        setPastedName("");
        setPasting(false);
      } else setContentError(r.error);
    });
  }

  function addFromLibrary(id: string) {
    if (!id) return;
    setContentError(null);
    startBusy(async () => {
      const r = await addLibraryAction(companyId, discussionId, id);
      if (!r.ok) setContentError(r.error);
    });
  }

  function remove(id: string) {
    startBusy(async () => {
      const r = await removeSourceAction(companyId, discussionId, id);
      if (!r.ok) setContentError(r.error);
    });
  }

  function send(text: string, retry = false) {
    if (answering || (!retry && !text.trim())) return;
    setChatError(null);
    if (!retry) {
      setSent(text.trim());
      setDraft("");
    }
    startAnswer(async () => {
      const r = await sendDiscussionMessageAction(companyId, discussionId, text, retry);
      setSent(null);
      if (!r.ok) setChatError(r.error);
    });
  }

  function onComposerKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(draft);
    }
  }

  // Pasting a screenshot or file into the message box adds it as content.
  function onComposerPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...(e.clipboardData.files ?? [])];
    if (files.length) {
      e.preventDefault();
      void addFiles(files.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `Pasted image ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/[: ]/g, "")}${i ? `-${i + 1}` : ""}.png`, { type: f.type || "image/png" }))));
    }
  }

  const suggestions = [
    "Summarise the key points.",
    `What does this mean for ${companyName}?`,
    "What's weak, missing or risky here?",
    "What should I ask the founder about this?",
  ];
  const hasContent = sources.length > 0;

  return (
    <div
      className="relative"
      onDragEnter={(e) => {
        if (![...e.dataTransfer.types].some((t) => t === "Files" || t === "text/uri-list")) return;
        depth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="absolute inset-0 z-30 rounded-2xl border-2 border-dashed flex items-center justify-center text-base font-semibold pointer-events-none" style={{ borderColor: "var(--green)", background: "color-mix(in srgb, var(--green-muted) 85%, transparent)", color: "var(--green)" }}>
          <Upload size={20} className="mr-2" aria-hidden /> Drop to add to this discussion
        </div>
      )}

      <header className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        {editingTitle ? (
          <form
            className="flex-1 min-w-0"
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get("title") as string;
              startBusy(async () => {
                const r = await renameDiscussionAction(companyId, discussionId, value);
                if (r.ok) setEditingTitle(false);
              });
            }}
          >
            <input name="title" autoFocus defaultValue={title} maxLength={120} aria-label="Discussion name" className="field w-full font-display text-2xl" onBlur={(e) => e.currentTarget.form?.requestSubmit()} onKeyDown={(e) => e.key === "Escape" && setEditingTitle(false)} />
          </form>
        ) : (
          <h1 className="font-display text-3xl min-w-0 truncate cursor-text" style={fg} onClick={() => setEditingTitle(true)} title="Click to rename">
            {title}
          </h1>
        )}
        <form
          action={deleteDiscussionAction.bind(null, companyId, discussionId)}
          onSubmit={(e) => {
            if (!confirm("Delete this discussion and everything dropped into it? This can't be undone.")) e.preventDefault();
          }}
        >
          <button type="submit" className="btn btn-ghost btn-sm" aria-label="Delete discussion">
            <Trash2 size={16} aria-hidden /> Delete
          </button>
        </form>
      </header>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-6 items-start">
        {/* Conversation */}
        <section aria-label="Conversation with Rally" className="surface p-5 flex flex-col min-h-[28rem]">
          <ol className="flex-1 space-y-5" aria-label="Messages">
            {messages.length === 0 && !sent && (
              <li className="text-sm space-y-3" style={muted}>
                <p>{hasContent ? "Ask Rally anything about the content. It also knows " + companyName + "'s profile, metrics, plan and earlier conversations." : `Drop in a file, link or text on the right (or anywhere on this page), then ask Rally about it. Rally also knows ${companyName}'s profile, metrics, plan and earlier conversations.`}</p>
                {hasContent && (
                  <div className="flex flex-wrap gap-2">
                    {suggestions.map((q) => (
                      <button key={q} type="button" className="btn btn-secondary btn-sm" onClick={() => send(q)} disabled={answering}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            )}
            {messages.map((m) => (
              <li key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
                {m.role === "user" ? (
                  <div className="max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap" style={{ background: "var(--secondary)", ...fg }}>
                    {m.content}
                  </div>
                ) : (
                  <div>
                    <div className="text-xs font-semibold mb-1" style={{ color: "var(--green)" }}>Rally</div>
                    <RichReply text={m.content} />
                    <AddToBrain companyId={companyId} discussionId={discussionId} messageId={m.id} existing={m.brain} access={brain} />
                  </div>
                )}
              </li>
            ))}
            {sent && (
              <li className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap" style={{ background: "var(--secondary)", ...fg }}>
                  {sent}
                </div>
              </li>
            )}
            {answering && (
              <li role="status" className="text-sm flex items-center gap-2" style={muted}>
                <Loader2 size={16} className="animate-spin" aria-hidden />{" "}
                {sent && messageLinks(sent).length
                  ? `Rally is opening ${messageLinks(sent).length === 1 ? "the link" : `${messageLinks(sent).length} links`} and reading…`
                  : sources.length === 0
                    ? "Rally is thinking…"
                    : `Rally is reading ${sources.length === 1 ? "the content" : `${sources.length} pieces of content`}…`}
              </li>
            )}
          </ol>

          {chatError && (
            <div role="alert" className="mt-4 text-sm flex items-center gap-3 flex-wrap" style={red}>
              {chatError}
              {lastIsUnanswered && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => send("", true)}>
                  Try again
                </button>
              )}
            </div>
          )}
          {!chatError && lastIsUnanswered && !answering && (
            <div className="mt-4 text-sm flex items-center gap-3" style={muted}>
              Rally hasn&apos;t answered your last message.
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => send("", true)}>
                Answer it
              </button>
            </div>
          )}

          <form
            className="mt-5 flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onComposerKey}
              onPaste={onComposerPaste}
              rows={Math.min(8, Math.max(2, draft.split("\n").length))}
              maxLength={8000}
              aria-label="Message to Rally"
              placeholder={hasContent ? "Ask about the content… (Enter to send, Shift+Enter for a new line)" : "Ask Rally… you can paste a screenshot here too"}
              className="field flex-1 text-sm resize-none"
            />
            <button type="submit" className="btn btn-primary" disabled={answering || !draft.trim()} aria-label="Send">
              <Send size={16} aria-hidden />
            </button>
          </form>
        </section>

        <div className="space-y-4 lg:sticky lg:top-4">
        {creator && <div className="surface p-4">{creator}</div>}
        {/* Content */}
        <aside aria-label="Content" className="surface p-4 space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold" style={fg}>Content</h2>
            <span className="text-xs" style={muted}>
              {sources.length} of {MAX_SOURCES}
            </span>
          </div>

          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={full}
            className="w-full rounded-xl border-2 border-dashed px-4 py-5 text-sm text-center transition-colors hover:bg-[var(--muted)] disabled:opacity-50"
            style={{ borderColor: "var(--border)", ...muted }}
          >
            <Upload size={18} className="mx-auto mb-1.5" aria-hidden />
            <span className="font-semibold" style={fg}>Drop files</span> or click to browse
            <span className="block text-xs mt-1">PDF, Word, PowerPoint, Excel, CSV, text, images · up to 25 MB</span>
          </button>
          <input ref={fileInput} type="file" multiple accept={DISCUSSION_ACCEPT} className="sr-only" aria-label="Content files" onChange={(e) => {
            void addFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }} />

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (link.trim()) addLink(link.trim());
            }}
          >
            <div className="relative flex-1">
              <Link2 size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2" style={muted} aria-hidden />
              <input value={link} onChange={(e) => setLink(e.target.value)} type="url" inputMode="url" placeholder="Paste a link" aria-label="Link to add" className="field w-full text-sm pl-8" disabled={full} />
            </div>
            <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !link.trim() || full}>
              Add
            </button>
          </form>

          <select
            aria-label="Add from the resource library"
            className="field w-full text-sm"
            value=""
            disabled={full || busy}
            onChange={(e) => addFromLibrary(e.target.value)}
          >
            <option value="">Add from the resource library…</option>
            <option value="brand">Growth Goaled brand guideline</option>
            {library.map((r) => (
              <option key={r.id} value={r.id}>
                {r.isStandard ? "★ " : ""}
                {r.title}
              </option>
            ))}
          </select>

          {pasting ? (
            <form onSubmit={addPasted} className="space-y-2">
              <input value={pastedName} onChange={(e) => setPastedName(e.target.value)} maxLength={200} placeholder="Name (optional), e.g. Email from the CFO" aria-label="Name for the pasted text" className="field w-full text-sm" />
              <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={6} autoFocus aria-label="Text to add" placeholder="Paste an email, notes, a transcript…" className="field w-full text-sm" />
              <div className="flex gap-2 justify-end">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPasting(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !pasted.trim()}>
                  Add text
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm w-full justify-center" onClick={() => setPasting(true)} disabled={full}>
              <Type size={14} aria-hidden /> Paste text
            </button>
          )}

          {busy && (
            <p role="status" className="text-xs flex items-center gap-1.5" style={muted}>
              <Loader2 size={12} className="animate-spin" aria-hidden /> Working…
            </p>
          )}
          {contentError && (
            <p role="alert" className="text-xs" style={red}>
              {contentError}
            </p>
          )}

          {(sources.length > 0 || pending.length > 0) && (
            <ul aria-label="Content in this discussion" className="space-y-2">
              {sources.map((s) => (
                <li key={s.id} className="flex items-start gap-2 text-sm rounded-lg p-2" style={{ background: "var(--muted)" }}>
                  <span style={muted}>
                    <SourceIcon s={s} />
                  </span>
                  <div className="flex-1 min-w-0">
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="link block truncate" title={s.name}>
                        {s.name}
                      </a>
                    ) : (
                      <div className="truncate font-medium" style={fg} title={s.name}>
                        {s.name}
                      </div>
                    )}
                    <div className="text-xs" style={muted}>{describe(s)}</div>
                  </div>
                  <button type="button" onClick={() => remove(s.id)} disabled={busy} aria-label={`Remove ${s.name}`} className="shrink-0 p-1 rounded hover:bg-[var(--secondary)]" style={muted}>
                    <X size={14} aria-hidden />
                  </button>
                </li>
              ))}
              {pending.map((p) => (
                <li key={p.key} className="flex items-start gap-2 text-sm rounded-lg p-2" style={{ background: "var(--muted)" }}>
                  {p.state === "failed" ? <X size={16} className="shrink-0 mt-0.5" style={red} aria-hidden /> : <Loader2 size={16} className="shrink-0 mt-0.5 animate-spin" style={muted} aria-hidden />}
                  <div className="flex-1 min-w-0">
                    <div className="truncate font-medium" style={fg}>{p.name}</div>
                    <div className="text-xs" style={p.state === "failed" ? red : muted}>
                      {p.state === "uploading" ? "Uploading…" : p.state === "reading" ? "Reading…" : p.error}
                    </div>
                  </div>
                  {p.state === "failed" && (
                    <button type="button" onClick={() => setPending((all) => all.filter((x) => x.key !== p.key))} aria-label={`Dismiss ${p.name}`} className="shrink-0 p-1 rounded" style={muted}>
                      <X size={14} aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs" style={muted}>
            Rally reads all of this with every answer. Only advisors see it.
          </p>
        </aside>
        </div>
      </div>
    </div>
  );
}
