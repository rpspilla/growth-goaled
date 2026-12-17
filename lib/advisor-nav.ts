/**
 * The advisor's navigation (Dec 17, 2026): six sections in the sidebar, each with tabs at the top of
 * its pages. Replaces the five-group, sixteen-item sidebar; every page keeps its address.
 */

export type AdvisorBadges = { unassigned: number; review: number; plans: number };
export type AdvisorTab = { href: string; label: string; badge?: keyof AdvisorBadges; adminOnly?: boolean; also?: string[] };
export type AdvisorSection = { label: string; href: string; tabs: AdvisorTab[]; badges?: (keyof AdvisorBadges)[]; also?: string[] };

export const ADVISOR_SECTIONS: AdvisorSection[] = [
  {
    label: "Portfolio",
    href: "/advisor/portfolio",
    badges: ["unassigned"],
    // A company's own pages belong to the portfolio.
    also: ["/advisor/companies"],
    tabs: [
      { href: "/advisor/portfolio", label: "Portfolio" },
      { href: "/advisor/unassigned", label: "Unassigned", badge: "unassigned" },
    ],
  },
  {
    label: "Inbox",
    href: "/advisor/review",
    badges: ["review", "plans"],
    tabs: [
      { href: "/advisor/review", label: "To review", badge: "review" },
      { href: "/advisor/registers", label: "To Dos" },
      { href: "/advisor/plans", label: "Action plans", badge: "plans" },
    ],
  },
  {
    label: "CRM",
    href: "/advisor/crm",
    tabs: [
      { href: "/advisor/crm", label: "CRM" },
      { href: "/advisor/payment-links", label: "Payment links" },
    ],
  },
  {
    label: "Library",
    href: "/advisor/resources",
    tabs: [
      { href: "/advisor/resources", label: "Resources" },
      { href: "/advisor/benchmark-library", label: "Benchmarks", also: ["/advisor/benchmarks"] },
    ],
  },
  {
    label: "CRO Brain",
    href: "/advisor/intelligence",
    tabs: [
      { href: "/advisor/intelligence", label: "Intelligence" },
      { href: "/advisor/cros", label: "CROs" },
      { href: "/advisor/quality", label: "Quality" },
      { href: "/advisor/evals", label: "Evaluations" },
    ],
  },
  {
    label: "Settings",
    href: "/advisor/settings",
    tabs: [
      { href: "/advisor/settings", label: "Settings" },
      { href: "/advisor/users", label: "Users", adminOnly: true },
      { href: "/advisor/analytics", label: "Analytics", adminOnly: true },
      { href: "/advisor/beta", label: "Rally Beta", adminOnly: true },
    ],
  },
];

const under = (pathname: string, p: string) => pathname === p || pathname.startsWith(`${p}/`);
const tabPaths = (t: AdvisorTab) => [t.href, ...(t.also ?? [])];

/** The tab this page belongs to, and its section. */
export function currentTab(pathname: string): { section: AdvisorSection; tab: AdvisorTab } | null {
  for (const section of ADVISOR_SECTIONS) {
    for (const tab of section.tabs) if (tabPaths(tab).some((p) => under(pathname, p))) return { section, tab };
  }
  return null;
}

/** Whether a sidebar section is the current one. */
export function sectionActive(section: AdvisorSection, pathname: string): boolean {
  return section.tabs.some((t) => tabPaths(t).some((p) => under(pathname, p))) || (section.also ?? []).some((p) => under(pathname, p));
}

/** A section's tabs that this person sees. */
export const visibleTabs = (section: AdvisorSection, admin: boolean) => section.tabs.filter((t) => admin || !t.adminOnly);

/** The count shown on a section in the sidebar. */
export const sectionBadge = (section: AdvisorSection, badges: AdvisorBadges) => (section.badges ?? []).reduce((n, k) => n + badges[k], 0);
