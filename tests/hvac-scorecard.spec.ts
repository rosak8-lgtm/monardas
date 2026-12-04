import { test, expect } from "@playwright/test";
import { sanitizeAttribution } from "../src/lib/attribution";
import { validFunnelEvent } from "../src/lib/funnel";
import { validate, type ContactData } from "../src/lib/contact";
import { createResendPayload } from "../src/lib/contact-delivery";

const partner: ContactData = {
  intent: "agency-partner",
  firstName: "Example", lastName: "", company: "Example HVAC Agency",
  email: "example@example.com", companyWebsite: "example.com",
  phone: "", industry: "HVAC", volume: "", crm: "",
  message: "We serve HVAC installers.", website: "", preferredChannel: "email",
};

test("partner intent is distinct, validates and produces distinct notification", () => {
  expect(validate(partner)).toEqual({});
  expect(validate({ ...partner, companyWebsite: "javascript:alert(1)" }).companyWebsite).toBeTruthy();
  expect(validate({ ...partner, companyWebsite: "https://user:pass@example.com" }).companyWebsite).toBeTruthy();
  const payload = createResendPayload(partner, { to: "inbound@monardas.com", from: "website@send.monardas.com" });
  expect(payload.subject).toContain("Agency Partnership Inquiry");
  expect(payload.text).toContain("Company website: example.com");
  expect(payload.text).toContain("referral or co-service partnership");
  expect(payload.reply_to).toBe(partner.email);
});

test("scorecard first-touch attribution and funnel event paths are narrow", () => {
  expect(sanitizeAttribution({ landing_page: "/hvac/scorecard", utm_source: "agency" })).toEqual({
    landing_page: "/hvac/scorecard", utm_source: "agency",
  });
  expect(validFunnelEvent("scorecard_page_view", "/hvac/scorecard")).toBe(true);
  expect(validFunnelEvent("scorecard_share_click", "/hvac/scorecard")).toBe(true);
  expect(validFunnelEvent("scorecard_partner_cta_click", "/hvac/scorecard")).toBe(true);
  expect(validFunnelEvent("scorecard_page_view", "/hvac")).toBe(false);
  expect(validFunnelEvent("scorecard_share_click", "/contact")).toBe(false);
});

test("self-check clearly separates unknown, yes and no; no homeowner data required", async ({ page }) => {
  await page.goto("/hvac/scorecard");
  await expect(page.getByRole("heading", { name: "Complete the checks to see priorities" })).toBeVisible();
  await expect(page.getByText("0 of 5 checks answered")).toBeVisible();
  await expect(page.locator('input[type="number"]')).toHaveValue("25");
  await page.locator("fieldset").nth(0).getByRole("radio", { name: "Yes", exact: true }).check();
  await page.locator("fieldset").nth(1).getByRole("radio", { name: "No", exact: true }).check();
  await expect(page.getByText("2 of 5 checks answered")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Follow-up gaps to address" })).toBeVisible();
  await expect(page.getByText("Improve: Assign one person responsible for the next step.")).toBeVisible();
  await page.locator('input[type="number"]').fill("-1");
  await expect(page.locator('input[type="number"]')).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Unsold estimates reviewed").locator("..").locator("strong")).toHaveText("—");
  await expect(page.getByText("No upload")).toBeVisible();
});

test("agency CTA opens agency-specific form; submission is mocked and sent once", async ({ page }) => {
  await page.goto("/hvac/scorecard");
  await page.getByRole("link", { name: /Discuss a partner introduction/ }).click();
  await expect(page).toHaveURL(/intent=agency-partner/);
  await expect(page.getByRole("heading", { name: "Partner With MONARDAS" })).toBeVisible();
  await expect(page.locator('input[name="intent"]')).toHaveValue("agency-partner");
  await expect(page.getByRole("heading", { name: "Discuss an HVAC Agency Partnership" })).toBeVisible();
  await page.locator("#firstName").fill("Example");
  await page.locator("#company").fill("Example HVAC Agency");
  await page.locator("#email").fill("example@example.com");
  let submissions = 0;
  await page.route("**/api/contact", async (route) => {
    submissions++;
    expect(route.request().postDataJSON()).toMatchObject({
      intent: "agency-partner", firstName: "Example", company: "Example HVAC Agency",
    });
    await route.fulfill({ status: 201, json: { message: "Received", id: "test-only" } });
  });
  await page.locator(".form-submit").click();
  await expect(page.locator(".form-submit")).toBeDisabled();
  expect(submissions).toBe(1);
});

test("scorecard is keyboard and mobile accessible at basic navigation level", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/hvac/scorecard");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("fieldset")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Share tool" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Discuss a Free Backlog Assessment/ })).toBeVisible();
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", await page.locator("body").evaluate(el => el.clientWidth));
});

