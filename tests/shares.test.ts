import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => ({ db: {}, schema: await import("@/lib/db/schema") }));
import { parseRecipients, shareEmail, shareUrl } from "@/lib/data/shares";
import { sendRallyEmail } from "@/lib/email";

describe("share recipients", () => {
  it("reads any separators, dedupes and lowercases", () => {
    expect(parseRecipients("Bill@Acme.com, jo@x.io;bill@acme.com\n<amy@y.co>")).toEqual({ emails: ["bill@acme.com", "jo@x.io", "amy@y.co"], invalid: [] });
    expect(parseRecipients("bill@acme, ok@x.io").invalid).toEqual(["bill@acme"]);
  });
});

describe("share email", () => {
  it("names the sender, the asset and growthgoaled.com, and escapes the note", () => {
    const m = shareEmail({ from: "Ryan Spillane", company: "Acme", title: "2027 Plan", kind: "One-pager", note: "<b>Hi</b>", url: "https://app.growthgoaled.com/share/abc" });
    expect(m.subject).toBe('Ryan Spillane shared "2027 Plan" with you');
    expect(m.html).toContain("&#60;b&#62;Hi&#60;/b&#62;");
    expect(m.text).toContain("growthgoaled.com");
    expect(m.html).toContain("https://app.growthgoaled.com/share/abc");
    expect(shareUrl("https://app.growthgoaled.com/", "t")).toBe("https://app.growthgoaled.com/share/t");
  });
});

describe("Rally emails", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("come from Rally by Growth Goaled, cc Ryan, and reply to the advisor", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendRallyEmail({ to: "bill@acme.com", subject: "s", html: "h", text: "t", replyTo: "advisor@growthgoaled.com" })).toEqual({ sent: true });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body).toMatchObject({ from: "Rally by Growth Goaled <rally@growthgoaled.com>", to: ["bill@acme.com"], cc: ["ryan.spillane@growthgoaled.com"], reply_to: "advisor@growthgoaled.com" });
  });
  it("doesn't cc Ryan on a message to Ryan", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendRallyEmail({ to: "Ryan.Spillane@growthgoaled.com", subject: "s", html: "h", text: "t" });
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body).cc).toBeUndefined();
  });
});
