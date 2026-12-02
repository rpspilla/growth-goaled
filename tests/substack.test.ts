/** Substack posts → SubstackPost: the export, the feed, text cleanup, addresses, what to import (lib/substack). */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { tidy, type ExtractedRecord } from "@/lib/ai/substack";
import { distinctTitles, htmlToText, linkTitleFor, MAX_POST_CHARS, postKeyOf, postsFromExport, postsFromFeed, postsToImport, publicationOrigin, recordSourceKey, slugFromUrl, SubstackError, type SubstackPost } from "@/lib/substack";

const long = (s: string) => `${s} `.repeat(60);
const CSV = [
  "post_id,post_date,is_published,email_sent_at,inbox_sent_at,type,audience,title,subtitle,podcast_url",
  `101.when-to-hire-your-first-ae,2026-03-04T12:00:00.000Z,true,,,newsletter,everyone,"When to hire your first AE","Not before you, the founder, can close",`,
  `102.pricing-is-a-sales-problem,2026-05-01T12:00:00.000Z,true,,,newsletter,only_paid,"Pricing is a sales problem",,`,
  `103.draft-post,2026-06-01T12:00:00.000Z,false,,,newsletter,everyone,"Draft",,`,
  `104.episode-1,2026-06-02T12:00:00.000Z,true,,,podcast,everyone,"Episode 1",,https://x/ep.mp3`,
].join("\n");
const exportFiles = (): Record<string, string> => ({
  "posts.csv": CSV,
  "posts/101.when-to-hire-your-first-ae.html": `<p>${long("Hire an AE only after you have closed ten deals yourself.")}</p><div class="subscription-widget-wrap"><div class="subscription-widget">Subscribe now</div></div>`,
  "posts/102.pricing-is-a-sales-problem.html": `<h2>Why</h2><p>${long("Most pricing problems are discovery problems.")}</p>`,
  "posts/103.draft-post.html": "<p>Not published.</p>",
  "posts/104.episode-1.html": "<p>Audio.</p>",
});

const FEED = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Ryan on Revenue</title>
<item><title><![CDATA[When to hire your first AE]]></title><link>https://ryan.substack.com/p/when-to-hire-your-first-ae</link><pubDate>Wed, 04 Mar 2026 12:00:00 GMT</pubDate><description><![CDATA[Not before you can close]]></description><content:encoded><![CDATA[<p>${long("Hire an AE only after ten founder-closed deals.")}</p>]]></content:encoded></item>
<item><title>Churn is a sales problem &amp; a CS problem</title><link>https://ryan.substack.com/p/churn-is-a-sales-problem?utm_source=rss</link><pubDate>Thu, 07 May 2026 12:00:00 GMT</pubDate><description>&lt;p&gt;Short teaser&lt;/p&gt;</description></item>
</channel></rss>`;

describe("htmlToText", () => {
  it("keeps headings, paragraphs and list items on their own lines, and drops widgets and markup", () => {
    const t = htmlToText(`<h2>The rule</h2><p>Close ten deals&nbsp;first.<br>Then hire.</p><ul><li>One AE</li><li>Not a VP</li></ul><div class="subscription-widget">Subscribe</div><script>x()</script><p>It&#8217;s &amp; it&#x2019;s</p>`);
    expect(t).toBe("## The rule\n\nClose ten deals first.\nThen hire.\n\n• One AE\n\n• Not a VP\n\nIt’s & it’s");
  });
});

describe("the Substack export", () => {
  it("reads published newsletter posts with their slug, date, paid flag and address", () => {
    const posts = postsFromExport(exportFiles(), "https://ryan.substack.com");
    expect(posts.map((p) => p.key)).toEqual(["when-to-hire-your-first-ae", "pricing-is-a-sales-problem"]);
    expect(posts[0]).toMatchObject({ title: "When to hire your first AE", subtitle: "Not before you, the founder, can close", url: "https://ryan.substack.com/p/when-to-hire-your-first-ae", date: "2026-03-04T12:00:00.000Z", paid: false });
    expect(posts[0]!.text).toContain("Hire an AE only after you have closed ten deals yourself.");
    expect(posts[0]!.text).not.toContain("Subscribe now");
    expect(posts[1]).toMatchObject({ paid: true, url: "https://ryan.substack.com/p/pricing-is-a-sales-problem" });
    expect(postsFromExport(exportFiles())[0]!.url).toBeNull();
  });

  it("reads the files out of a real .zip, including inside a top folder", () => {
    const zip = zipSync(Object.fromEntries(Object.entries(exportFiles()).map(([p, c]) => [`export-ryan/${p}`, strToU8(c)])));
    const files = Object.fromEntries(Object.entries(unzipSync(zip)).map(([p, b]) => [p, strFromU8(b)]));
    expect(postsFromExport(files)).toHaveLength(2);
  });

  it("explains what's wrong with a file that isn't an export", () => {
    expect(() => postsFromExport({ "notes.txt": "hi" })).toThrow(SubstackError);
    expect(() => postsFromExport({ "notes.txt": "hi" })).toThrow(/Settings → Exports/);
    expect(() => postsFromExport({ "posts.csv": "title\nx" })).toThrow(/post_id/);
  });

  it("caps very long posts", () => {
    const files = { "posts.csv": "post_id,is_published,type,title\n1.big,true,newsletter,Big", "posts/1.big.html": `<p>${"word ".repeat(20_000)}</p>` };
    const [p] = postsFromExport(files);
    expect(p!.text.length).toBeLessThan(MAX_POST_CHARS + 100);
    expect(p!.text).toMatch(/shortened for import/);
  });
});

