"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { UploadCloud } from "lucide-react";
import { CALL_TYPES, MAX_CALL_BYTES, TRANSCRIPT_EXTENSIONS, callBlobPrefix, transcriptFromFile } from "@/lib/calls";

type Recording = { blobUrl: string; pathname: string; filename: string; mime: string | null; size: number };
type Input = { title: string; heldOn: string; recording: Recording | null; transcript: string | null; transcriptSource: "pasted" | "file" | null };
type Result = { ok: true; id: string } | { ok: false; error: string };

const today = () => new Date().toISOString().slice(0, 10);
const isTranscript = (name: string) => TRANSCRIPT_EXTENSIONS.some((x) => name.toLowerCase().endsWith(x));

/**
 * Upload Call (Rally): a recorded founder conversation (audio or video), or its transcript as a file
 * or pasted. The recording goes straight to private storage; then it's transcribed and briefed in the
 * background, and the advisor lands on the call's page to review what was found.
 */
export function CallUpload({ companyId, transcription, save }: { companyId: string; transcription: boolean; save: (input: Input) => Promise<Result> }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [heldOn, setHeldOn] = useState(today());
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState("");
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (isTranscript(f.name)) return setFile(f);
    if (f.size > MAX_CALL_BYTES) return setError("Recordings can be up to 200 MB. Export the audio only (MP3 or M4A), or upload the transcript instead.");
    if (f.type && !CALL_TYPES.includes(f.type)) return setError("Upload an audio or video recording (MP3, M4A, WAV, MP4…), or a transcript (.txt, .vtt, .srt).");
    if (!transcription) return setError("Transcription isn't switched on here yet. Upload or paste the transcript instead.");
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").slice(0, 160));
  };

  const submit = async () => {
    setError(null);
    if (!title.trim()) return setError("Give the call a name.");
    if (!file && !pasted.trim()) return setError("Add the recording or the transcript.");
    setBusy(true);
    try {
      let recording: Recording | null = null;
      let transcript: string | null = null;
      let source: Input["transcriptSource"] = null;
      if (file && isTranscript(file.name)) {
        transcript = transcriptFromFile(file.name, await file.text());
        source = "file";
      } else if (file) {
        setProgress(0);
        const blob = await upload(`${callBlobPrefix(companyId)}${file.name}`, file, { access: "private", handleUploadUrl: "/api/blob/upload", contentType: file.type || undefined, multipart: file.size > 20 * 1024 * 1024, onUploadProgress: ({ percentage }) => setProgress(Math.round(percentage)) });
        recording = { blobUrl: blob.url, pathname: blob.pathname, filename: file.name, mime: file.type || null, size: file.size };
      }
      if (!file && pasted.trim()) {
        transcript = pasted.trim();
        source = "pasted";
      }
      const r = await save({ title: title.trim(), heldOn, recording, transcript, transcriptSource: source });
      if (!r.ok) return setError(r.error);
      router.push(`/advisor/companies/${companyId}/calls/${r.id}`);
    } catch (err) {
      setError(err instanceof Error ? `Upload failed: ${err.message}` : "Upload failed.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (!open)
    return (
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        <UploadCloud size={16} aria-hidden /> Upload call
      </button>
    );

  return (
    <section aria-label="Upload a call" className="surface p-5 space-y-4">
      <div>
        <h2 className="text-lg font-semibold" style={{ color: "var(--foreground)" }}>Upload a call</h2>
        <p className="text-sm" style={{ color: "var(--muted-foreground)" }}>
          A recorded conversation with the founder. It&apos;s transcribed and summarised into an Advisor Brief. Nothing changes the company&apos;s figures or Growth Plan until you confirm it.
        </p>
      </div>
      <div className="grid sm:grid-cols-[2fr_1fr] gap-3">
        <label className="block text-sm font-semibold" style={{ color: "var(--muted-foreground)" }}>
          Name
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. Monthly check-in" className="field w-full mt-1" />
        </label>
        <label className="block text-sm font-semibold" style={{ color: "var(--muted-foreground)" }}>
          Date of the call
          <input type="date" value={heldOn} max={today()} onChange={(e) => setHeldOn(e.target.value)} className="field w-full mt-1" />
        </label>
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-label="Choose the recording or transcript file"
        onClick={() => picker.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), picker.current?.click())}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          choose(e.dataTransfer.files?.[0]);
        }}
        className="rounded-lg px-4 py-4 flex items-center gap-2 text-sm cursor-pointer"
        style={{ border: `2px dashed ${over ? "var(--green)" : "var(--border)"}`, background: over ? "var(--green-muted)" : "var(--card)", color: "var(--muted-foreground)" }}
      >
        <UploadCloud size={18} aria-hidden />
        {file ? (
          <span style={{ color: "var(--foreground)" }}>
            {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB{" "}
            <button type="button" className="link text-sm" onClick={(e) => (e.stopPropagation(), setFile(null))}>
              Remove
            </button>
          </span>
        ) : (
          <span>{transcription ? "Drop the recording (audio or video, up to 200 MB) or a transcript file, or click to choose" : "Drop a transcript file (.txt, .vtt, .srt), or click to choose"}</span>
        )}
        <input ref={picker} type="file" className="sr-only" tabIndex={-1} accept={[...(transcription ? CALL_TYPES : []), ...TRANSCRIPT_EXTENSIONS].join(",")} onClick={(e) => e.stopPropagation()} onChange={(e) => choose(e.target.files?.[0])} />
      </div>

      {!file && (
        <details>
          <summary className="text-sm link cursor-pointer">Or paste a transcript</summary>
          <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={8} maxLength={400000} aria-label="Transcript" placeholder="Paste the transcript (from Granola, Zoom, Otter…)" className="field w-full mt-2 text-sm" />
        </details>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void submit()}>
          {busy ? (progress !== null ? `Uploading ${progress}%…` : "Saving…") : "Upload and brief"}
        </button>
        <button type="button" className="text-sm" style={{ color: "var(--muted-foreground)" }} disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
        {error && (
          <span role="alert" className="text-sm" style={{ color: "var(--red)" }}>
            {error}
          </span>
        )}
      </div>
    </section>
  );
}
