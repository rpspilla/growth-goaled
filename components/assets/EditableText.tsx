"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Text on an asset page that you click and type into (Dec 17, 2026). Its text is set from `value`
 * directly, not as React children, so typing in place never fights React's own copy of the page.
 * Enter finishes a one-line field; Escape puts the text back. Only plain text is taken, never pasted HTML.
 */
export function EditableText({ value, label, multiline, required, onSave, version }: { value: string; label: string; multiline: boolean; required: boolean; onSave: (value: string) => void; version?: number }) {
  const el = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const node = el.current;
    if (node && document.activeElement !== node) node.textContent = value;
  }, [value, version]);
  return (
    <span
      ref={el}
      contentEditable="plaintext-only"
      role="textbox"
      aria-multiline={multiline}
      aria-label={label}
      className="asset-editable"
      style={{ whiteSpace: multiline ? "pre-wrap" : undefined, outline: "none" }}
      onPaste={(e) => {
        // Browsers without plain-text editing would keep formatting: insert the text only.
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.textContent = value;
          e.currentTarget.blur();
        } else if (e.key === "Enter" && !multiline) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = (e.currentTarget.innerText ?? "").replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
        if (required && !next) {
          e.currentTarget.textContent = value;
          return;
        }
        if (next !== value.trim()) onSave(next);
      }}
    />
  );
}
