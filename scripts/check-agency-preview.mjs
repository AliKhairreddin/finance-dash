import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const host = "http://127.0.0.1:"+Number(process.env.FINANCE_REVIEW_PORT||4173);
const browser = await chromium.launch({
  executablePath: process.env.REVIEW_CHROMIUM,
});
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === host &&
      route.request().method() === "GET"
        ? route.continue()
        : route.abort(),
    );
    await page.goto(host + "/?page=media-funding");
    await page
      .getByText(/LOCAL PREVIEW.*SAMPLE DATA/)
      .first()
      .waitFor();
    await page
      .getByText(/Compare Cognitive sheet/)
      .first()
      .click();
    const day = (
      await page
        .getByRole("button", { name: /^Week ending:/ })
        .getAttribute("aria-label")
    ).split(": ")[1];
    for (const label of ["Sheet through Sunday", "Sheet updated"]) {
      const trigger = page.getByRole("button", {
        name: new RegExp("^" + label + ":"),
      });
      await trigger.click();
      const dlg = page.getByRole("dialog", { name: label });
      await dlg.getByRole("button", { name: "Cancel" }).click();
      await trigger.click();
      const cell = dlg.getByRole("gridcell", { name: day, exact: true });
      if (!(await cell.count()))
        await dlg.getByRole("button", { name: "Previous month" }).click();
      await cell.click();
      await dlg.getByRole("button", { name: "Apply" }).click();
      assert.equal(
        await trigger.getAttribute("aria-label"),
        label + ": " + day,
      );
    }
    const input = page.getByLabel("Agency and USD balance");
    await input.fill("Example Media\t12400\t200\t3200\t0\t0\t9400");
    await page.getByRole("button", { name: "Compare only" }).click();
    const review = page.getByRole("button", { name: "Review · Paid, Spend" });
    await review.click();
    const table = page.getByRole("table", { name: "Weekly comparison in USD" });
    assert.equal(await table.locator("tbody tr").count(), 6);
    await table.getByRole("button", { name: /Book/ }).click();
    assert.equal(
      new URL(page.url()).searchParams.get("agencyWeeklyCheckSort"),
      "Book",
    );
    await table.getByRole("button", { name: /Book/ }).click();
    assert.equal(
      new URL(page.url()).searchParams.get("agencyWeeklyCheckDir"),
      "desc",
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS weekly agency detail · calendars, offsetting variances and sorting",
      width,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
