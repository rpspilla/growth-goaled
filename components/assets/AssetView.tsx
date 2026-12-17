import type { CSSProperties, ReactNode } from "react";
import type { AssetBlock, AssetContent, AssetPage } from "@/lib/assets";
import type { BlendedBrand } from "@/lib/brand-blend";

/**
 * Renders an asset (lib/assets.ts) in the brand standard (lib/brand.ts): letter pages or 16:9
 * slides, print-ready (each page is one printed page). Pure markup from structured content; no HTML
 * from the model is ever rendered.
 */

const INK = "#141923";
const SIGNAL = "#38CF83";
const DEEP = "#277855";
const PAPER = "#F3F5F1";
const BODY = "#3D4452";
const MUTED = "#A5ADBE";
const RULE = "#D9DDD6";
const DARK_CARD = "#1C2230";

export const PAGE_SIZES = { letter: { w: 816, h: 1056, print: "8.5in 11in" }, slides: { w: 960, h: 540, print: "10in 5.625in" } } as const;

const serif: CSSProperties = { fontFamily: "var(--font-display)", fontWeight: 400, letterSpacing: "-0.01em" };
const mono: CSSProperties = { fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.18em", fontSize: 9 };

type Tone = { dark: boolean };
const accentOn = (t: Tone) => (t.dark ? SIGNAL : DEEP);
const textOn = (t: Tone) => (t.dark ? "#fff" : INK);
const bodyOn = (t: Tone) => (t.dark ? MUTED : BODY);
const cardOn = (t: Tone, highlight = false): CSSProperties =>
  highlight || t.dark ? { background: t.dark && !highlight ? DARK_CARD : INK, color: "#fff", borderRadius: 8, padding: 14 } : { background: "#fff", border: `1px solid ${RULE}`, borderRadius: 8, padding: 14 };

const grid = (n: number): CSSProperties => ({ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, Math.min(4, n))}, minmax(0, 1fr))`, gap: 10 });

function Paragraphs({ text, style }: { text?: string; style?: CSSProperties }) {
  if (!text) return null;
  return (
    <>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i} style={{ margin: i ? "6px 0 0" : 0, whiteSpace: "pre-line", ...style }}>
          {p}
        </p>
      ))}
    </>
  );
}

function Block({ b, tone, slide, brand }: { b: AssetBlock; tone: Tone; slide: boolean; brand: BlendedBrand | null }) {
  const edge = (hi: boolean): CSSProperties => (hi && brand?.custom ? { boxShadow: `inset 3px 0 0 ${brand.band}` } : {});
  const items = b.items ?? [];
  const small = { fontSize: slide ? 12 : 10.5, lineHeight: 1.45 };
  const heading = b.title && b.type !== "closing" ? <h3 style={{ ...serif, fontSize: slide ? 22 : 18, color: textOn(tone), margin: "0 0 8px" }}>{b.title}</h3> : null;
  let inner: ReactNode = null;
  switch (b.type) {
    case "text":
      inner = <Paragraphs text={b.body} style={{ ...small, color: bodyOn(tone) }} />;
      break;
    case "stats":
      inner = (
        <div style={grid(b.columns ?? items.length)}>
          {items.map((it, i) => (
            <div key={i} style={cardOn({ dark: true }, true)}>
              <div style={{ ...serif, fontSize: slide ? 40 : 32, color: SIGNAL, lineHeight: 1 }}>{it.value}</div>
              <div style={{ ...small, color: MUTED, marginTop: 6 }}>{it.body ?? it.title}</div>
            </div>
          ))}
        </div>
      );
      break;
    case "cards":
    case "pricing":
      inner = (
        <div style={grid(b.columns ?? items.length)}>
          {items.map((it, i) => {
            const hi = Boolean(it.highlight);
            const dark = hi || tone.dark;
            return (
              <div key={i} style={{ ...cardOn(tone, hi), ...edge(hi) }}>
                {it.eyebrow && <div style={{ ...mono, color: dark ? SIGNAL : DEEP, marginBottom: 6 }}>{it.eyebrow}</div>}
                {it.title && <div style={{ fontWeight: 600, fontSize: slide ? 15 : 12, color: dark ? "#fff" : INK }}>{it.title}</div>}
                {it.value && (
                  <div style={{ marginTop: 4 }}>
                    <span style={{ ...serif, fontSize: slide ? 40 : 34, color: dark ? SIGNAL : INK }}>{it.value}</span>
                    {it.unit && <span style={{ ...small, color: dark ? MUTED : BODY, marginLeft: 6 }}>{it.unit}</span>}
                  </div>
                )}
                {it.body && <Paragraphs text={it.body} style={{ ...small, color: dark ? MUTED : BODY, marginTop: 4 }} />}
              </div>
            );
          })}
        </div>
      );
      break;
    case "timeline":
    case "rows":
      inner = (
        <div style={{ borderTop: `1px solid ${tone.dark ? "#2A3242" : RULE}` }}>
          {items.map((it, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: b.type === "timeline" ? "70px 1fr" : "30% 1fr", gap: 12, padding: "7px 0", borderBottom: `1px solid ${tone.dark ? "#2A3242" : RULE}`, ...small }}>
              {b.type === "timeline" ? <span style={{ ...mono, color: bodyOn(tone), paddingTop: 2 }}>{it.when}</span> : <span style={{ fontWeight: 600, color: textOn(tone) }}>{it.title}</span>}
              <span style={{ color: bodyOn(tone) }}>
                {b.type === "timeline" && it.title && <b style={{ color: textOn(tone) }}>{it.title} </b>}
                {it.body ?? it.value}
              </span>
            </div>
          ))}
        </div>
      );
      break;
    case "steps":
      inner = (
        <div style={grid(b.columns ?? Math.min(4, items.length))}>
          {items.map((it, i) => {
            const hi = Boolean(it.highlight);
            return (
              <div key={i} style={{ ...cardOn(tone, hi), ...edge(hi) }}>
                <div style={{ ...serif, fontSize: slide ? 30 : 24, color: hi || tone.dark ? SIGNAL : DEEP, lineHeight: 1 }}>{String(i + 1).padStart(2, "0")}</div>
                {it.title && <div style={{ fontWeight: 600, fontSize: slide ? 14 : 11.5, marginTop: 6, color: hi || tone.dark ? "#fff" : INK }}>{it.title}</div>}
                {it.when && <div style={{ ...mono, marginTop: 3, color: hi || tone.dark ? MUTED : BODY }}>{it.when}</div>}
                {it.body && <div style={{ ...small, marginTop: 5, color: hi || tone.dark ? MUTED : BODY }}>{it.body}</div>}
              </div>
            );
          })}
        </div>
      );
      break;
    case "bullets":
      inner = (
        <ul style={{ margin: 0, paddingLeft: 16, ...small, color: bodyOn(tone) }}>
          {items.map((it, i) => (
            <li key={i} style={{ marginTop: i ? 3 : 0 }}>
              {it.title && <b style={{ color: textOn(tone) }}>{it.title}. </b>}
              {it.body}
            </li>
          ))}
        </ul>
      );
      break;
    case "compare": {
      const [from, to] = items;
      inner = (
        <div style={{ ...cardOn({ dark: true }, true), display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 16, padding: 18 }}>
          {[from, to].map((it, i) =>
            it ? (
              <div key={i} style={i === 1 ? { order: 3 } : undefined}>
                {it.eyebrow && <div style={{ ...mono, color: i ? SIGNAL : MUTED }}>{it.eyebrow}</div>}
                <div style={{ ...serif, fontSize: slide ? 44 : 36, color: i ? SIGNAL : "#fff", lineHeight: 1.05, marginTop: 4 }}>{it.value ?? it.title}</div>
                {it.body && <div style={{ ...small, color: MUTED, marginTop: 4 }}>{it.body}</div>}
              </div>
            ) : null,
          )}
          <div style={{ order: 2, color: SIGNAL, fontSize: 28 }}>→</div>
        </div>
      );
      break;
    }
    case "closing":
      inner = (
        <div style={{ ...cardOn({ dark: true }, true), display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: 20 }}>
          <div style={{ ...serif, fontSize: slide ? 26 : 20, color: "#fff", lineHeight: 1.2 }}>
            {b.title} {b.accent && <em style={{ color: SIGNAL }}>{b.accent}</em>}
          </div>
          {b.body && <Paragraphs text={b.body} style={{ ...small, color: MUTED, textAlign: "right" }} />}
        </div>
      );
      break;
  }
  return (
    <section style={{ marginTop: slide ? 14 : 16 }}>
      {heading}
      {inner}
    </section>
  );
}

/** The client's logo, small, in the running header or on the cover. */
function Logo({ brand, height }: { brand: BlendedBrand; height: number }) {
  if (!brand.logoUrl) return null;
  // eslint-disable-next-line @next/next/no-img-element -- the client's own logo, from their site; printed as is
  return <img src={brand.logoUrl} alt={`${brand.name} logo`} style={{ height, width: "auto", maxWidth: height * 4, objectFit: "contain", borderRadius: 3, background: "#fff", padding: 2 }} referrerPolicy="no-referrer" />;
}

function Page({ page, n, total, client, format, brand }: { page: AssetPage; n: number; total: number; client: string; format: "letter" | "slides"; brand: BlendedBrand | null }) {
  const size = PAGE_SIZES[format];
  const slide = format === "slides";
  const tone = { dark: page.theme === "dark" };
  const pad = slide ? 44 : 56;
  const headlineSize = page.cover ? (slide ? 52 : 50) : slide ? 34 : 27;
  return (
    <article
      className="asset-page"
      aria-label={`Page ${n} of ${total}`}
      style={{ width: size.w, height: size.h, background: tone.dark ? INK : PAPER, color: bodyOn(tone), padding: pad, boxSizing: "border-box", display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: "var(--font-sans)", position: "relative" }}
    >
      {brand?.custom && <div aria-hidden style={{ position: "absolute", top: 0, left: 0, right: 0, height: 5, background: `linear-gradient(90deg, ${brand.band} 0 70%, ${SIGNAL} 70% 100%)` }} />}
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", ...mono, color: bodyOn(tone), fontSize: 8 }}>
        {page.cover ? (
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ ...serif, textTransform: "none", letterSpacing: 0, fontSize: 18, color: "#fff" }}>Growth Goaled</span>
            {brand && (
              <>
                <span style={{ color: MUTED, fontSize: 14, letterSpacing: 0 }}>×</span>
                {brand.logoUrl ? <Logo brand={brand} height={22} /> : <span style={{ ...serif, textTransform: "none", letterSpacing: 0, fontSize: 18, color: brand.onInk }}>{brand.name}</span>}
              </>
            )}
          </span>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            Growth Goaled ×{brand?.logoUrl && <Logo brand={brand} height={12} />}
            <span style={brand?.custom ? { color: tone.dark ? brand.onInk : brand.onPaper } : undefined}>{client}</span>
          </span>
        )}
        <span>{page.cover ? page.eyebrow : `${String(n).padStart(2, "0")} / ${String(total).padStart(2, "0")}`}</span>
      </header>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: page.cover ? "center" : "flex-start", marginTop: page.cover ? 0 : slide ? 18 : 26 }}>
        {page.eyebrow && !page.cover && <div style={{ ...mono, color: accentOn(tone), marginBottom: 8 }}>{page.eyebrow}</div>}
        {page.cover && page.eyebrow && <div style={{ ...mono, color: brand?.custom ? brand.onInk : SIGNAL, marginBottom: 14 }}>{client}</div>}
        <h2 style={{ ...serif, fontSize: headlineSize, lineHeight: 1.05, color: textOn(tone), margin: 0 }}>
          {page.headline}
          {page.accent && (
            <>
              <br />
              <em style={{ color: accentOn(tone) }}>{page.accent}</em>
            </>
          )}
        </h2>
        {page.lede && <Paragraphs text={page.lede} style={{ fontSize: page.cover ? 13 : slide ? 13 : 11, lineHeight: 1.5, color: bodyOn(tone), marginTop: 12, maxWidth: page.cover ? "75%" : "100%" }} />}
        {page.blocks.map((b, i) => (
          <Block key={i} b={b} tone={tone} slide={slide} brand={brand} />
        ))}
      </div>
      {page.cover && (page.preparedFor || page.preparedBy || page.footer) && (
        <footer style={{ borderTop: `1px solid #2A3242`, paddingTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, fontSize: 10.5 }}>
          {page.preparedFor && (
            <div>
              <div style={{ ...mono, color: brand?.custom ? brand.onInk : SIGNAL, marginBottom: 4 }}>Prepared for</div>
              <div style={{ color: "#fff", whiteSpace: "pre-line" }}>{page.preparedFor}</div>
            </div>
          )}
          {page.preparedBy && (
            <div>
              <div style={{ ...mono, color: SIGNAL, marginBottom: 4 }}>Prepared by</div>
              <div style={{ color: "#fff", whiteSpace: "pre-line" }}>{page.preparedBy}</div>
            </div>
          )}
          {page.footer && <div style={{ gridColumn: "1 / -1", color: MUTED, borderTop: `1px solid #2A3242`, paddingTop: 10 }}>{page.footer}</div>}
        </footer>
      )}
    </article>
  );
}

export function AssetView({ content, format, brand = null }: { content: AssetContent; format: "letter" | "slides"; brand?: BlendedBrand | null }) {
  const total = content.pages.length;
  const size = PAGE_SIZES[format];
  return (
    <div className="asset-doc" style={{ display: "flex", flexDirection: "column", gap: 24, width: "fit-content" }}>
      <style>{`
        @media print {
          @page { size: ${size.print}; margin: 0; }
          body * { visibility: hidden; }
          .asset-doc, .asset-doc * { visibility: visible; }
          .asset-doc { position: absolute; left: 0; top: 0; gap: 0 !important; }
          .asset-page { break-after: page; box-shadow: none !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
        .asset-page { box-shadow: 0 4px 24px rgba(20,25,35,.12); }
      `}</style>
      {content.pages.map((p, i) => (
        <Page key={i} page={p} n={i + 1} total={total} client={content.client} format={format} brand={brand} />
      ))}
    </div>
  );
}
