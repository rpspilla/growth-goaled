/**
 * Growth Goaled's brand and proposal standard (Dec 17, 2026), taken from the standard proposal in the
 * resource library: a 2027 annual growth plan proposal, letter size, seven pages. Shown on the brand
 * guideline page and given to Rally when an advisor drafts client documents, so they come out the
 * same way. No client details here (this file is in a public repository); the proposal itself is a
 * private file in the library.
 */

/** dark: the swatch is dark, so its label is set in white. */
export type Swatch = { name: string; hex: string; use: string; onDark?: boolean };

export const PALETTE: Swatch[] = [
  { name: "Ink", hex: "#141923", use: "Cover and dark pages, dark cards, headline text on light pages", onDark: true },
  { name: "Signal green", hex: "#38CF83", use: "Accent on dark: italic headline phrase, eyebrow labels, big figures, arrows" },
  { name: "Deep green", hex: "#277855", use: "Accent on light: the italic second line of each headline, eyebrow labels", onDark: true },
  { name: "Paper", hex: "#F3F5F1", use: "Background of every light page" },
  { name: "Card", hex: "#FFFFFF", use: "Cards and tables on paper" },
  { name: "Body", hex: "#3D4452", use: "Body copy on light pages", onDark: true },
  { name: "Muted", hex: "#A5ADBE", use: "Secondary text on dark pages (subtitles, captions)" },
  { name: "Rule", hex: "#D9DDD6", use: "Hairlines between rows, card borders" },
];

export const TYPE = [
  { role: "Display", font: "Instrument Serif", sample: "A clear headline. Its second line in italic green.", rules: "Headlines and big numbers. Two lines: a plain statement, then an italic line in green that turns it into the point. Sentence case. Large on the cover (about 48 pt), about 24 pt on inside pages." },
  { role: "Body", font: "Inter", sample: "Body copy is short, plain and specific.", rules: "Body copy at 9–10 pt, regular; semibold for row labels and card titles. Short paragraphs, never more than three lines in a card." },
  { role: "Label", font: "JetBrains Mono", sample: "PHASE 1 · DEC 9–31", rules: "Eyebrow labels, page headers, dates and page numbers. Uppercase, letter-spaced, small (6–7 pt), in green or muted grey." },
] as const;

export const LAYOUT = [
  "Letter size, portrait. Generous margins; content sits in one column with cards in grids of 2, 3 or 4.",
  "Cover and the credentials page are dark (Ink); every other page is Paper with white cards.",
  "Running header on inside pages: \"GROWTH GOALED × CLIENT\" on the left, \"02 / 07\" on the right, in mono labels.",
  "Each page opens with a mono eyebrow (the section name), a two-line headline (plain, then italic green), and one or two sentences of context.",
  "Figures are big serif numbers in a card with a one-line caption under them.",
  "Timelines are rows: a mono date on the left, a bold phrase and one sentence on the right, separated by hairlines.",
  "Use one dark card per page at most, to mark the moment that matters (the goal, the readout, the phase being priced).",
  "End with a dark closing band: a one-line serif sign-off with an italic green phrase, and the sender's name and email on the right.",
];

export const PROPOSAL_SECTIONS = [
  { n: 1, title: "Cover", content: "Dark page. Eyebrow with the plan name and client; a three-line serif headline (a number, then two italic green lines); a two-sentence summary; Prepared for / Prepared by; a footer line of three credentials." },
  { n: 2, title: "Executive summary", content: "Where the client is and what next year is about. Three figure cards, \"What we've built together\" as a dated timeline of the work so far, and \"What we propose\" as one card per phase." },
  { n: 3, title: "Why this moment matters", content: "Today versus the goal in one dark card, the four shifts happening at once as cards (sales motion, sales team, customer success, marketing), and the window and the market as two short notes." },
  { n: 4, title: "The advisor", content: "Dark page. Credentials as four logo-style columns, then what they did in Sales, Marketing and Customer Success, and planning and execution as one bordered card." },
  { n: 5, title: "Phase 1", content: "The short planning sprint: four numbered steps with dates (one of them the dark card), three scenarios (best, most likely, worst), what the plan answers, deliverables, and what we need from the client." },
  { n: 6, title: "Phase 2", content: "The engagement: four workstream cards (Sales, Marketing, Customer Success, Plan and data), the year by quarter (Build, Prove, Scale, Set up next year), the cadence table, and success by year end in a dark card." },
  { n: 7, title: "Investment", content: "Price per phase as two cards (fixed fee; monthly fee, the dark one), flexibility and extras as rows, a comparison with a full-time hire, numbered next steps with dates, and the closing band." },
];

export const VOICE = [
  "Write to the founder by first name, about their numbers. Specific beats impressive: \"ARR today, and where it was six months ago\", with the real figures.",
  "Headlines state the situation, then the point: \"X has Y. Next year is about making it repeatable.\"",
  "Short sentences. No jargon, no filler, no exclamation marks. Say what we'll do, by when, and what the client gets.",
  "Every phase names its dates, deliverables, what we need from the client, and its price.",
  "Use the client's real people, segments and metrics; never invent a figure. Round honestly (\"about\", \"~\").",
  "Close with clear next steps that have dates, and one confident line.",
];

/** The standard as plain text, for Rally when an advisor drafts a proposal or other client document. */
export function brandGuideText(): string {
  return [
    "GROWTH GOALED BRAND AND PROPOSAL STANDARD",
    "",
    "Palette:",
    ...PALETTE.map((s) => `- ${s.name} ${s.hex}: ${s.use}`),
    "",
    "Typography:",
    ...TYPE.map((t) => `- ${t.role}: ${t.font}. ${t.rules}`),
    "",
    "Layout:",
    ...LAYOUT.map((l) => `- ${l}`),
    "",
    "Proposal structure (seven pages):",
    ...PROPOSAL_SECTIONS.map((s) => `${s.n}. ${s.title}: ${s.content}`),
    "",
    "Voice:",
    ...VOICE.map((v) => `- ${v}`),
  ].join("\n");
}
