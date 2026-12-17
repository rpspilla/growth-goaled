import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { clip, discussionContentType, discussionFileProblem, discussionTitle, docxText, htmlToText, pptxText, publicLink, messageLinks } from "@/lib/discussions";

const docx = (body: string) => zipSync({ "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`) });
const p = (...runs: string[]) => `<w:p><w:pPr/>${runs.map((r) => `<w:r><w:t xml:space="preserve">${r}</w:t></w:r>`).join("")}</w:p>`;

describe("discussion content readers", () => {
  it("reads a Word document paragraph by paragraph, decoding entities", () => {
    expect(docxText(docx(p("Q4 ", "pipeline review") + p("Win rate &amp; ACV &lt;up&gt;") + "<w:p/>"))).toBe("Q4 pipeline review\nWin rate & ACV <up>");
  });

  it("reads a PowerPoint deck in slide order, with speaker notes", () => {
    const slide = (t: string) => strToU8(`<p:sld xmlns:a="a"><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`);
    const deck = zipSync({
      "ppt/slides/slide10.xml": slide("Ten"),
      "ppt/slides/slide2.xml": slide("Two"),
      "ppt/slides/slide1.xml": slide("One"),
      "ppt/notesSlides/notesSlide2.xml": strToU8(`<p:notes xmlns:a="a"><a:p><a:r><a:t>Say the number</a:t></a:r></a:p><a:p><a:r><a:t>2</a:t></a:r></a:p></p:notes>`),
    });
    expect(pptxText(deck)).toBe("## Slide 1\nOne\n\n## Slide 2\nTwo\n[Speaker notes] Say the number\n\n## Slide 10\nTen");
  });

  it("explains files it can't open", () => {
    expect(() => docxText(strToU8("not a zip"))).toThrow(/couldn't be opened/);
    expect(() => pptxText(zipSync({ "x.txt": strToU8("hi") }))).toThrow(/PowerPoint/);
  });

  it("turns a web page into readable text and keeps its title", () => {
    const html = `<html><head><title>  Pricing &amp; Plans </title><style>.x{}</style></head><body><nav>Menu</nav><h1>Plans</h1><p>Starter is $49&nbsp;a month.</p><script>track()</script><ul><li>One</li><li>Two</li></ul><footer>©</footer></body></html>`;
    expect(htmlToText(html)).toEqual({ title: "Pricing & Plans", text: "Plans\nStarter is $49 a month.\n- One\n- Two" });
  });
});

describe("what can be dropped in", () => {
  it("knows file types by name when the browser doesn't say", () => {
    expect(discussionContentType("deck.pptx", "")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(discussionContentType("notes.md", "application/octet-stream")).toBe("text/markdown");
    expect(discussionContentType("a.pdf", "application/pdf")).toBe("application/pdf");
  });

  it("says why a file can't be discussed", () => {
    expect(discussionFileProblem("a.pdf", "application/pdf", 1000)).toBeNull();
    expect(discussionFileProblem("old.ppt", "application/vnd.ms-powerpoint", 1000)).toMatch(/pptx or PDF/);
    expect(discussionFileProblem("big.pdf", "application/pdf", 21 * 1024 * 1024)).toMatch(/20 MB/);
    expect(discussionFileProblem("shot.png", "image/png", 6 * 1024 * 1024)).toMatch(/5 MB/);
    expect(discussionFileProblem("x.zip", "application/zip", 10)).toMatch(/Rally can read/);
  });

  it("only follows public web links", () => {
    expect(publicLink("https://www.example.com/report?x=1")?.hostname).toBe("www.example.com");
    for (const bad of ["ftp://example.com/a", "http://localhost:3000", "https://10.0.0.5/x", "http://169.254.169.254/latest", "https://[::1]/", "https://intranet/", "https://box.internal/x", "https://user:pw@example.com", "https://example.com:8443/", "not a url"]) {
      expect(publicLink(bad), bad).toBeNull();
    }
  });

  it("titles and clips", () => {
    expect(discussionTitle("  Board   deck\nQ4 ")).toBe("Board deck Q4");
    expect(discussionTitle("x".repeat(100))).toHaveLength(78);
    expect(clip("abcdef", 3)).toMatch(/^abc\n\n\[Truncated/);
  });
});

describe("messageLinks", () => {
  it("finds links in a message, without sentence punctuation, each once", () => {
    const msg = "Please take a look at this company: https://valuechaser.ai/overview.\n\nMore here https://valuechaser.ai/overview and (see https://acme.com/a_(b)), also https://x.com/p?q=1!";
    expect(messageLinks(msg)).toEqual(["https://valuechaser.ai/overview", "https://acme.com/a_(b)", "https://x.com/p?q=1"]);
  });
  it("keeps to three links and ignores text without any", () => {
    expect(messageLinks("a https://a.com b https://b.com c https://c.com d https://d.com")).toHaveLength(3);
    expect(messageLinks("no links, just www.acme.com")).toEqual([]);
  });
});

