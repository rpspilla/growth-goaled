import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

/** Resource library, brand guideline, and assets built from a Rally discussion (Dec 17, 2026). */
test("advisor uses the library and builds branded assets from a discussion", async ({ browser }) => {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  const a = await db.query("insert into users (email, auth_user_id, role, name, onboarded_at) values ('lib-adv@e2e.test','e2e:lib-adv@e2e.test','advisor','Lee Advisor', now()) on conflict (auth_user_id) do update set role = 'advisor' returning id");
  const co = await db.query("insert into companies (name, revenue_band, advisor_id) values ('Library Co', '1m_3m', $1) returning id", [a.rows[0].id]);
  const company = co.rows[0].id as string;
  await db.query("update resources set is_standard = false where category = 'proposal'");
  await db.query("insert into resources (category, title, blob_url, filename, mime, size, is_standard, uploaded_by) values ('proposal', 'E2E Standard Proposal', 'e2e://standard.pdf', 'standard.pdf', 'application/pdf', 86518, true, $1)", [a.rows[0].id]);

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "gg_e2e_user", value: "lib-adv@e2e.test", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();

  // The library, from the sidebar.
  await page.goto("/advisor/portfolio");
  await page.getByRole("navigation", { name: "Advisor" }).getByRole("link", { name: "Library" }).click();
  await expect(page.getByRole("heading", { name: "Resource library", level: 1 })).toBeVisible();
  const proposals = page.getByRole("list", { name: "Proposals" });
  await expect(proposals).toContainText("E2E Standard Proposal");
  await expect(proposals).toContainText("Standard");
  // Files dropped anywhere on the page open the form with them; ones it can't take are named.
  const drop = async (files: { name: string; type: string; text: string }[]) => {
    const dt = await page.evaluateHandle((fs) => {
      const d = new DataTransfer();
      for (const f of fs) d.items.add(new File([f.text], f.name, { type: f.type }));
      return d;
    }, files);
    for (const type of ["dragenter", "dragover", "drop"]) await page.dispatchEvent("main", type, { dataTransfer: dt });
  };
  await drop([{ name: "Growth Diagnostic.pdf", type: "application/pdf", text: "%PDF-1.4" }]);
  const form = page.getByRole("form", { name: "Add to the resource library" });
  await expect(form.getByRole("list", { name: "Chosen files" })).toContainText("Growth Diagnostic.pdf");
  await drop([{ name: "notes.pages", type: "application/x-iwork-pages-sffpages", text: "x" }, { name: "Playbook.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", text: "x" }]);
  await expect(form.getByRole("alert")).toContainText("notes.pages");
  await expect(form.getByRole("list", { name: "Chosen files" }).getByRole("listitem")).toHaveText([/Growth Diagnostic\.pdf/, /Playbook\.docx/]);
  await form.getByRole("button", { name: "Remove Playbook.docx" }).click();
  await expect(form.getByRole("list", { name: "Chosen files" }).getByRole("listitem")).toHaveCount(1);
  await expect(form.getByRole("button", { name: "Add to library" })).toBeEnabled();
  await page.screenshot({ path: "test-results/library-drop.png" });
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Add files" }).click();
  await expect(form).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  // The brand guideline.
  await page.getByRole("link", { name: /Brand guideline/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("One look, one voice.");
  await expect(page.getByText("#38CF83")).toBeVisible();
  await expect(page.getByText("Proposal structure · seven pages")).toBeVisible();
  await page.screenshot({ path: "test-results/brand.png", fullPage: true });

  // A discussion with the standard proposal and the brand guideline as content.
  await page.goto(`/advisor/companies/${company}/rally`);
  await page.getByRole("button", { name: "Strategize" }).click();
  await page.getByLabel("Add from the resource library").selectOption({ label: "Growth Goaled brand guideline" });
  const content = page.getByRole("list", { name: "Content in this discussion" });
  await expect(content).toContainText("Growth Goaled brand guideline");
  await page.getByLabel("Add from the resource library").selectOption({ label: "★ E2E Standard Proposal (standard proposal)" });
  await expect(content).toContainText("E2E Standard Proposal");

  // Build a one-pager, revise it, then slides.
  const create = page.getByRole("region", { name: "Create from this discussion" });
  await create.getByRole("button", { name: "One-pager" }).click();
  await create.getByLabel("Brief").fill("Summarise the 2027 plan for the board.");
  await create.getByRole("button", { name: "Build one-pager" }).click();
  await expect(page).toHaveURL(/\/assets\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One-pager: Library Co");
  await expect(page.getByRole("article", { name: "Page 1 of 1" })).toContainText("Test mode one-pager for Library Co.");
  // (The test's stand-in PDF has no file behind it, so only the guideline is read.)
  await expect(page.getByRole("article", { name: "Page 1 of 1" })).toContainText("Growth Goaled brand guideline");
  await page.getByLabel("What to change").fill("Lead with retention");
  await page.getByRole("button", { name: "Revise" }).click();
  await expect(page.getByRole("article", { name: "Page 1 of 1" })).toContainText("Revised: Lead with retention");
  await expect(page.getByText(/version 2/)).toBeVisible();
  await page.screenshot({ path: "test-results/one-pager.png", fullPage: true });

  // Edit the text in place: no Revise needed. Each change saves; Escape undoes; it survives a reload.
  const sheet = page.getByRole("article", { name: "Page 1 of 1" });
  const headline = sheet.getByRole("textbox", { name: "Edit headline, page 1" });
  await headline.fill("Retention first.");
  await headline.press("Enter");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const stat = sheet.getByRole("textbox", { name: "Edit value, item 1, block 1, page 1" });
  await stat.fill("12");
  await stat.blur();
  const lede = sheet.getByRole("textbox", { name: "Edit lede, page 1" });
  const ledeBefore = await lede.innerText();
  await lede.fill("Something I didn't mean to type");
  await lede.press("Escape");
  await expect(lede).toHaveText(ledeBefore);
  await headline.fill("");
  await headline.blur();
  await expect(headline).toHaveText("Retention first.");
  const title = page.getByRole("textbox", { name: "Asset title" });
  await title.fill("Board one-pager");
  await title.press("Enter");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Asset title" })).toHaveText("Board one-pager");
  await expect(sheet.getByRole("textbox", { name: "Edit headline, page 1" })).toHaveText("Retention first.");
  await expect(sheet.getByRole("textbox", { name: "Edit value, item 1, block 1, page 1" })).toHaveText("12");
  await expect(sheet.getByRole("textbox", { name: "Edit lede, page 1" })).toHaveText(ledeBefore);
  await expect(page.getByText(/version 2/)).toBeVisible();

  // Co-branding: the client's colour on every page, Growth Goaled's frame kept.
  await page.getByRole("button", { name: "Client branding" }).click();
  const branding = page.getByRole("dialog", { name: "Client branding" });
  await branding.getByLabel("Brand colour", { exact: true }).fill("blue");
  await branding.getByRole("button", { name: "Save branding" }).click();
  await expect(branding.getByRole("alert")).toContainText("hex colour");
  await branding.getByLabel("Brand colour", { exact: true }).fill("#1F6FEB");
  await expect(branding.getByLabel("Preview")).toContainText("Growth Goaled × Library Co");
  await branding.getByRole("button", { name: "Save branding" }).click();
  await expect(page.getByRole("dialog", { name: "Client branding" })).toHaveCount(0);
  const band = page.getByRole("article", { name: "Page 1 of 1" }).locator("div[aria-hidden]").first();
  await expect(band).toHaveCSS("background-image", /rgb\(31, 111, 235\)/);
  await page.screenshot({ path: "test-results/one-pager-branded.png", fullPage: true });

  // Share it with any address; the link opens without signing in, frozen at this version, until turned off.
  await page.getByRole("button", { name: "Share" }).click();
  const dialog = page.getByRole("dialog", { name: "Share" });
  await expect(dialog).toContainText("Sent from Rally by Growth Goaled, cc ryan.spillane@growthgoaled.com");
  await dialog.getByLabel("Email addresses").fill("bill@example.com, not-an-email");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog.getByRole("alert")).toContainText("not-an-email isn't an email address");
  await dialog.getByLabel("Email addresses").fill("bill@example.com");
  await dialog.getByLabel("Note").fill("Here's the one-pager we discussed.");
  await dialog.getByRole("button", { name: "Send" }).click();
  // (No email provider in tests: the link is shown to send by hand.)
  await expect(dialog.getByRole("status")).toContainText("Couldn't email bill@example.com");
  const link = await dialog.getByLabel("Share link").inputValue();
  expect(link).toMatch(/\/share\/[A-Za-z0-9_-]{32}$/);
  await dialog.getByRole("button", { name: "Done" }).click();

  const outside = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const op = await outside.newPage();
  await op.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(op.getByText("One-pager shared by Lee Advisor from Rally")).toBeVisible();
  await expect(op.getByText("Here's the one-pager we discussed.")).toBeVisible();
  await expect(op.getByRole("article", { name: "Page 1 of 1" })).toContainText("Retention first.");
  await expect(op.getByRole("textbox")).toHaveCount(0);
  await expect(op.getByRole("article", { name: "Page 1 of 1" }).locator("div[aria-hidden]").first()).toHaveCSS("background-image", /rgb\(31, 111, 235\)/);
  await op.screenshot({ path: "test-results/shared.png", fullPage: true });

  await page.reload();
  await page.getByRole("button", { name: "Share" }).click();
  await expect(dialog.getByRole("list", { name: "Shared so far" })).toContainText("bill@example.com");
  await expect(dialog.getByRole("list", { name: "Shared so far" })).toContainText("opened 1 time");
  page.once("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: /^Turn off link/ }).click();
  await expect(dialog.getByRole("list", { name: "Shared so far" })).toContainText("link turned off");
  await dialog.getByRole("button", { name: "Close" }).click();
  await op.reload();
  await expect(op.getByText("One-pager shared by")).toHaveCount(0);
  await outside.close();

  await page.getByRole("link", { name: "← Discussion" }).click();
  await create.getByRole("button", { name: "Slides" }).click();
  await create.getByRole("button", { name: "Build slides" }).click();
  await expect(page.getByRole("article", { name: "Page 1 of 2" })).toContainText("Library Co.");
  await page.screenshot({ path: "test-results/slides.png", fullPage: true });

  // Both are listed on the discussion; delete one.
  await page.getByRole("link", { name: "← Discussion" }).click();
  const made = page.getByRole("list", { name: "Created from this discussion" });
  await expect(made).toContainText("Board one-pager");
  await expect(made).toContainText("Slides: Library Co");
  await made.getByRole("link", { name: "Slides: Library Co" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete asset" }).click();
  await expect(page.getByRole("list", { name: "Created from this discussion" })).not.toContainText("Slides: Library Co");
  await db.end();
  await ctx.close();
});
