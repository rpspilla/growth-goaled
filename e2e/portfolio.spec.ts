import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

/** Portfolio overview (Dec 16, 2026): the advisor's nine columns, edited inline and kept after a reload. */
test("advisor edits portfolio fields inline", async ({ browser }) => {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  const a = await db.query("insert into users (email, auth_user_id, role, name, onboarded_at) values ('pf-adv@e2e.test','e2e:pf-adv@e2e.test','advisor','Pia Advisor', now()) on conflict (auth_user_id) do update set role = 'advisor' returning id");
  await db.query("insert into companies (name, revenue_band, stage, advisor_id) values ('Portfolio Edit Co', '1m_3m', 'Seed', $1)", [a.rows[0].id]);
  await db.end();

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "gg_e2e_user", value: "pf-adv@e2e.test", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("/advisor/portfolio");

  const header = page.getByRole("group", { name: "Portfolio columns" });
  for (const h of ["Company", "Stage", "ARR", "YoY Growth", "Total Capital Raised", "Engagement Type", "Equity", "GP Contact", "Next Step"]) await expect(header.getByText(h, { exact: true })).toBeVisible();
  await expect(header.getByText("Health")).toHaveCount(0);

  const row = page.getByRole("group", { name: "Portfolio Edit Co", exact: true });
  await expect(row.getByRole("button", { name: "Edit Stage: Seed" })).toBeVisible();

  // A select saves as soon as an option is picked.
  await row.getByRole("button", { name: /^Edit Stage/ }).click();
  await row.getByLabel("Stage").selectOption("Series A");
  await expect(row.getByRole("button", { name: "Edit Stage: Series A" })).toBeVisible();
  await row.getByRole("button", { name: /^Edit Engagement type/ }).click();
  await row.getByLabel("Engagement type").selectOption("fractional");
  await expect(row.getByRole("button", { name: "Edit Engagement type: Fractional" })).toBeVisible();

  // Text saves on Enter; a bad value shows why and stays open.
  const text = async (label: string, value: string, shown: string) => {
    await row.getByRole("button", { name: new RegExp(`^Edit ${label}`) }).click();
    await row.getByLabel(label, { exact: true }).fill(value);
    await row.getByLabel(label, { exact: true }).press("Enter");
    await expect(row.getByRole("button", { name: `Edit ${label}: ${shown}` })).toBeVisible();
  };
  await text("ARR", "2.4M", "$2.4M");
  await text("YoY growth", "85", "85%");
  await text("Total capital raised", "6.5M", "$6.5M");

  await row.getByRole("button", { name: /^Edit Equity/ }).click();
  await row.getByLabel("Equity").fill("250%");
  await row.getByLabel("Equity").press("Enter");
  await expect(row.getByRole("alert")).toContainText("can't be more than 100");
  await row.getByLabel("Equity").fill("2.5%");
  await row.getByLabel("Equity").press("Enter");
  await expect(row.getByRole("button", { name: "Edit Equity: 2.5%" })).toBeVisible();

  await text("GP contact", "Dana Lee", "Dana Lee");
  await text("Next step", "Board deck review", "Board deck review");

  // Escape cancels without saving.
  await row.getByRole("button", { name: /^Edit GP contact/ }).click();
  await row.getByLabel("GP contact").fill("Someone else");
  await row.getByLabel("GP contact").press("Escape");
  await expect(row.getByRole("button", { name: "Edit GP contact: Dana Lee" })).toBeVisible();

  await page.screenshot({ path: "test-results/portfolio-inline.png" });
  await page.reload();
  for (const v of ["Series A", "$2.4M", "85%", "$6.5M", "Fractional", "2.5%", "Dana Lee", "Board deck review"]) await expect(row).toContainText(v);
  await ctx.close();
});
