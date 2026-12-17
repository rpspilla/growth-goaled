import type { NavItem } from "@/components/shell/UseCaseSidebar";

/**
 * The founder menu (Founder View redesign, Nov 16, 2026; AI CRO sprint, Nov 23, 2026: the
 * conversation comes first). Results and the action plan live inside each growth project; Data is one
 * shared place. The advisor's company view mirrors it.
 */
export const NAV_LABELS = ["Rally", "Company Details", "Team", "Overview", "Growth Projects", "Data", "Performance", "Documents"] as const;

/** Where "Ask your CRO" lives (it was "What's Next?", and before that "Strategic Growth Questions" at /chat, which redirects here). */
export const WHATS_NEXT = "/whats-next";

/** Growth projects: the history of the advisor's work, each with its plan, documents and results. */
export const PROJECTS = "/projects";

/** The company pages under "Your company" in the Rally rail (everything but the conversation). */
export function founderCompanyNav(): NavItem[] {
  return founderNav().slice(1);
}

export function founderNav(): NavItem[] {
  const [ask, details, team, overview, projects, data, performance, documents] = NAV_LABELS;
  return [
    { href: WHATS_NEXT, label: ask },
    { href: "/profile", label: details },
    { href: "/team", label: team },
    { href: "/overview", label: overview },
    { href: PROJECTS, label: projects },
    { href: "/data", label: data },
    { href: "/performance", label: performance },
    { href: "/documents", label: documents },
  ];
}

/**
 * The advisor's view of one company (advisor workspace, Dec 3, 2026): four places that follow how an
 * advisor works (prepare, engage, act; reference last) instead of mirroring the founder's menu.
 * Pages that live under a section (a conversation, a call, a project, the data and documents pages)
 * mark that section as current.
 */
export const ADVISOR_COMPANY_SECTIONS = ["Overview", "Rally", "Growth Plan", "Company Information"] as const;

export function advisorNav(companyId: string): NavItem[] {
  const base = `/advisor/companies/${companyId}`;
  const [overview, rally, plan, info] = ADVISOR_COMPANY_SECTIONS;
  return [
    { href: base, label: overview, exact: true },
    { href: `${base}/rally`, label: rally, match: `${base}/rally`, also: [`${base}/conversations`, `${base}/calls`, `${base}/discussions`] },
    { href: `${base}/plan`, label: plan, also: [`${base}/projects`] },
    { href: `${base}/info`, label: info, also: [`${base}/data`, `${base}/documents`, `${base}/baseline`, `${base}/library`, `${base}/progress`] },
  ];
}
