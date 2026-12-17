import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { jsonIn } from "@/lib/ai/asset";
import { assetSchema } from "@/lib/assets";

describe("reading Rally's asset answer", () => {
  const doc = { title: "One-pager", client: "Co", pages: [{ theme: "light", headline: "H", blocks: [{ type: "text", body: "Hi" }] }] };
  it("reads plain JSON, fenced JSON, and JSON with stray text", () => {
    for (const text of [JSON.stringify(doc), "```json\n" + JSON.stringify(doc) + "\n```", "Here it is:\n" + JSON.stringify(doc) + "\nDone."]) {
      expect(assetSchema.safeParse(jsonIn(text)).success).toBe(true);
    }
  });
  it("returns null for anything else", () => {
    expect(jsonIn("no json here")).toBeNull();
    expect(jsonIn("{ broken")).toBeNull();
  });
});
