import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

/** Advisor discussions (Dec 17, 2026): drop content into Rally, discuss it, and the founder never sees it. */
test("advisor drops content into Rally and discusses it privately", async ({ browser }) => {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  const a = await db.query("insert into users (email, auth_user_id, role, name, onboarded_at) values ('disc-adv@e2e.test','e2e:disc-adv@e2e.test','advisor','Dana Advisor', now()) on conflict (auth_user_id) do update set role = 'advisor' returning id");
  const co = await db.query("insert into companies (name, revenue_band, advisor_id) values ('Discuss Co', '1m_3m', $1) returning id", [a.rows[0].id]);
  const company = co.rows[0].id as string;
  const f = await db.query("insert into users (email, auth_user_id, role, name, onboarded_at) values ('disc-founder@e2e.test','e2e:disc-founder@e2e.test','founder','Finn', now()) on conflict (auth_user_id) do update set role = 'founder' returning id");
  await db.query("insert into company_members (company_id, user_id) values ($1, $2)", [company, f.rows[0].id]);

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "gg_e2e_user", value: "disc-adv@e2e.test", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto(`/advisor/companies/${company}/rally`);
  await page.getByRole("button", { name: "Discuss content" }).click();
  await expect(page).toHaveURL(/\/discussions\/[0-9a-f-]{36}$/);
  await expect(page.getByText(/Only advisors see this discussion/)).toBeVisible();

  // A file Rally can't read is explained, without uploading.
  await page.getByLabel("Content files").setInputFiles({ name: "old-deck.ppt", mimeType: "application/vnd.ms-powerpoint", buffer: Buffer.from("x") });
  await expect(page.getByRole("list", { name: "Content in this discussion" })).toContainText("Save presentations as .pptx or PDF first.");
  await page.getByRole("button", { name: "Dismiss old-deck.ppt" }).click();

  // Paste text as content.
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel("Name for the pasted text").fill("CFO email");
  await page.getByLabel("Text to add").fill("Net revenue retention fell to 94% after the price change in Q3.");
  await page.getByRole("button", { name: "Add text" }).click();
  const content = page.getByRole("list", { name: "Content in this discussion" });
  await expect(content).toContainText("CFO email");
  await expect(content).toContainText("Pasted text · 63 characters");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("CFO email");

  // A suggested question, then a typed follow-up (Enter sends).
  await page.getByRole("button", { name: "What does this mean for Discuss Co?" }).click();
  const thread = page.getByRole("list", { name: "Messages" });
  await expect(thread).toContainText("Test mode: I read CFO email for Discuss Co.");
  await expect(thread).toContainText('It begins: "Net revenue retention fell to 94%');
  await page.getByLabel("Message to Rally").fill("What should I ask the founder?");
  await page.getByLabel("Message to Rally").press("Enter");
  await expect(thread).toContainText("You asked: What should I ask the founder?");

  // Rename, and it's listed on Rally as advisor-only.
  await page.getByRole("heading", { level: 1 }).click();
  await page.getByLabel("Discussion name").fill("NRR after the price change");
  await page.getByLabel("Discussion name").press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("NRR after the price change");
  await page.screenshot({ path: "test-results/discussion.png" });
  const url = page.url();
  await page.goto(`/advisor/companies/${company}/rally`);
  await expect(page.getByRole("list", { name: "Advisor discussions" })).toContainText("NRR after the price change");

  // The founder can't open it, and nothing was added to the company's documents or conversations.
  const founder = await browser.newContext();
  await founder.addCookies([{ name: "gg_e2e_user", value: "disc-founder@e2e.test", domain: "localhost", path: "/" }]);
  const fp = await founder.newPage();
  await fp.goto(url);
  await expect(fp).not.toHaveURL(url);
  await expect(fp.getByText("NRR after the price change")).toHaveCount(0);
  const docs = await db.query("select count(*)::int as n from documents where company_id = $1", [company]);
  const convs = await db.query("select count(*)::int as n from conversations where company_id = $1", [company]);
  expect([docs.rows[0].n, convs.rows[0].n]).toEqual([0, 0]);

  // Delete.
  page.once("dialog", (d) => d.accept());
  await page.goto(url);
  await page.getByRole("button", { name: "Delete discussion" }).click();
  await expect(page).toHaveURL(new RegExp(`/advisor/companies/${company}/rally$`));
  await expect(page.getByRole("list", { name: "Advisor discussions" })).toHaveCount(0);
  await db.end();
  await ctx.close();
  await founder.close();
});
