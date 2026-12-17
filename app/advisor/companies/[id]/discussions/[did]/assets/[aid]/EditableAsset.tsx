"use client";

import { useRef, useState } from "react";
import { Check, Loader2, Pencil } from "lucide-react";
import { AssetView, type AssetEdit, type AssetPath } from "@/components/assets/AssetView";
import type { AssetContent } from "@/lib/assets";
import type { BlendedBrand } from "@/lib/brand-blend";
import { editAssetTextAction } from "../../../actions";

/**
 * The asset, edited in place (Dec 17, 2026): click any text on a page and type. Each change saves when
 * you leave the text; Revise is still there for bigger changes (new pages, a different structure).
 */
export function EditableAsset({ companyId, discussionId, assetId, initial, format, brand }: { companyId: string; discussionId: string; assetId: string; initial: AssetContent; format: "letter" | "slides"; brand: BlendedBrand | null }) {
  const [content, setContent] = useState(initial);
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "saved" | "error"; text?: string }>({ kind: "idle" });
  const queue = useRef(Promise.resolve());
  // Bumped when a save fails, so every field shows what's saved again.
  const [reset, setReset] = useState(0);

  function save(path: AssetPath, value: string) {
    setStatus({ kind: "saving" });
    // One save at a time, in order, so the last edit wins.
    queue.current = queue.current.then(async () => {
      const r = await editAssetTextAction(companyId, discussionId, assetId, path, value).catch(() => ({ ok: false as const, error: "Couldn't save. Check your connection and try again." }));
      if (r.ok) {
        setContent((c) => setIn(c, path, value));
        setStatus({ kind: "saved" });
      } else {
        setStatus({ kind: "error", text: r.error });
        setReset((n) => n + 1);
      }
    });
  }

  const edit: AssetEdit = (path, value) => save(path, value);
  edit!.version = reset;

  return (
    <div className="space-y-3">
      <div className="print:hidden flex items-center gap-2 text-xs" style={{ color: "var(--muted-foreground)" }} aria-live="polite">
        <Pencil size={13} aria-hidden /> Click any text on the page to edit it. Enter or clicking away saves; Escape undoes.
        {status.kind === "saving" && (
          <span className="flex items-center gap-1">
            <Loader2 size={12} className="animate-spin" aria-hidden /> Saving…
          </span>
        )}
        {status.kind === "saved" && (
          <span className="flex items-center gap-1" style={{ color: "var(--green)" }}>
            <Check size={12} aria-hidden /> Saved
          </span>
        )}
        {status.kind === "error" && (
          <span role="alert" style={{ color: "var(--red)" }}>
            {status.text}
          </span>
        )}
      </div>
      <AssetView content={content} format={format} brand={brand} edit={edit} />
    </div>
  );
}

/** The content with one piece of text set (or removed when emptied), as the server saved it. */
function setIn(content: AssetContent, path: AssetPath, value: string): AssetContent {
  const next = structuredClone(content) as unknown as Record<string | number, unknown>;
  let obj = next;
  for (const k of path.slice(0, -1)) obj = obj[k] as Record<string | number, unknown>;
  const key = path.at(-1)!;
  if (value) obj[key] = value;
  else delete obj[key];
  return next as unknown as AssetContent;
}
