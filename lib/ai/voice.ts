import "server-only";
import { e2eEnabled } from "@/lib/e2e";
export { speakableText } from "@/lib/chat/speakable";

/**
 * Spoken answers in a CRO's own voice (Nov 24, 2026), through ElevenLabs: a CRO uploads a short
 * recording of themselves (with their consent) to create a cloned voice, and Rally reads their AI's
 * answers in it. Needs ELEVENLABS_API_KEY; ELEVENLABS_MODEL picks the speech model. In end-to-end
 * test mode nothing leaves the app (a short silent clip stands in for speech).
 */

const API = "https://api.elevenlabs.io/v1";
const MODEL = () => process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5";
const key = () => process.env.ELEVENLABS_API_KEY?.trim() ?? "";

export class VoiceError extends Error {}

export const voiceConfigured = () => e2eEnabled() || Boolean(key());

async function failure(res: Response, what: string): Promise<VoiceError> {
  const body = await res.text().catch(() => "");
  console.error(`[voice] ${what} failed`, res.status, body.slice(0, 500));
  if (res.status === 401 || /authentication_error|invalid_api_key/.test(body)) {
    return new VoiceError(
      /api_key_id_used_as_api_key/.test(body)
        ? "ELEVENLABS_API_KEY in Vercel holds the key's ID, not the key. In ElevenLabs create (or rotate) an API key, copy the key that starts with sk_, paste it into Vercel, and redeploy."
        : "ElevenLabs rejected the API key. Check ELEVENLABS_API_KEY in Vercel (it starts with sk_) and redeploy.",
    );
  }
  if (res.status === 402 || /quota|plan|subscription/i.test(body)) return new VoiceError("The voice service plan doesn't allow this (voice cloning needs a paid ElevenLabs plan, and usage may be over its limit).");
  return new VoiceError(`The voice service couldn't ${what} (error ${res.status}). Try again.`);
}

/** Create a cloned voice from recordings of the CRO; returns its voice id. */
export async function createVoice(name: string, files: { filename: string; type: string; bytes: Uint8Array }[]): Promise<string> {
  if (e2eEnabled()) return `e2e-voice-${files.length}`;
  if (!key()) throw new VoiceError("Voices aren't switched on yet: add ELEVENLABS_API_KEY in Vercel.");
  const form = new FormData();
  form.set("name", `${name} (Rally)`);
  form.set("description", `${name}'s own voice, for Rally to read their AI CRO's answers. Created with their consent.`);
  form.set("remove_background_noise", "true");
  for (const f of files) form.append("files", new Blob([f.bytes as BlobPart], { type: f.type || "audio/mpeg" }), f.filename);
  const res = await fetch(`${API}/voices/add`, { method: "POST", headers: { "xi-api-key": key() }, body: form });
  if (!res.ok) throw await failure(res, "create the voice");
  const json = (await res.json()) as { voice_id?: string };
  if (!json.voice_id) throw new VoiceError("The voice service didn't return a voice.");
  return json.voice_id;
}

