/** Recorded founder calls (advisor workspace, Dec 3, 2026): where uploads go and what's accepted. Client-safe. */
export const callBlobPrefix = (companyId: string) => `calls/${companyId}/`;

/** Recordings up to 200 MB (about three hours of compressed audio). Video is accepted; audio is smaller and faster. */
export const MAX_CALL_BYTES = 200 * 1024 * 1024;

export const CALL_TYPES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/aac",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/webm",
  "audio/ogg",
  "audio/flac",
  "video/mp4",
  "video/webm",
  "video/quicktime",
];

/** Transcript files read in the browser and sent as text (Granola, Zoom, Otter exports). */
export const TRANSCRIPT_EXTENSIONS = [".txt", ".vtt", ".srt", ".md"];

/** Pure: a WebVTT / SRT file to "[m:ss] Speaker: text" lines (cue numbers and arrows removed); other text unchanged. */
export function transcriptFromFile(name: string, raw: string): string {
  if (!/\.(vtt|srt)$/i.test(name)) return raw.trim();
  const out: string[] = [];
  let stamp: string | null = null;
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    const t = line.trim();
    if (!t || t === "WEBVTT" || /^\d+$/.test(t) || /^NOTE\b/.test(t)) continue;
    const cue = /^(\d{1,2}:)?(\d{1,2}):(\d{2})[.,]\d{1,3}\s*-->/.exec(t);
    if (cue) {
      const h = cue[1] ? Number(cue[1].slice(0, -1)) : 0;
      const m = Number(cue[2]);
      stamp = h ? `${h}:${String(m).padStart(2, "0")}:${cue[3]}` : `${m}:${cue[3]}`;
      continue;
    }
    const voice = /^<v\s+([^>]+)>(.*?)(<\/v>)?$/.exec(t);
    const text = voice ? `${voice[1]!.trim()}: ${voice[2]!.trim()}` : t;
    out.push(stamp ? `[${stamp}] ${text}` : text);
    stamp = null;
  }
  return out.join("\n");
}
