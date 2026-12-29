import { createServer } from "vite";
import { chromium } from "@playwright/test";
import { getSnapshot } from "../server/store";
import { buildManagementReport } from "../shared/managementReport";
import { syntheticManagementReportSheets } from "../shared/testFixtures/managementReport";
import assert from "node:assert/strict";
const { dashboard } = buildManagementReport(syntheticManagementReportSheets(), {
  asOf: "2026-05-31",
  importedAt: "2026-06-01",
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
try {
  await vite.listen();
  const base = vite.resolvedUrls!.local[0];
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(15000);
    let read = false,
      empty = false;
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*",r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
    await page.route("**/api/**", async (r) => {
      const req = r.request(),
        url = new URL(req.url()),
        path = url.pathname;
      let json: unknown = {};
      if (path === "/api/session") json = { username: "Ali M", role: "administrator" };
      if (path === "/api/dashboard") json = getSnapshot();
      if (path === "/api/finance-book") json = {rows:[],next:null};
      if (path === "/api/management-report") json = { dashboard };
      if (path === "/api/monthly-review/list") json = { rows: [], next: null };
      if (path === "/api/monthly-review/contacts")
        json = { Amin: "a@example.com", Sanjin: "s@example.com", Ben: "b@example.com" };
      if (path === "/api/notifications") {
        if (req.method() === "POST") read = true;
        const item = {
          id: "1",
          title: "Finance review",
          description: "Review the numbers and publish for owner approval.",
          department: "Finance",
          period: "May 2026",
          submittedBy: "Meet",
          submittedAt: Date.now() - 9e8,
          startedAt: Date.now() - 9e8,
          dueAt: Date.now() - 1,
          status: "Waiting Finance Review",
          kind: "action",
          read,
          href: "/?page=management&managementPeriod=2026-05-31&financeReview=open",
        };
        json = {
          items: empty
            ? []
            : url.searchParams.get("view") === "history"
              ? [item, { ...item, id: "2", kind: "info", title: "Owner approval", status: "Approved", read: true }]
              : [item],
          next: null,
          unread: read ? 0 : 1,
          pending: empty ? 0 : 1,
          indexing: false,
        };
      }
      await r.fulfill({ json });
    });
    await page.goto(base);
    await page.getByText("Waiting Finance Review").first().waitFor();
    const panel = page.getByRole("region", { name: "Action Required" });
    await panel.screenshot({ path: (process.env.UI_OUT??"output/notifications")+"/panel" + width + ".png" });
    assert.equal(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true);
    await page.getByRole("button", { name: "Mark read" }).first().click();
    await page.getByRole("button", { name: "Notifications, 0 unread" }).waitFor();
    assert.equal(await panel.getByText("Review Now").count(), 1);
    await page.getByRole("button", { name: "Notifications, 0 unread" }).click();
    await page.getByText("Information", { exact: true }).waitFor();
    await page.getByRole("dialog").screenshot({ path: (process.env.UI_OUT??"output/notifications")+"/dialog" + width + ".png" });
    await page.getByRole("button", { name: "Review Now" }).click();
    await page.locator(".owner-publish[open]").waitFor();
    assert.equal(await page.locator(".owner-publish select").first().inputValue(), "2026-05-31");
    empty = true;
    await page.goto(base);
    await page.getByText("No pending actions").waitFor();
    assert.deepEqual(errors, []);
    console.log("Verified notifications and finance review at", width, "px");
    await page.close();
  }
} finally {
  await browser.close();
  await vite.close();
}
