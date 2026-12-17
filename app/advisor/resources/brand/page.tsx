import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { standardResource } from "@/lib/data/resources";
import { LAYOUT, PALETTE, PROPOSAL_SECTIONS, TYPE, VOICE } from "@/lib/brand";

export const metadata = { title: "Brand guideline · Resource library" };

const INK = "#141923";
const SIGNAL = "#38CF83";
const DEEP = "#277855";
const PAPER = "#F3F5F1";
const BODY = "#3D4452";
const RULE = "#D9DDD6";
const label = "font-mono text-[10px] uppercase tracking-[0.18em]";

/** The brand and proposal standard (Dec 17, 2026), set in its own style. Staff only. */
export default async function BrandPage() {
  await requireRole(["advisor", "admin"]);
  const proposal = await standardResource("proposal");

  return (
    <div className="page space-y-6 max-w-5xl">
      <Link href="/advisor/resources" className="link text-sm">
        ← Resource library
      </Link>

      {/* Cover, in the proposal's style */}
      <section className="rounded-2xl p-10 space-y-5" style={{ background: INK, color: "#fff" }}>
        <div className={label} style={{ color: SIGNAL }}>
          Growth Goaled · Brand guideline
        </div>
        <h1 className="font-display text-5xl leading-[1.05]">
          One look, one voice.
          <br />
          <em style={{ color: SIGNAL }}>Every client document.</em>
        </h1>
        <p className="text-sm max-w-xl" style={{ color: "#A5ADBE" }}>
          Taken from the standard proposal. Use it for proposals, one-pagers, plans and decks, whether you build them by hand or with Rally.
          {proposal && (
            <>
              {" "}
              <a href={`/api/resources/${proposal.id}`} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: SIGNAL }}>
                Open the standard proposal
              </a>
              .
            </>
          )}
        </p>
      </section>

      <div className="rounded-2xl p-8 space-y-10" style={{ background: PAPER, color: BODY }}>
        <section aria-labelledby="palette" className="space-y-4">
          <div className={label} style={{ color: DEEP }} id="palette">
            Palette
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {PALETTE.map((s) => (
              <div key={s.hex} className="rounded-xl overflow-hidden border bg-white" style={{ borderColor: RULE }}>
                <div className="h-20 flex items-end p-3" style={{ background: s.hex, color: s.onDark ? "#fff" : INK }}>
                  <span className="font-mono text-xs">{s.hex}</span>
                </div>
                <div className="p-3">
                  <div className="text-sm font-semibold" style={{ color: INK }}>{s.name}</div>
                  <div className="text-xs mt-0.5">{s.use}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="type" className="space-y-4">
          <div className={label} style={{ color: DEEP }} id="type">
            Typography
          </div>
          <div className="space-y-3">
            {TYPE.map((t) => (
              <div key={t.role} className="rounded-xl bg-white border p-5 grid md:grid-cols-[10rem_1fr] gap-4" style={{ borderColor: RULE }}>
                <div>
                  <div className={label} style={{ color: DEEP }}>{t.role}</div>
                  <div className="text-sm font-semibold mt-1" style={{ color: INK }}>{t.font}</div>
                </div>
                <div className="space-y-2">
                  {t.role === "Display" ? (
                    <p className="font-display text-3xl leading-tight" style={{ color: INK }}>
                      A clear headline. <em style={{ color: DEEP }}>Its second line in italic green.</em>
                    </p>
                  ) : t.role === "Label" ? (
                    <p className={label} style={{ color: INK }}>{t.sample}</p>
                  ) : (
                    <p className="text-base" style={{ color: INK }}>{t.sample}</p>
                  )}
                  <p className="text-xs">{t.rules}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="components" className="space-y-4">
          <div className={label} style={{ color: DEEP }} id="components">
            Building blocks
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            <div className="rounded-xl p-4" style={{ background: INK }}>
              <div className="font-display text-4xl" style={{ color: SIGNAL }}>$4.2M</div>
              <div className="text-xs mt-1" style={{ color: "#A5ADBE" }}>Figure card: a big serif number and a one-line caption</div>
            </div>
            <div className="rounded-xl p-4 bg-white border" style={{ borderColor: RULE }}>
              <div className={label} style={{ color: DEEP }}>Phase 1 · Dates</div>
              <div className="text-sm font-semibold mt-2" style={{ color: INK }}>Card title</div>
              <div className="text-xs mt-1">Two short lines of what it is and what the client gets.</div>
            </div>
            <div className="rounded-xl bg-white border divide-y text-xs" style={{ borderColor: RULE }}>
              {["JUL", "AUG", "SEP"].map((m, i) => (
                <div key={m} className="p-3 grid grid-cols-[3rem_1fr] gap-2" style={{ borderColor: RULE }}>
                  <span className={label}>{m}</span>
                  <span>
                    <b style={{ color: INK }}>{["Baseline.", "The plan.", "First hire."][i]}</b> One sentence on what was done.
                  </span>
                </div>
              ))}
            </div>
          </div>
          <ul className="space-y-1.5 text-sm list-disc pl-5">
            {LAYOUT.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="structure" className="space-y-4">
          <div className={label} style={{ color: DEEP }} id="structure">
            Proposal structure · seven pages
          </div>
          <ol className="rounded-xl bg-white border divide-y" style={{ borderColor: RULE }}>
            {PROPOSAL_SECTIONS.map((s) => (
              <li key={s.n} className="p-4 grid grid-cols-[3rem_12rem_1fr] gap-3 text-sm" style={{ borderColor: RULE }}>
                <span className="font-display text-2xl" style={{ color: DEEP }}>{String(s.n).padStart(2, "0")}</span>
                <span className="font-semibold" style={{ color: INK }}>{s.title}</span>
                <span>{s.content}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="voice" className="space-y-3">
          <div className={label} style={{ color: DEEP }} id="voice">
            Voice
          </div>
          <ul className="space-y-1.5 text-sm list-disc pl-5">
            {VOICE.map((v) => (
              <li key={v}>{v}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
