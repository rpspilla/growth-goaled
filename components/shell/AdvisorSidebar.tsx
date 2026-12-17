"use client";

// Client component: NavLink takes a render function, which cannot cross the server/client boundary.
import { NavLink } from "./NavLink";
import { initials } from "./initials";

import { usePathname } from "next/navigation";
import { ADVISOR_SECTIONS, sectionActive, sectionBadge, type AdvisorBadges } from "@/lib/advisor-nav";

export type { AdvisorBadges };

/**
 * Six sections (Dec 17, 2026): Portfolio and Inbox for daily work, then CRM, Library, CRO Brain and
 * Settings. Each section's pages share tabs (SectionTabs); admin pages are tabs under Settings.
 */
export function AdvisorSidebar({
  badges,
  name,
  email,
  role,
}: {
  badges: AdvisorBadges;
  name: string | null;
  email: string;
  role: "advisor" | "admin";
}) {
  const pathname = usePathname();
  return (
    <>
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5" aria-label="Advisor">
        {ADVISOR_SECTIONS.map((section) => {
          const badge = sectionBadge(section, badges);
          return (
            <NavLink key={section.href} href={section.href} active={sectionActive(section, pathname)}>
              {() => (
                <>
                  <span className="flex-1 font-medium">{section.label}</span>
                  {badge > 0 && (
                    <span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{ background: "var(--green)", color: "#fff" }} aria-label={`${badge} waiting`}>
                      {badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="px-4 pb-5 pt-3 border-t" style={{ borderColor: "#1E3347" }}>
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold"
            style={{ background: "rgba(21,90,60,0.4)", color: "#6EE7A8" }}
          >
            {initials(name, email)}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-white truncate">{name || email}</div>
            <div className="text-sm" style={{ color: "#8FA8BF" }}>{role === "admin" ? "Admin" : "Advisor"}</div>
          </div>
        </div>
      </div>
    </>
  );
}
