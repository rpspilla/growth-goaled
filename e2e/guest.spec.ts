import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * The way in for a new founder: a conversation on the sign-in page. The email is only asked for once
 * there's a recommendation, which stays blurred until it's given; signing in turns it all into an
 * account, a company and a saved conversation.
 */
// The landing page's website chat ("Or ask a question first") was removed on Nov 30, 2026: visitors give
// their email first. The guest-chat tests below are kept, skipped, in case the chat comes back.
test("the landing page asks for an email first, with no website chat", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Try Rally free" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Get Access to Rally" })).toBeVisible();
  await expect(page.getByText("Or ask a question first")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "How can we help you grow?" })).toHaveCount(0);
});

test.skip("a visitor talks it through, unlocks the recommendation with an email, and keeps it after signing in", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  // The Rally landing: one action (free Beta access); the website chat is a click away.
  await expect(page.getByRole("heading", { name: "Meet your CRO collective." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Get Access to Rally" })).toBeVisible();
  // Ryan's intro video: plays only when tapped, and the file is public (no sign-in).
  await expect(page.getByRole("button", { name: /Watch Ryan's intro to Rally/ })).toBeVisible();
  expect((await page.request.get("/rally/intro.mp4", { headers: { range: "bytes=0-99" } })).status()).toBeLessThan(300);
  await expect(page.getByText(/\$\d/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.getByText("Or ask a question first").click();
  await expect(page.getByRole("heading", { name: "How can we help you grow?" })).toBeVisible();
  await expect(page.getByTestId("human-presence")).toHaveCount(0);
  await expect(page.getByRole("form", { name: "See your recommendation" })).toHaveCount(0);

  const answer = async (text: string) => {
    await page.getByLabel("Your answer").fill(text);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  };
  await answer("Our pipeline isn't converting and I don't know whether to hire.");
  await expect(page.getByText("What's your name?")).toBeVisible();
  await answer("Robin Guest");
  await expect(page.getByText("Thanks, Robin. What's your company called?")).toBeVisible();
  await answer("Guestly");
  // Only name, company, role and vertical: no revenue, stage or headcounts before the first answer.
  await expect(page.getByText("And your role there?")).toBeVisible();
  // Every answer is typed, like any chat: no buttons or dropdowns.
  await expect(page.locator("select")).toHaveCount(0);
  await answer("Founder & CEO");
  await expect(page.getByText(/Last one: what vertical are you in\?/)).toBeVisible();
  // The recommendation takes up to a minute in production: hold the answer back to check the wait
  // shows straight away (the message, a moving progress bar and steps) instead of a frozen page.
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  let holding = true;
  await page.route("**/sign-in", async (route) => {
    if (holding && route.request().method() === "POST") {
      holding = false;
      await held;
    }
    await route.fallback();
  });
  await answer("fintech");
  await expect(page.getByText("fintech", { exact: true }).last()).toBeVisible();
  await expect(page.getByText("Super. Give me 60 seconds while we spin up a CRO-level recommendation")).toBeVisible({ timeout: 3000 });
  await expect(page.getByRole("progressbar", { name: "Building your recommendation" })).toBeVisible();
  await expect(page.getByText("Reading your answers")).toBeVisible();
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  release();

  // The AI asks before it recommends; still no email asked for.
  await expect(page.getByText(/Test mode: let's work through/)).toBeVisible();
  await expect(page.getByRole("form", { name: "See your recommendation" })).toHaveCount(0);
  await page.getByLabel("Your answer").fill("We close about $20k deals.");
  await page.getByRole("button", { name: "Send" }).click();

  // The headline and two insights show straight away; the rest is blurred until they give an email.
  const teaser = page.getByRole("region", { name: "Your recommendation" });
  await expect(teaser).toContainText("Test mode takeaway");
  await expect(teaser).toContainText("Test mode diagnosis.");
  await expect(teaser).toContainText("Stated by the founder in this conversation.");
  const gate = page.getByRole("form", { name: "See your recommendation" });
  await expect(gate).toBeVisible();
  await expect(page.getByRole("article", { name: "Recommendation" })).toHaveCount(0);
  // Until the email is given, only the recommendation shows: the conversation and the chat box are hidden.
  await expect(page.getByRole("list", { name: "Conversation", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Your answer")).toHaveCount(0);
  // A conversion button under the recommendation and another at the end of the chat, by company name.
  const cta = (where: string) => page.getByTestId(`plan-cta-${where}`).getByRole("button", { name: "Save this and keep going: free Beta access" });
  await expect(cta("card")).toBeVisible();
  await expect(cta("chat")).toBeVisible();
  // Before the email, it takes them to the email box.
  await cta("chat").click();
  await expect(gate.getByLabel("Work email")).toBeFocused();
  await gate.getByLabel("Work email").fill("robin@guestly.test");
  await gate.getByRole("button", { name: "See my recommendation" }).click();
  // Giving the email sends them to their inbox: the full recommendation is behind the sign-in link.
  const inbox = page.getByRole("region", { name: "Check your inbox" });
  await expect(inbox).toContainText("robin@guestly.test");
  await expect(inbox).toContainText("Test mode takeaway");
  await expect(inbox.getByRole("link", { name: /^Open (Gmail|Outlook)$/ }).first()).toBeVisible();
  await expect(page.getByRole("article", { name: "Recommendation" })).toHaveCount(0);
  // The conversation carries on after the email.
  await expect(page.getByRole("list", { name: "Conversation", exact: true })).toContainText("We close about $20k deals.");
  await answer("What should my first AE's quota be?");
  await expect(page.getByRole("list", { name: "Conversation", exact: true })).toContainText("What should my first AE's quota be?");
  await expect(page.getByRole("list", { name: "Conversation", exact: true }).getByText(/Test mode/).last()).toBeVisible();
  // Coming back to the page keeps them on the inbox step.
  await page.reload();
  await expect(page.getByRole("region", { name: "Check your inbox" })).toBeVisible();

  // The advisor sees the whole chat, before and after the email, on the CRM contact and its company.
  const staff = await browser.newContext();
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  await db.query("insert into users (email, auth_user_id, role, name, onboarded_at) values ('guest-admin@e2e.test','e2e:guest-admin@e2e.test','admin','Gia Admin', now()) on conflict (auth_user_id) do update set role = 'admin'");
  const contact = await db.query("select id, company_id, source from crm_contacts where email = 'robin@guestly.test'");
  expect(contact.rows[0]?.source).toBe("Website chat");
  await staff.addCookies([{ name: "gg_e2e_user", value: "guest-admin@e2e.test", domain: "localhost", path: "/" }]);
  const advisor = await staff.newPage();
  await advisor.goto(`/advisor/crm/contacts/${contact.rows[0].id}?tab=chat`);
  const chat = advisor.getByRole("region", { name: "Website chat" });
  await expect(chat.getByRole("list", { name: "Chat 1 messages" })).toContainText("Our pipeline isn't converting and I don't know whether to hire.");
  await expect(chat.getByRole("list", { name: "Chat 1 messages" })).toContainText("What should my first AE's quota be?");
  await expect(chat.getByLabel("Website chat questions")).toContainText("3 of 20 free");
  await expect(chat).toContainText("Company: Guestly");
  await advisor.goto(`/advisor/crm/companies/${contact.rows[0].company_id}`);
  await expect(advisor.getByRole("region", { name: "Website chat" })).toContainText("What should my first AE's quota be?");
  await staff.close();

  // At the cap the chat stops, says so, and offers the two ways on.
  await db.query("update guest_sessions set questions = 10 where email = 'robin@guestly.test'");
  await db.end();
  await page.reload();
  const cap = page.getByRole("region", { name: "Your free questions are used up" });
  await expect(cap).toContainText("You've used your free questions");
  await expect(cap.getByRole("link", { name: "Talk to an advisor" })).toHaveCount(0);
  await expect(cap.getByRole("button", { name: "Get Access to Rally" })).toBeVisible();
  await expect(page.getByLabel("Your answer")).toHaveCount(0);

  // Signing in (the link's landing, /claim) saves it as their account, company and conversation.
  await ctx.addCookies([{ name: "gg_e2e_user", value: "robin@guestly.test", domain: "localhost", path: "/" }]);
  // The link opens the saved conversation in Rally, with no plan offer during the Beta.
  await page.goto("/claim");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: "Our pipeline isn't converting and I don't know whether to hire." })).toBeVisible();
  await page.getByText("See the full reasoning").last().click();
  await expect(page.getByRole("article", { name: "Recommendation" })).toContainText("Test mode takeaway");
  await expect(page.getByRole("region", { name: "Build my action plan" })).toHaveCount(0);
  await expect(page.getByRole("banner").getByText("Guestly", { exact: true })).toBeVisible();
  await ctx.close();
});

/**
 * Chatting on the landing page and then signing up with "Get Access to Rally" (no email in the chat):
 * whatever Rally already heard isn't asked again, and the conversation comes along.
 */
test.skip("signing up from the landing page after a partial chat only asks what Rally hasn't heard", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  await page.getByText("Or ask a question first").click();
  const answer = async (text: string) => {
    await page.getByLabel("Your answer").fill(text);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  };
  await answer("Should we hire our first AE?");
  await expect(page.getByText("What's your name?")).toBeVisible();
  await answer("Pat Partial");
  await expect(page.getByText(/What's your company called\?/)).toBeVisible();
  await answer("Halfway Co");
  await expect(page.getByText("And your role there?")).toBeVisible();
  // The magic link from the landing form lands on /claim.
  await ctx.addCookies([{ name: "gg_e2e_user", value: "pat@halfway.test", domain: "localhost", path: "/" }]);
  await page.goto("/claim");
  await expect(page).toHaveURL(/\/welcome/);
  await expect(page.getByLabel("Your name")).toHaveValue("Pat Partial");
  await expect(page.getByLabel(/Company name/)).toHaveValue("Halfway Co");
});

/** However the sign-in link lands (here, the home page), a finished website chat skips Step 2 and opens as the conversation. */
test.skip("after a full landing-page chat, signing in by any route opens the conversation, not Step 2", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  await page.getByText("Or ask a question first").click();
  const answer = async (text: string) => {
    await page.getByLabel("Your answer").fill(text);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  };
  await answer("Do we need a VP of Sales yet?");
  await expect(page.getByText("What's your name?")).toBeVisible();
  for (const [a, next] of [["Fran Full", /company called/], ["Fullstop", /your role/], ["Founder", /what vertical/]] as const) {
    await answer(a);
    await expect(page.getByText(next).last()).toBeVisible();
  }
  await answer("fintech");
  await expect(page.getByText(/Test mode: let's work through/)).toBeVisible({ timeout: 60_000 });
  await ctx.addCookies([{ name: "gg_e2e_user", value: "fran@work.test", domain: "localhost", path: "/" }]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: "Do we need a VP of Sales yet?" })).toBeVisible();
  await ctx.close();
});
