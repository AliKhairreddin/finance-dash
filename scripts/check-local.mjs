import { chromium } from "@playwright/test";
const host = "http://127.0.0.1:"+Number(process.env.FINANCE_REVIEW_PORT||4173);
const browser = await chromium.launch({
  executablePath: process.env.REVIEW_CHROMIUM,
});
const routes = process.argv.slice(2);
let failures = 0;
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === host
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage();
    const errors = new Set();
    const missing = new Set();
    page.on("pageerror", (e) => errors.add(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) missing.add(new URL(r.url()).pathname);
    });
    for (const name of routes.length
      ? routes
      : [
          "overview",
          "banks",
          "cash-flow",
          "cash-flow-invoices",
          "revenue",
          "media-funding",
          "media-spend",
          "redtrack",
          "invoices",
          "expenses",
          "documents",
          "top-ups",
          "analytics",
          "management",
          "distribution",
          "providers",
          "contracts",
          "settings",
          "settings&settingsSection=categories",
          "preview",
          "activity-log",
          "cash-flow-received",
        ]) {
      errors.clear();
      missing.clear();
      await page.goto(host + "/?page=" + name, {
        waitUntil: "domcontentloaded",
      });
      await page
        .locator(".route-stage")
        .waitFor({ timeout: 2200 })
        .catch(() => {});
      await page.waitForTimeout(620);
      const local = await page.getByText(/LOCAL PREVIEW/).count();
      if (!local) throw Error("Expected sample server");
      const route = await page.locator(".route-stage").count();
      const body = await page.locator(".route-stage").innerText();
      if (/is not iterable|Cannot read properties|Local preview · this source is offline|Activity data is incomplete|Application error/i.test(body))errors.add("Page content failed");
      if (!route || errors.size || missing.size) failures++;
      const metrics = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        ...Array.from(document.querySelectorAll("table"))
          .filter(
            (t) =>
              t.offsetWidth > 0 && t.offsetWidth > t.parentNode.clientWidth + 5,
          )
          .map((t) => [
            t.className.slice(0, 27),
            t.offsetWidth,
            t.parentNode.clientWidth,
          ]),
      ]);
      if (metrics[0] > width + 1) failures++;
      console.log(
        width,
        name,
        route ? "ok" : "FAIL",
        JSON.stringify(metrics),
        Array.from(errors).join("|").slice(0, 140),
        Array.from(missing).join(","),
      );
      if (process.env.REVIEW_SCREENSHOTS)
        await page.screenshot({
          animations: "disabled",
          path: process.env.REVIEW_SCREENSHOTS + "/" + name + width + ".png",
        });
      if (name === "top-ups" || name === "cash-flow-invoices") {
        const button = page
          .getByRole("button", { name: "Select all", exact: true })
          .first();
        if (await button.isVisible()) {
          await button.click();
          await page.waitForTimeout(90);
          console.log(
            "bulk",
            name,
            await page
              .getByText(/Mark paid · [1-9]|Allocate deposit|Received ·/)
              .count(),
          );
        }
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
}
if (failures) process.exitCode = 1;
