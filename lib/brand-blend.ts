/**
 * Co-branding (Dec 17, 2026): a portfolio company's colour blended into Growth Goaled's system.
 * Growth Goaled keeps the frame (ink, paper, type, the green italic emphasis); the client's colour
 * marks what's theirs (a band on each page, their name, "Prepared for", the highlighted card's edge),
 * adjusted where needed so text in it stays readable on paper and on ink.
 */

export type ClientBrand = { name: string; color: string | null; logoUrl: string | null };
export type BlendedBrand = { name: string; logoUrl: string | null; band: string; onPaper: string; onInk: string; custom: boolean };

const INK = "#141923";
const PAPER = "#F3F5F1";
const GG = { band: "#38CF83", onPaper: "#277855", onInk: "#38CF83" };

/** "#abc", "abc", "#AABBCC" → "#aabbcc"; null when it isn't a hex colour. */
export function normalizeHex(raw: string | null | undefined): string | null {
  const m = raw?.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1]!.toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join("") : h}`;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** Moves the colour toward black or white in small steps until it reads at `ratio` against `bg`. */
function readableOn(hex: string, bg: string, ratio: number): string {
  if (contrast(hex, bg) >= ratio) return hex;
  const target = luminance(bg) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  const base = rgb(hex);
  for (let t = 0.05; t <= 1; t += 0.05) {
    const c = toHex(base.map((v, i) => v + (target[i]! - v) * t));
    if (contrast(c, bg) >= ratio) return c;
  }
  return luminance(bg) > 0.5 ? INK : "#ffffff";
}

/** A colour that's really a brand colour: not near-white or near-black (sites often declare those as theme colours). */
export function usableBrandColor(raw: string | null | undefined): string | null {
  const hex = normalizeHex(raw);
  if (!hex) return null;
  const l = luminance(hex);
  return l > 0.85 || l < 0.012 ? null : hex;
}

/** The client's brand as the asset uses it; Growth Goaled's greens where the client has no colour. */
export function blendBrand(brand: ClientBrand | null): BlendedBrand | null {
  if (!brand) return null;
  const color = usableBrandColor(brand.color);
  if (!color) return { name: brand.name, logoUrl: brand.logoUrl, ...GG, custom: false };
  return { name: brand.name, logoUrl: brand.logoUrl, band: color, onPaper: readableOn(color, PAPER, 4.5), onInk: readableOn(color, INK, 4.5), custom: true };
}

/** An https logo address (or null); anything else isn't shown. */
export function safeLogoUrl(raw: string | null | undefined): string | null {
  try {
    const u = new URL(raw?.trim() ?? "");
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
