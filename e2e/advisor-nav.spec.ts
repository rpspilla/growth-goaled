import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

/** The advisor's six sections and their tabs (Dec 17, 2026). */
test("advisor navigation: six sections, tabs, admin-only tabs", async ({ browser }) => {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  await db.query("insert into users (email, auth_user_id, role, name, onboarded_at) values ('nav-adv@e2e.test','e2e:nav-adv@e2e.test','advisor','Nia', now()), ('nav-admin@e2e.test','e2e:nav-admin@e2e.test','admin','Ada', now()) on conflict (auth_user_id) do nothing");
  await db.query("insert into companies (name, revenue_band) values ('Nav Unclaimed Co', 'lt_1m')");
  await db.end();

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "gg_e2e_user", value: "nav-adv@e2e.test", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("/advisor/portfolio");
  const side = page.getByRole("navigation", { name: "Advisor" });
  await expect(side.getByRole("link")).toHaveText([/^Portfolio/, /^Inbox/, "CRM", "Library", "CRO Brain", "Settings"]);
  await expect(side.getByRole("link", { name: /^Portfolio/ })).toHaveAttribute("aria-current", "page");
  // Unclaimed companies show on Portfolio and its Unassigned tab.
  await expect(side.getByRole("link", { name: /^Portfolio/ })).toContainText(/\d/);
  await page.getByRole("navigation", { name: "Portfolio" }).getByRole("link", { name: /^Unassigned/ }).click();
  await expect(page).toHaveURL(/\/advisor\/unassigned$/);
  await expect(side.getByRole("link", { name: /^Portfolio/ })).toHaveAttribute("aria-current", "page");

  // Inbox: three tabs; old pages keep their addresses and highlight Inbox.
  await side.getByRole("link", { name: /^Inbox/ }).click();
  await expect(page).toHaveURL(/\/advisor\/review$/);
  const inbox = page.getByRole("navigation", { name: "Inbox" });
  await expect(inbox.getByRole("link")).toHaveText([/^To review/, "To Dos", /^Action plans/]);
  await inbox.getByRole("link", { name: "To Dos" }).click();
  await expect(page).toHaveURL(/\/advisor\/registers$/);
  await expect(side.getByRole("link", { name: /^Inbox/ })).toHaveAttribute("aria-current", "page");

  // CRO Brain and Library tabs.
  await side.getByRole("link", { name: "CRO Brain" }).click();
  await expect(page.getByRole("navigation", { name: "CRO Brain" }).getByRole("link")).toHaveText(["Intelligence", "CROs", "Quality", "Evaluations"]);
  await side.getByRole("link", { name: "Library" }).click();
  await expect(page).toHaveURL(/\/advisor\/resources$/);
  await page.getByRole("navigation", { name: "Library" }).getByRole("link", { name: "Benchmarks" }).click();
  await expect(page).toHaveURL(/\/advisor\/benchmark-library$/);

  // Settings has no admin tabs for an advisor.
  await side.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("navigation", { name: "Settings" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/advisor-nav.png" });
  await ctx.close();

  // An admin sees Users, Analytics and Rally Beta under Settings.
  const admin = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await admin.addCookies([{ name: "gg_e2e_user", value: "nav-admin@e2e.test", domain: "localhost", path: "/" }]);
  const ap = await admin.newPage();
  await ap.goto("/advisor/settings");
  await expect(ap.getByRole("navigation", { name: "Settings" }).getByRole("link")).toHaveText(["Settings", "Users", "Analytics", "Rally Beta"]);
  await ap.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Analytics" }).click();
  await expect(ap).toHaveURL(/\/advisor\/analytics$/);
  await expect(ap.getByRole("navigation", { name: "Advisor" }).getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
  await ap.screenshot({ path: "test-results/advisor-nav-admin.png" });
  await admin.close();
});
