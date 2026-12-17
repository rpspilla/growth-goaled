import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

/** Portfolio overview (Dec 16, 2026): the advisor's nine columns, edited inline and kept after a reload. */
test("advisor edits portfolio fields inline", async ({ browser }) => {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  const a = await db.query("insert into users (email, auth_user_id, role, name, onboarded_at) values ('pf-adv@e2e.test','e2e:pf-adv@e2e.test','advisor','Pia Advisor', now()) on conflict (auth_user_id) do update set role = 'advisor' returning id");
  await db.query("insert into companies (name, revenue_band, stage, advisor_id) values ('Portfolio Edit Co', '1m_3m', 'Seed', $1)", [a.rows[0].id]);
  await db.query("insert into companies (name, revenue_band, stage, arr, advisor_id) values ('Alpha Sort Co', 'lt_1m', 'Series B+', 1000000, $1)", [a.rows[0].id]);
  await db.end();

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "gg_e2e_user", value: "pf-adv@e2e.test", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("/advisor/portfolio");

  // Add a company by hand: no founder email needed.
  await page.getByRole("button", { name: "Add company" }).click();
  const add = page.getByRole("form", { name: "Add a company" });
  await add.getByLabel("Company name").fill("Hand Added Co");
  await add.getByLabel("Website (optional)").fill("handadded.example");
  await add.getByLabel("Stage (optional)").selectOption("Pre-seed");
  await add.getByRole("button", { name: "Add to portfolio" }).click();
  await expect(page.getByRole("group", { name: "Hand Added Co", exact: true })).toContainText("Pre-Seed");
  await expect(page.getByRole("form", { name: "Add a company" })).toHaveCount(0);

  // The website is edited inline too, and opens in a new tab.
  const hand = page.getByRole("group", { name: "Hand Added Co", exact: true });
  await expect(hand.getByRole("link", { name: "Open handadded.example in a new tab" })).toHaveAttribute("href", "https://handadded.example/");
  await hand.getByRole("button", { name: /^Edit Website/ }).click();
  await hand.getByLabel("Website").fill("not a website");
  await hand.getByLabel("Website").press("Enter");
  await expect(hand.getByRole("alert")).toContainText("doesn't look right");
  await hand.getByLabel("Website").fill("https://www.handadded.example/about");
  await hand.getByLabel("Website").press("Enter");
  await expect(hand.getByRole("button", { name: "Edit Website: handadded.example" })).toBeVisible();
  await expect(hand.getByRole("link", { name: /^Open handadded\.example/ })).toHaveAttribute("href", "https://www.handadded.example/about");

  const header = page.getByRole("group", { name: "Portfolio columns" });
  for (const h of ["Company", "Founding Year", "Stage", "ARR", "YoY Growth", "Total Capital Raised", "Engagement Type", "Equity", "Monthly Retainer", "GP Contact", "Next Step"]) await expect(header.getByText(h, { exact: true })).toBeVisible();
  await expect(header.getByText("Health")).toHaveCount(0);

  const row = page.getByRole("group", { name: "Portfolio Edit Co", exact: true });
  await expect(row.getByRole("button", { name: "Edit Stage: Seed" })).toBeVisible();

  // A select saves as soon as an option is picked.
  await row.getByRole("button", { name: /^Edit Founding year/ }).click();
  await row.getByLabel("Founding year").selectOption("2021");
  await expect(row.getByRole("button", { name: "Edit Founding year: 2021" })).toBeVisible();
  await row.getByRole("button", { name: /^Edit Stage/ }).click();
  await expect(row.getByLabel("Stage").locator("option")).toHaveText(["—", "Bootstrapped", "Angel", "Pre-Seed", "Seed", "Series A", "Series B+"]);
  await row.getByLabel("Stage").selectOption("Angel");
  await expect(row.getByRole("button", { name: "Edit Stage: Angel" })).toBeVisible();
  await row.getByRole("button", { name: /^Edit Stage/ }).click();
  await row.getByLabel("Stage").selectOption("Series A");
  await expect(row.getByRole("button", { name: "Edit Stage: Series A" })).toBeVisible();
  await row.getByRole("button", { name: /^Edit Engagement type/ }).click();
  await expect(row.getByLabel("Engagement type").locator("option")).toHaveText(["—", "Active", "Inactive"]);
  await row.getByLabel("Engagement type").selectOption("active");
  await expect(row.getByRole("button", { name: "Edit Engagement type: Active" })).toBeVisible();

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

  await text("Monthly retainer", "$5,000", "$5,000");
  await text("GP contact", "Dana Lee", "Dana Lee");
  await text("Next step", "Board deck review", "Board deck review");

  // Escape cancels without saving.
  await row.getByRole("button", { name: /^Edit GP contact/ }).click();
  await row.getByLabel("GP contact").fill("Someone else");
  await row.getByLabel("GP contact").press("Escape");
  await expect(row.getByRole("button", { name: "Edit GP contact: Dana Lee" })).toBeVisible();

  // Columns widen by dragging their edge (or with the arrow keys), and the width is remembered.
  const next = row.getByRole("button", { name: /^Edit Next step/ });
  const before = (await next.boundingBox())!.width;
  const edge = header.getByRole("separator", { name: "Resize Company column" });
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(edge).toHaveAttribute("aria-valuenow", /^3[2-5]\d$/);
  const companyWidth = await edge.getAttribute("aria-valuenow");
  await header.getByRole("separator", { name: "Resize Next Step column" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(header.getByRole("separator", { name: "Resize Next Step column" })).toHaveAttribute("aria-valuenow", "260");
  expect((await next.boundingBox())!.width).toBeGreaterThanOrEqual(before);

  // Headers sort: ascending, descending, then back to the default order; remembered after a reload.
  const order = async () => (await page.locator('div[role="group"][aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).filter((n) => n !== "Portfolio columns" && n !== "Hand Added Co");
  await header.getByRole("button", { name: /^Sort by ARR/ }).click();
  await expect.poll(order).toEqual(["Alpha Sort Co", "Portfolio Edit Co"]);
  await expect(header.getByRole("button", { name: "Sort by ARR, sorted ascending" })).toBeVisible();
  await header.getByRole("button", { name: /^Sort by ARR/ }).click();
  await expect.poll(order).toEqual(["Portfolio Edit Co", "Alpha Sort Co"]);
  await header.getByRole("button", { name: /^Sort by Stage/ }).click();
  await expect.poll(order).toEqual(["Portfolio Edit Co", "Alpha Sort Co"]); // Series A before Series B+
  await header.getByRole("button", { name: /^Sort by Company/ }).click();
  await expect.poll(order).toEqual(["Alpha Sort Co", "Portfolio Edit Co"]);

  await page.screenshot({ path: "test-results/portfolio-inline.png" });
  await page.reload();
  await expect(header.getByRole("separator", { name: "Resize Company column" })).toHaveAttribute("aria-valuenow", companyWidth!);
  await expect(header.getByRole("button", { name: "Sort by Company, sorted ascending" })).toBeVisible();
  await expect.poll(order).toEqual(["Alpha Sort Co", "Portfolio Edit Co"]);
  await expect(page.getByRole("group", { name: "Hand Added Co", exact: true })).toBeVisible();
  for (const v of ["2021", "Series A", "$2.4M", "85%", "$6.5M", "Active", "2.5%", "$5,000", "Dana Lee", "Board deck review"]) await expect(row).toContainText(v);

  // The boxes total the active companies (all three count: Alpha and the hand-added one have no engagement set yet).
  const stat = (label: string) => page.getByRole("region", { name: label });
  await expect(stat("Total Active Companies")).toContainText("3");
  await expect(stat("Total Revenue")).toContainText("$3.4M");
  await expect(stat("Total Capital Raised")).toContainText("$6.5M");
  await expect(stat("Total Equity")).toContainText("a percent stake in 1 company");
  // Marking a company Inactive takes it out of the totals.
  await row.getByRole("button", { name: /^Edit Engagement type/ }).click();
  await row.getByLabel("Engagement type").selectOption("inactive");
  await expect(stat("Total Active Companies")).toContainText("2");
  await expect(stat("Total Revenue")).toContainText("$1M");
  await expect(stat("Total Active Companies")).toContainText("1 marked Inactive not counted");

  // On a wide screen the page and the table use the whole width.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const card = page.getByRole("group", { name: "Portfolio columns" });
  await expect(card).toBeVisible();
  const main = (await page.locator("main").boundingBox())!;
  const head = (await card.boundingBox())!;
  expect(head.width + 48).toBeGreaterThan(main.width - 80);
  await page.screenshot({ path: "test-results/portfolio-wide.png" });
  await ctx.close();
});
