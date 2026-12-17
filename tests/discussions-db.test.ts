/** Advisor discussions (Dec 17, 2026): content in, Rally answers, nothing reaches the founder (PGlite). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => ({ db: null as unknown as Record<string | symbol, unknown>, turns: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ get: vi.fn(), head: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { db: new Proxy({}, { get: (_t, p) => Reflect.get(h.db, p) }), schema };
});
vi.mock("@/lib/ai/discussion", async (orig) => {
  const real = await orig<typeof import("@/lib/ai/discussion")>();
  return {
    ...real,
    discussionTurn: vi.fn(async (input: Parameters<typeof real.discussionTurn>[0]) => {
      h.turns.push(input);
      return { reply: `Read ${input.sources.map((s) => s.name).join(", ")}`, model: "test", tokensIn: 1, tokensOut: 1 };
    }),
  };
});

import { schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { addLinkSource, addTextSource, createDiscussion, deleteDiscussion, getDiscussion, listDiscussions, removeSource, sendDiscussionMessage } from "@/lib/data/discussions";
import { listConversations } from "@/lib/data/chat";

type DB = typeof import("@/lib/db").db;
const db = () => h.db as unknown as DB;
let advisor: User;
let co: Company;
let other: Company;

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const instance = drizzle(new PGlite(), { schema: await import("@/lib/db/schema") });
  await migrate(instance, { migrationsFolder: "drizzle" });
  h.db = instance as unknown as Record<string | symbol, unknown>;
}, 60_000);

beforeEach(async () => {
  h.turns = [];
  for (const t of [schema.advisorDiscussions, schema.documents, schema.conversations, schema.events, schema.companies, schema.users]) await db().delete(t);
  [advisor] = (await db().insert(schema.users).values({ email: "a@gg.test", authUserId: "a", role: "advisor", name: "Ava" }).returning()) as [User];
  [co, other] = (await db().insert(schema.companies).values([{ name: "Co", advisorId: advisor.id }, { name: "Other", advisorId: advisor.id }]).returning()) as [Company, Company];
});

const page = (html: string, status = 200, headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" }) => new Response(html, { status, headers });

describe("advisor discussions", () => {
  it("adds pasted text and a web page, answers with both, and keeps the thread", async () => {
    const id = await createDiscussion(advisor, co);
    expect(await addTextSource(advisor, co, id, "Churn rose to 4% in Q3 because onboarding slipped.", "Email from the CFO")).toMatchObject({ ok: true });
    const fetchImpl = vi.fn(async () => page(`<title>Pricing teardown</title><main><p>${"Competitor pricing moved to usage-based billing for mid-market accounts. ".repeat(2)}</p></main>`));
    expect(await addLinkSource(advisor, co, id, "https://blog.example.com/pricing", fetchImpl as unknown as typeof fetch)).toMatchObject({ ok: true });

    expect(await sendDiscussionMessage(advisor, co, id, "What does this mean for Co?")).toEqual({ ok: true });
    const turn = h.turns[0] as { sources: { name: string; text: string }[]; history: { role: string; content: string; author: string | null }[]; company: { name: string } };
    expect(turn.company.name).toBe("Co");
    expect(turn.sources.map((s) => s.name)).toEqual(["Email from the CFO", "Pricing teardown"]);
    expect(turn.sources[1]!.text).toContain("usage-based billing");
    expect(turn.history).toEqual([{ role: "user", content: "What does this mean for Co?", author: "Ava" }]);

    const view = (await getDiscussion(co, id))!;
    expect(view.discussion.title).toBe("Email from the CFO");
    expect(view.messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "What does this mean for Co?"],
      ["assistant", "Read Email from the CFO, Pricing teardown"],
    ]);

    // A follow-up carries the earlier turns.
    await sendDiscussionMessage(advisor, co, id, "And for hiring?");
    expect((h.turns[1] as { history: unknown[] }).history).toHaveLength(3);
  });

  it("refuses links into private networks, including via a redirect", async () => {
    const id = await createDiscussion(advisor, co);
    expect(await addLinkSource(advisor, co, id, "http://169.254.169.254/latest/meta-data")).toMatchObject({ ok: false });
    const redirecting = vi.fn(async () => page("", 302, { location: "http://127.0.0.1:8080/admin" }));
    expect(await addLinkSource(advisor, co, id, "https://short.example.com/x", redirecting as unknown as typeof fetch)).toMatchObject({ ok: false, error: expect.stringMatching(/redirects somewhere/) });
    const signin = vi.fn(async () => page("no", 403));
    expect(await addLinkSource(advisor, co, id, "https://app.example.com/doc", signin as unknown as typeof fetch)).toMatchObject({ ok: false, error: expect.stringMatching(/sign-in/) });
    expect((await getDiscussion(co, id))!.sources).toHaveLength(0);
  });

  it("is scoped to its company and never touches the founder's conversations or documents", async () => {
    const id = await createDiscussion(advisor, co);
    await addTextSource(advisor, co, id, "Private notes about the founder's plan.");
    await sendDiscussionMessage(advisor, co, id, "Thoughts?");
    expect(await getDiscussion(other, id)).toBeNull();
    expect(await addTextSource(advisor, other, id, "x")).toMatchObject({ ok: false });
    expect(await sendDiscussionMessage(advisor, other, id, "x")).toMatchObject({ ok: false });
    expect(await listDiscussions(other)).toHaveLength(0);
    expect(await listConversations(co)).toHaveLength(0);
    expect(await db().select().from(schema.documents).where(eq(schema.documents.companyId, co.id))).toHaveLength(0);
  });

  it("removes content and deletes discussions", async () => {
    const id = await createDiscussion(advisor, co);
    await addTextSource(advisor, co, id, "One");
    const src = (await getDiscussion(co, id))!.sources[0]!;
    expect(await removeSource(other, id, src.id)).toBe(false);
    expect(await removeSource(co, id, src.id)).toBe(true);
    expect(await deleteDiscussion(other, id)).toBe(false);
    expect(await deleteDiscussion(co, id)).toBe(true);
    expect(await listDiscussions(co)).toHaveLength(0);
  });

  it("asks for content and messages that make sense", async () => {
    const id = await createDiscussion(advisor, co);
    expect(await addTextSource(advisor, co, id, "   ")).toMatchObject({ ok: false });
    expect(await sendDiscussionMessage(advisor, co, id, "")).toMatchObject({ ok: false });
    expect(await addLinkSource(advisor, co, id, "not a link")).toMatchObject({ ok: false });
  });

  it("opens links typed into a message and tells Rally which couldn't be opened", async () => {
    const id = await createDiscussion(advisor, co);
    const fetchImpl = vi.fn(async (url: URL) =>
      String(url).includes("private.example.com") ? page("", 403) : page(`<title>ValueChaser overview</title><main><p>${"Turns spend data into a sized value case for procurement teams. ".repeat(2)}</p></main>`),
    );
    const before = h.turns.length;
    expect(await sendDiscussionMessage(advisor, co, id, "Look at https://valuechaser.ai/overview. and https://private.example.com/deck", { fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual({ ok: true });
    const turn = h.turns[before] as { sources: { name: string }[]; history: { content: string }[] };
    expect(turn.sources.map((s) => s.name)).toEqual(["ValueChaser overview"]);
    const last = turn.history.at(-1)!.content;
    expect(last).toContain("Opened https://valuechaser.ai/overview and added it to the content.");
    expect(last).toMatch(/Couldn't open https:\/\/private\.example\.com\/deck: .*sign-in/);
    expect((await getDiscussion(co, id))!.sources.map((s) => s.kind)).toEqual(["link"]);

    // The same link again isn't fetched or added twice.
    fetchImpl.mockClear();
    await sendDiscussionMessage(advisor, co, id, "Again: https://valuechaser.ai/overview", { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await getDiscussion(co, id))!.sources).toHaveLength(1);
  });
});