test("free estimate worksheet is available without registration and contains fictional references only", async ({ page }) => {
  await page.goto("/hvac/scorecard");
  const link = page.getByRole("link", { name: /Download free estimate review CSV/ });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("download", "monardas-hvac-estimate-review.csv");
  const response = await page.request.get("/resources/hvac-estimate-review.csv");
  expect(response.ok()).toBe(true);
  const content = await response.text();
  expect(content.trim().split(/\r?\n/)).toHaveLength(4);
  expect(content).toContain("DEMO-001");
  expect(content).toContain("REVIEW_REQUIRED");
  expect(content).toContain("Opted out");
  expect(content).toContain("Already sold");
  expect(content).not.toContain("@");
  expect(content).not.toContain("APPROVED");
  await expect(page.getByRole("button", { name: "Share the free resources" })).toBeVisible();
});

test("free playbook is discoverable and links to existing pilot without collecting data", async ({ page }) => {
  await page.goto("/hvac/scorecard");
  await page.getByRole("link", { name: /Read the free five-step follow-up playbook/ }).click();
  await expect(page).toHaveURL(/\/hvac\/follow-up-playbook/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("unsold HVAC estimates");
  await expect(page.locator("article")).toHaveCount(5);
  await expect(page.getByRole("link", { name: "Explore the free pilot" })).toHaveAttribute("href", "/hvac/free-pilot?utm_source=playbook&utm_medium=resource");
  await expect(page.locator("form")).toHaveCount(0);
  const sitemap = await page.request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  expect(await sitemap.text()).toContain("/hvac/follow-up-playbook");
});

test("newsletter is optional and uses the expected public Kit landing page", async ({ page }) => {
  for (const [path, campaign] of [["/hvac/scorecard", "hvac_scorecard"], ["/hvac/follow-up-playbook", "hvac_playbook"]]) {
    await page.goto(path);
    const link = page.getByRole("link", { name: "Subscribe to the free MONARDAS newsletter" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "https://monardas-hvac-growth-revenue-recovery.kit.com/0e27c069e8?utm_source=monardas&utm_medium=website&utm_campaign=" + campaign);
    await expect(page.locator('input[type="email"]')).toHaveCount(0);
  }
});


test("sitemap XML exposes unique canonical priority routes and the weekly review", async ({ page }) => {
  const response = await page.request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/(?:application|text)\/xml/i);
  const xml = await response.text();
  const parsed = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "application/xml");
    return {
      root: doc.documentElement.localName,
      namespace: doc.documentElement.namespaceURI,
      error: doc.getElementsByTagName("parsererror").length > 0,
      locations: Array.from(doc.getElementsByTagNameNS("http://www.sitemaps.org/schemas/sitemap/0.9", "loc"), (el) => el.textContent?.trim() ?? ""),
    };
  }, xml);
  expect(parsed.error).toBe(false);
  expect(parsed.root).toBe("urlset");
  expect(parsed.namespace).toBe("http://www.sitemaps.org/schemas/sitemap/0.9");
  expect(new Set(parsed.locations).size).toBe(parsed.locations.length);
  const required = ["/", "/hvac", "/hvac/free-pilot", "/hvac/scorecard", "/hvac/follow-up-playbook", "/resources/hvac-weekly-estimate-review"];
  expect(parsed.locations).toEqual(expect.arrayContaining(required.map((path) => new URL(path, "https://monardas.com").href)));
  for (const address of parsed.locations) {
    const url = new URL(address);
    expect(url.origin).toBe("https://monardas.com");
    expect(url.search + url.hash).toBe("");
  }
  for (const path of required) {
    const result = await page.request.get(path, { maxRedirects: 0 });
    expect(result.status(), path).toBe(200);
  }
});

test("weekly review has a direct commercial entry, correct canonical and no signup gate", async ({ page }) => {
  await page.goto("/hvac");
  await expect(page.locator('a[href="/hvac/follow-up-playbook"]').first()).toBeVisible();
  await page.locator('a[href="/resources/hvac-weekly-estimate-review"]').first().click();
  await expect(page).toHaveURL(/\/resources\/hvac-weekly-estimate-review$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("15-minute weekly estimate review");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://monardas.com/resources/hvac-weekly-estimate-review");
  await expect(page.locator("form")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "subscribe to the free newsletter" })).toHaveAttribute("href", /^https:\/\/monardas-hvac-growth-revenue-recovery\.kit\.com\/0e27c069e8\?/);
});


test("homepage has one concise and accurate search description", async ({ page }) => {
  await page.goto("/");
  const description = page.locator('meta[name="description"]');
  await expect(description).toHaveCount(1);
  const value = (await description.getAttribute("content")) ?? "";
  expect(value.length).toBeGreaterThanOrEqual(100);
  expect(value.length).toBeLessThanOrEqual(160);
  expect(value).toContain("U.S. HVAC contractors");
  expect(value).toContain("30-day free pilot");
  expect(value).toContain("up to 25 eligible quotes");
});
