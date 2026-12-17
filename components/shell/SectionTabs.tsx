"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { currentTab, visibleTabs, type AdvisorBadges } from "@/lib/advisor-nav";

/** The current section's tabs, above the page (Dec 17, 2026). Nothing on pages outside a section or with one tab. */
export function SectionTabs({ badges, admin }: { badges: AdvisorBadges; admin: boolean }) {
  const pathname = usePathname();
  const here = currentTab(pathname);
  if (!here) return null;
  const tabs = visibleTabs(here.section, admin);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={here.section.label} className="px-4 sm:px-8 pt-6 -mb-2 print:hidden">
      <div className="flex gap-1 border-b overflow-x-auto" style={{ borderColor: "var(--border)" }}>
        {tabs.map((t) => {
          const active = t === here.tab;
          const n = t.badge ? badges[t.badge] : 0;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className="px-3 py-2 text-sm font-medium whitespace-nowrap flex items-center gap-1.5 -mb-px border-b-2"
              style={{ borderColor: active ? "var(--green)" : "transparent", color: active ? "var(--foreground)" : "var(--muted-foreground)" }}
            >
              {t.label}
              {n > 0 && (
                <span className="text-xs px-1.5 rounded-full font-semibold" style={{ background: "var(--green-muted)", color: "var(--green)" }} aria-label={`${n} waiting`}>
                  {n}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
