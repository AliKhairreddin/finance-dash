// Run against a fresh review:local sample ledger. No external traffic is allowed.
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
const host =
  "http://127.0.0.1:" + Number(process.env.FINANCE_REVIEW_PORT || 4173);
const browser = await chromium.launch({
  executablePath: process.env.REVIEW_CHROMIUM,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
page.setDefaultTimeout(4500);
const stage = page.locator(".route-stage").first(),
  dialog = page.getByRole("dialog").last();
const btn = (name, root = page) =>
  root.getByRole("button", { name, exact: typeof name === "string" }).first();
const row = (text) => stage.locator("tr").filter({ hasText: text }).first();
const select = (name, value, root = dialog) =>
  root.getByRole("combobox", { name, exact: true }).first().selectOption(value);
const field = (label, root = dialog) => root.getByLabel(label).first();
const errors = [];
await page.route("**/*", (route) =>
  new URL(route.request().url()).origin === host
    ? route.continue()
    : route.abort(),
);
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400)
    errors.push(new URL(r.url()).pathname + " " + r.status());
});
const snap = async (name) => {
  if (process.env.REVIEW_SCREENSHOTS)
    await page.screenshot({
      path: process.env.REVIEW_SCREENSHOTS + "/" + name + "-step.png",
      animations: "disabled",
    });
};
async function go(name) {
  await page.goto(host + "/?page=" + name);
  await page
    .getByText(/LOCAL PREVIEW.*SAMPLE DATA/)
    .first()
    .waitFor();
  if (name !== "amin-preview") await stage.waitFor();
  await page.waitForLoadState("networkidle");
}
async function test(name, fn) {
  try {
    await fn();
    console.log("PASS", name);
  } catch (e) {
    console.error("FAIL", name, e.message.slice(0, 440));
    console.error((await page.locator("body").innerText()).slice(-450));
    errors.push(name);
    await snap("failure-" + errors.length);
  }
}
try {
  await test("Global search opens the exact invoice, then releases the filter", async () => {
    await go("overview");
    await btn("Find a page").click();
    await page.getByPlaceholder("Find anything").fill("INV-001");
    await page
      .locator("a.search-match")
      .filter({ hasText: "INV-001" })
      .first()
      .click();
    await expect(page).toHaveURL(/invoiceFocus=inv0/);
    await expect(stage.locator("tr.review-focused")).toHaveCount(1);
    await btn("Show all matches").click();
    await expect(stage.locator("tr.review-focused")).toHaveCount(0);
  });
  await test("Company alias conflict links to related contracts and transfers", async () => {
    await go("providers");
    await btn("Add company").click();
    await page
      .getByPlaceholder("Position2, Facebook Direct, client name")
      .fill("Example Media Billing");
    await expect(
      page.getByText("Choose a distinct name or alias.", { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /View contracts/ }),
    ).toHaveAttribute("href", /contractCompany=p3/);
    await expect(
      page.getByRole("link", { name: /Find transfers/ }),
    ).toHaveAttribute("href", /bankQuery=Example%20Media/);
    await go("contracts&contractCompany=p3");
    await btn(/^Needs review/).click();
    await expect(stage).toContainText("Services - Example Media.pdf");
    await btn(/^Expired/).click();
    await expect(stage).not.toContainText("Services - Example Media.pdf");
  });
  await test("Delayed bank capture requires checking the cut-off and supplier balances", async () => {
    const pattern = "**/api/finance-book*";
    await page.route(pattern, async (route) => {
      if (new URL(route.request().url()).origin !== host) return route.abort();
      const response = await route.fetch();
      const data = await response.json();
      for (const row of data.rows.filter((r) => r.item.kind === "treasury")) {
        row.item.at = new Date(
          Date.parse(row.item.at) + 45 * 60 * 1000,
        ).toISOString();
      }
      await route.fulfill({ response, json: data });
    });
    try {
      await go("cash-flow");
      await expect(stage).toContainText("Bank report captured at 07:45");
      for (const key of ["Trust", "Kraken", "Relay"])
        await page.getByLabel(key + " Monday USD").fill("100");
      await page.getByLabel("I checked supplier balances").check();
      await expect(btn("Save all")).toBeDisabled();
      await btn("I checked the cut-off").click();
      await expect(btn("Save all")).toBeEnabled();
      await page.getByLabel("I checked supplier balances").uncheck();
      await expect(btn("Save all")).toBeDisabled();
    } finally {
      await page.unroute(pattern);
    }
  });
  await test("All banks exposes the same allocations as Revolut", async () => {
    await go("banks");
    await btn("Hide card payments").click();
    await expect(stage.getByText("Allocate", { exact: true })).toHaveCount(2);
    await row("We Buy Media").getByText("Allocate").click();
    await btn("Partner payment").click();
    await expect(dialog).toContainText("Partner");
    await snap("bank-allocation");
    await btn("Cancel", dialog).click();
    await go("banks&bankView=revolut&hideCards=1");
    await expect(stage.getByText("Allocate", { exact: true })).toHaveCount(2);
  });
  await test("Top-up read updates the review counter without paying", async () => {
    await go("top-ups");
    await btn("Select all").click();
    const saved = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith("/notifications"),
    );
    await btn("Read").click();
    await saved;
    await go("overview");
    await expect(stage).toContainText("2 records");
    await expect(stage).toContainText(/Top-ups\s*·\s*0/i);
  });
  await test("Monthly ACP and HCP buyers include partner share once", async () => {
    await go("management&closeDay=2026-12-31");
    for (const team of ["ACP", "HCP"]) {
      await btn("Enter", row(team)).click();
      await select("Source", "detail");
      await btn("Build from sources", dialog).click();
      await field(/QuinStreet leads/).fill("1000");
      await field(/Minerva leads/).fill("200");
      await btn("Preview totals", dialog).click();
      await expect(dialog).toContainText("$900.00");
      await expect(dialog).toContainText("$90.00");
      await expect(dialog).toContainText(
        team === "ACP" ? "-$2,690.00" : "$810.00",
      );
      await snap(team + "math");
      await btn("Apply to draft", dialog).click();
      await expect(dialog).toHaveCount(0);
    }
  });
  await test("Read-only preview, collections, follow-ups, activity and stored report", async () => {
    await go("amin-preview");
    await expect(page.locator("body")).toContainText("15,400.00");
    await go("settings&settingsSection=collections");
    await expect(stage).not.toContainText("offline");
    await go(
      "cash-flow-invoices&receivablesView=tracker&trackerView=Tariq+follow-ups",
    );
    await expect(stage).toContainText("LeadPier OLM");
    await go("activity-log");
    await expect(stage).toContainText("Review user");
    await go("cash-flow-received");
    await btn("Check delivery").click();
    await expect(stage).toContainText("Sample recipient");
    await expect(stage.locator("img").first()).toBeVisible();
  });
  await test("Separate activity coverage and repeated monthly claims", async () => {
    await go("revenue");
    await expect(stage).toContainText("2 missing");
    await expect(stage).toContainText(/Missing revenue.*SmartFinancial/);
    await btn("Open without invoice").click();
    await expect(dialog).toContainText("Check existing balances first");
    await expect(btn("Add to Open Invoices", dialog)).toBeDisabled();
    await snap("unbilled-review");
  });
  await test("Weekly agency recheck and no silent rewrite", async () => {
    await go("media-funding");
    await btn("Wagner").click();
    await btn("Check revised spend").click();
    await expect(stage).toContainText("No spend or fee changes");
    await expect(stage).toContainText("7,000.00");
  });
  await test("Missing opening blocks a team total, preserving the rest of the app", async () => {
    await go("top-ups");
    await btn("Select all").click();
    page.once("dialog", (d) => d.accept());
    await page.locator("[data-bulk-paid=true]").click();
    await btn("Funding details", row("Example Media")).click();
    await select("Split with", "Wagner");
    await select("Unit", "%");
    await field(/Cognitive share/).fill("60");
    await field(/Paid with/).fill("Trust");
    await btn("Save", dialog).click();
    await expect(dialog).toHaveCount(0);
    await go("media-funding");
    await btn("Current").click();
    await expect(stage).toContainText("9,700.00");
    await btn("Wagner").click();
    await expect(stage).toContainText("Pending balances");
    await expect(stage).toContainText("200.00");
    await snap("pending-agency");
    await btn("Weekly").click();
    await expect(stage).toContainText("7,000.00");
    await go("overview");
    await expect(stage).toContainText("125,000.00");
  });
  await test("month-cycle", async () => {
    await go("management&closeDay=2025-12-31");
    await expect(btn("Review & approve")).toBeDisabled();
    for (const project of [
      "Cognitive",
      "Wagner",
      "ACP",
      "HCP",
      "Data Grande",
      "Other",
    ]) {
      await btn("Enter", row(project)).click();
      await select(
        "Source",
        project === "Cognitive" || project === "Wagner" ? "net" : "inactive",
      );
      if (project === "Cognitive" || project === "Wagner")
        await field(/Net after/).fill(
          project === "Cognitive" ? "100000" : "4000",
        );
      await btn("Apply to draft", dialog).click();
      await expect(dialog).toHaveCount(0);
    }
    await field(/Month FX/, stage).fill("1.1");
    await expect(stage).toContainText("46,000.00");
    await btn("Save draft").click();
    await expect(btn("Save draft")).toBeDisabled();
    await go("management&closeDay=2025-12-31");
    await btn("Review & approve").click();
    await snap("month-review", dialog);
    await btn("Approve & lock", dialog).click();
    await expect(btn("Print report")).toBeVisible();
    await snap("approved");
    await go("analytics");
    await select("Year", "2025", stage);
    await select("Period", "12", stage);
    await expect(stage).toContainText("46,000.00");
    await go("distribution");
    await expect(stage).toContainText("718,850.00");
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
