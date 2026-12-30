// Test only the isolated fixture. Restart the preview before and after this test.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const host = "http://127.0.0.1:"+Number(process.env.FINANCE_REVIEW_PORT||4173);
const browser = await chromium.launch({
  executablePath: process.env.REVIEW_CHROMIUM,
});
const errors = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 840 },
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === host
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400)
      errors.push(new URL(r.url()).pathname + " · " + r.status());
  });
  page.on("dialog", async (d) => {
    if (d.type() === "confirm" && /paid|record this receipt in merit/i.test(d.message()))
      await d.accept();
    else await d.dismiss();
  });
  async function open(name) {
    await page.goto(host + "/?page=" + name, { waitUntil: "domcontentloaded" });
    await page
      .getByText(/LOCAL PREVIEW.*SAMPLE DATA/)
      .first()
      .waitFor();
    await page.locator(".route-stage").waitFor();
  }
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const submit = async (name, path) => {
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && new URL(r.url()).pathname === path,
    );
    await button(name).click();
    const saved = await response;
    console.log("response", path, saved.status());
    if (!saved.ok()) throw Error(await saved.text());
    if (path.includes("collect") || path.endsWith("payments")) return null;
    return await Promise.race([
      saved.json(),
      new Promise((_, reject) =>
        setTimeout(() => reject(Error("Read timeout")), 3000),
      ),
    ]);
  };
  const test = async (name, fn) => {
    try {
      console.log("test", name);
      await Promise.race([
        fn(),
        new Promise((_, reject) =>
          setTimeout(() => reject(Error("Timed out")), 16500).unref(),
        ),
      ]);
      console.log("PASS", name);
    } catch (e) {
      errors.push(name + " · " + e.message.substring(0, 320));
      console.log("FAIL", name, e.message.slice(0, 440));
    }
  };
  await test("Partial collection, same invoiced reference and frozen cut-off", async () => {
    await open("cash-flow-invoices");
    const row = page
      .locator("tr")
      .filter({ hasText: "Madrivo Makar" })
      .filter({ hasText: "Received" })
      .first();
    await row.getByRole("button", { name: "Received" }).click();
    const modal = page.getByRole("dialog");
    await modal.locator("select").first().selectOption("Slash");
    await modal.locator('input[type="number"]').first().fill("500");
    await submit("Record receipt", "/api/receivables-tracker/collect");
    console.log("wait for close");
    await modal.waitFor({ state: "hidden", timeout: 3500 });
    await page
      .locator("tr")
      .filter({ hasText: "Madrivo Makar" })
      .filter({ hasText: "23,000" })
      .first()
      .waitFor();
    await page
      .locator("tr")
      .filter({ hasText: "Kissterra" })
      .first()
      .getByRole("button", { name: "Received" })
      .click();
    await modal.locator("select").first().selectOption("slash");
    await submit("Record receipt", "/api/invoices/inv0/payments");
    console.log("wait for close");
    await modal.waitFor({ state: "hidden", timeout: 3500 });
  });
  await test("Post the sample receipt once and verify it after reload",async()=>{
    await open("invoices");
    const queue=page.locator(".receipt-sync");
    await queue.locator("summary").click();
    await button("Post receipt to Merit").click();
    await queue.getByText("Verified",{exact:true}).waitFor();
    await open("cash-flow-invoices");
    await queue.locator("summary").click();
    await queue.getByText("Verified",{exact:true}).waitFor();
    assert.equal(await button("Post receipt to Merit").count(),0);
  });
  await test("Schedule changes apply locally and survive reload", async () => {
    await open("revenue");
    await button("Edit schedule").click();
    await page
      .getByRole("dialog")
      .locator("select")
      .first()
      .selectOption("08:00");
    const saved = await submit("Apply schedule", "/api/finance-book");
    assert.equal(saved.item.hour, 8);
    await open("revenue");
    await page
      .getByText(/08:00 Beirut/)
      .first()
      .waitFor();
  });
  await test("Preview a commission change from this Monday", async () => {
    await open("media-funding");
    await page
      .getByText(/Commission rules · Cognitive/)
      .first()
      .click();
    await button("Add dated rule").click();
    const modal = page.getByRole("dialog");
    await modal.locator("select").last().selectOption("Spend");
    await modal.locator('input[type="number"]').first().fill("3");
    await modal.getByText(/Fee per .*30.00/).waitFor();
    await button("Cancel").click();
  });
  await test("Top-up bulk only includes approved payments", async () => {
    await open("top-ups");
    await button("Select all").click();
    const paid = page.locator("[data-bulk-paid=true]");
    assert.match(await paid.innerText(), /1$/);
    const result = await submit(
      await paid.innerText(),
      "/api/top-ups/sample/action",
    );
    assert.equal(result.status, "paid");
  });
  await test("Monday draft is immutable across current payments", async () => {
    await open("cash-flow");
    await page.getByLabel("Trust Monday USD").waitFor();
    assert(await button("Save all").isDisabled());
    for (const key of ["Trust", "Kraken", "Relay"])
      await page.getByLabel(key + " Monday USD").fill("100");
    await page.getByLabel("Relay Monday USD").blur();
    assert(await button("Save all").isDisabled());
    await page.getByLabel("I checked supplier balances").check();
    const saved = await submit("Save all", "/api/cash-flow/snapshots");
    assert.equal(
      saved.cashAccounts.filter((r) => r.id.startsWith("manual-")).length,
      3,
    );
    assert.equal(
      saved.receivables.find((r) => r.name === "Madrivo Makar")?.amount,
      23500,
    );
    assert.equal(
      saved.receivables.find((r) => r.name === "Kissterra")?.amount,
      6700,
    );
    assert.equal(
      saved.openBalances.find((r) => r.name === "Cognitive")?.amount,
      9400,
    );
    assert.equal(
      saved.openBalances.find((r) => r.name === "Wagner")?.amount,
      7000,
    );
    await open("cash-flow");
    await page.getByText("View week", { exact: false }).first().waitFor();
  });
  await test("Directory and weekly draft review without creating invoice", async () => {
    await open("revenue");
    await page
      .locator("tr")
      .filter({ hasText: "Kissterra" })
      .getByRole("button", { name: "Draft", exact: true })
      .first()
      .click();
    await page
      .getByRole("dialog")
      .filter({ hasText: "Review weekly draft" })
      .waitFor();
    await button("Cancel").click();
  });
  await test("Classify one transaction without changing a merchant rule", async () => {
    await open("banks");
    await button("Categorize several").click();
    const form = page.getByRole("dialog");
    const select = form.locator("select").last();
    const option = await select
      .locator("option")
      .filter({ hasText: /Software/ })
      .count();
    if (option) await select.selectOption({ label: "Software" });
    else await select.selectOption({ index: 1 });
    await form.locator("input[type=checkbox]").first().check();
    await form.getByRole("button", { name: "Apply to 1", exact: true }).click();
    await form.waitFor({ state: "hidden" });
  });
} finally {
  await browser.close();
}
if (errors.length) {
  console.log(errors);
  process.exitCode = 1;
}