export async function deleteVoice(voiceId: string): Promise<void> {
  if (e2eEnabled() || !key()) return;
  const res = await fetch(`${API}/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE", headers: { "xi-api-key": key() } });
  if (!res.ok && res.status !== 404) throw await failure(res, "delete the voice");
}

/** A tiny silent WAV (test mode). */
function silentWav(ms = 300): Uint8Array {
  const rate = 8000;
  const samples = Math.round((rate * ms) / 1000);
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, "data");
  v.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128);
  return new Uint8Array(buf);
}

/** The answer read aloud in this voice, streamed as it's generated. */
export async function speech(voiceId: string, text: string): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; type: string }> {
  if (e2eEnabled()) return { body: silentWav(), type: "audio/wav" };
  if (!key()) throw new VoiceError("Voices aren't switched on yet.");
  const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: MODEL(), voice_settings: { stability: 0.5, similarity_boost: 0.8 } }),
  });
  if (!res.ok || !res.body) throw await failure(res, "read the answer aloud");
  return { body: res.body, type: "audio/mpeg" };
}

/** Speech to text, for browsers without their own speech recognition (ElevenLabs Scribe). */
export async function transcribe(file: { filename: string; type: string; bytes: Uint8Array }): Promise<string> {
  if (e2eEnabled()) return "Test mode: what should we focus on next quarter?";
  if (!key()) throw new VoiceError("Speech isn't switched on yet.");
  const form = new FormData();
  form.set("model_id", process.env.ELEVENLABS_STT_MODEL || "scribe_v1");
  form.set("file", new Blob([file.bytes as BlobPart], { type: file.type || "audio/webm" }), file.filename);
  const res = await fetch(`${API}/speech-to-text`, { method: "POST", headers: { "xi-api-key": key() }, body: form });
  if (!res.ok) throw await failure(res, "hear that");
  const json = (await res.json()) as { text?: string };
  return (json.text ?? "").trim();
}

type ScribeWord = { text: string; start?: number; end?: number; type?: string; speaker_id?: string };

/** Pure: Scribe's words grouped into speaker turns, each opened with its time ("[3:05] Speaker 1: …"). */
export function transcriptFromWords(words: ScribeWord[], clock: (s: number) => string): string {
  const turns: { speaker: string; start: number; text: string }[] = [];
  for (const w of words) {
    if (w.type === "audio_event") continue;
    const speaker = w.speaker_id ?? "speaker_0";
    const last = turns.at(-1);
    if (!last || (last.speaker !== speaker && w.type !== "spacing")) turns.push({ speaker, start: w.start ?? 0, text: w.type === "spacing" ? "" : w.text });
    else last.text += w.text;
  }
  const label = (s: string) => `Speaker ${Number(/\d+/.exec(s)?.[0] ?? 0) + 1}`;
  return turns
    .filter((t) => t.text.trim())
    .map((t) => `[${clock(t.start)}] ${label(t.speaker)}: ${t.text.trim()}`)
    .join("\n");
}

/**
 * A recorded founder call to text, with speakers and times (ElevenLabs Scribe, diarized). Returns
 * the transcript and the call's length in seconds.
 */
export async function transcribeRecording(file: { filename: string; type: string; bytes: Uint8Array }, clock: (s: number) => string): Promise<{ text: string; seconds: number | null }> {
  if (e2eEnabled()) return { text: "[0:00] Speaker 1: Test mode. We closed the quarter at $2.4 million ARR and net retention is about 104%.\n[0:12] Speaker 2: What's slowing you down?\n[0:15] Speaker 1: Outbound pipeline has dried up since the summer.", seconds: 20 };
  if (!key()) throw new VoiceError("Transcription isn't switched on: add ELEVENLABS_API_KEY in Vercel, or paste the transcript instead.");
  const form = new FormData();
  form.set("model_id", process.env.ELEVENLABS_STT_MODEL || "scribe_v1");
  form.set("diarize", "true");
  form.set("timestamps_granularity", "word");
  form.set("tag_audio_events", "false");
  form.set("file", new Blob([file.bytes as BlobPart], { type: file.type || "audio/mpeg" }), file.filename);
  const res = await fetch(`${API}/speech-to-text`, { method: "POST", headers: { "xi-api-key": key() }, body: form });
  if (!res.ok) throw await failure(res, "transcribe the call");
  const json = (await res.json()) as { text?: string; words?: ScribeWord[] };
  const words = json.words ?? [];
  const seconds = words.reduce((m, w) => Math.max(m, w.end ?? 0), 0) || null;
  const text = words.length ? transcriptFromWords(words, clock) : (json.text ?? "").trim();
  if (!text) throw new VoiceError("No speech was found in the recording.");
  return { text, seconds: seconds === null ? null : Math.round(seconds) };
}