describe("the feed", () => {
  it("reads posts with full text, or the description when the feed has no content", () => {
    const posts = postsFromFeed(FEED);
    expect(posts.map((p) => p.key)).toEqual(["when-to-hire-your-first-ae", "churn-is-a-sales-problem"]);
    expect(posts[0]).toMatchObject({ title: "When to hire your first AE", url: "https://ryan.substack.com/p/when-to-hire-your-first-ae", date: "2026-03-04T12:00:00.000Z" });
    expect(posts[0]!.text).toContain("ten founder-closed deals");
    expect(posts[1]).toMatchObject({ title: "Churn is a sales problem & a CS problem", text: "Short teaser" });
    expect(() => postsFromFeed("<html><body>Not found</body></html>")).toThrow(SubstackError);
  });

  it("gives a post the same key from the feed as from the export", () => {
    expect(postsFromFeed(FEED)[0]!.key).toBe(postsFromExport(exportFiles())[0]!.key);
  });
});

describe("addresses", () => {
  it("accepts a publication's address however it's typed", () => {
    expect(publicationOrigin("ryan.substack.com")).toBe("https://ryan.substack.com");
    expect(publicationOrigin(" https://Ryan.Substack.com/p/some-post?x=1 ")).toBe("https://ryan.substack.com");
    expect(publicationOrigin("http://news.example.com/")).toBe("https://news.example.com");
  });

  it("refuses anything that isn't a public publication address", () => {
    for (const bad of ["", "localhost", "http://127.0.0.1/feed", "https://10.0.0.1", "intranet", "ftp://x.com", "https://substack.com", "https://api.internal", "[::1]"]) expect(publicationOrigin(bad), bad).toBeNull();
  });

  it("finds a post's slug in its address", () => {
    expect(slugFromUrl("https://ryan.substack.com/p/When-To-Hire?utm=x")).toBe("when-to-hire");
    expect(slugFromUrl("https://ryan.substack.com/archive")).toBeNull();
  });
});

describe("what to import", () => {
  const post = (key: string, text: string, date: string | null = null): SubstackPost => ({ key, title: key, subtitle: "", url: null, date, text, paid: false });
  it("skips posts already imported, too short, or listed twice; newest first", () => {
    const body = long("Close ten deals yourself before you hire.");
    const r = postsToImport([post("a", body, "2026-01-01"), post("b", "Short.", "2026-02-01"), post("c", body, "2026-03-01"), post("a", body), post("d", body, "2026-02-15")], new Set(["d"]));
    expect(r.toImport.map((p) => p.key)).toEqual(["c", "a"]);
    expect(r).toMatchObject({ already: 1, tooShort: 1 });
  });

  it("recognises a post from its records' source keys", () => {
    expect(recordSourceKey("when-to-hire", 2)).toBe("substack:when-to-hire:2");
    expect(postKeyOf("substack:when-to-hire:2")).toBe("when-to-hire");
    expect(postKeyOf("GG-001")).toBeNull();
    expect(postKeyOf(null)).toBeNull();
  });
});

describe("tidying extracted records", () => {
  it("keeps only known expertise and stages, dedupes tags, drops empty records, caps at 8", () => {
    const r: ExtractedRecord = { type: "perspective", title: " When to hire ", content: "Close ten deals yourself before hiring an AE; then hire one.", tags: ["First AE", "first ae", "", "vp of sales"], expertise: ["Sales Hiring", "astrology"], stages: ["seed", "Series Z"], evidence: "experience" };
    const [t] = tidy([r]);
    expect(t).toMatchObject({ title: "When to hire", tags: ["first ae", "vp of sales"], expertise: ["sales hiring"], stages: ["Seed"] });
    expect(tidy([{ ...r, content: "Too short." }])).toEqual([]);
    expect(tidy(Array.from({ length: 12 }, () => r))).toHaveLength(8);
  });
});

describe("link titles for a series", () => {
  const p = (key: string, title: string, subtitle = ""): SubstackPost => ({ key, title, subtitle, url: null, date: null, text: "x", paid: false });
  it("tells apart posts that share a title, by subtitle, and leaves unique titles alone", () => {
    const [a, b, c, solo] = distinctTitles([p("s1", "A Standup Series", "Pipeline scrubs"), p("s2", "a standup  series", "Outbound in 2026"), p("s3", "A Standup Series"), p("one", "Paint the House Better", "Why")]);
    expect(linkTitleFor(a!, "How to run a pipeline scrub")).toBe("A Standup Series: Pipeline scrubs");
    expect(linkTitleFor(b!, "Human SDR or AI SDR")).toBe("a standup  series: Outbound in 2026");
    // No subtitle: each record's link adds what that record is about.
    expect(linkTitleFor(c!, "How to keep sales going in summer")).toBe("A Standup Series: How to keep sales going in summer");
    expect(solo).toEqual(p("one", "Paint the House Better", "Why"));
    expect(linkTitleFor(solo!, "Anything")).toBe("Paint the House Better");
  });

  it("keeps link titles short", () => {
    const [a] = distinctTitles([p("s1", "Series", "x".repeat(400)), p("s2", "Series", "y")]);
    expect(linkTitleFor(a!, "r").length).toBe(160);
  });
});
