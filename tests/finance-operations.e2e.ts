import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
import { getSnapshot } from "../server/store";
import { keyOf, coreProjects, sharesFor, validateEntry, type Entry } from "../shared/financeClose";
const vite = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const fixture: Entry[] = [
  {
    kind: "earning",
    date: "2024-01-01",
    partner: "LeadPier",
    account: "OLM",
    team: "Wagner",
    leads: 9876.12,
    clicks: 10,
    payer: "OLM",
    cycle: "monthly",
    source: "Partner report",
    due: "",
    fee: 12,
    note: "Old note",
  },
  {
    kind: "month",
    date: "2024-01-31",
    status: "approved",
    salaryEUR: 10000,
    rate: 1.1,
    cpPct: 25,
    note: "",
    projects: coreProjects.map((project) => ({
      project,
      mode: project === "Other" ? "inactive" : "detail",
      net: 0,
      spend: 4200,
      fees: 80,
      expenses: 650,
      revenue: 9700,
      note: "",
    })),
    splits: coreProjects.map((project) => ({ project, shares: sharesFor(project, "2024-01-31", []) })),
  },
  { kind: "opening", balances: [20000, 35000, 15000, 18500], date: "2024-12-31", note: "" },
  { kind: "crypto", usd: 19600, date: "2025-01-06", note: "" },
  {
    kind: "agency",
    agency: "Example Media",
    team: "Cognitive",
    action: "Opening",
    date: "2025-01-05",
    usd: 1500,
    commission: 0,
    note: "",
  },
];
fixture.forEach(validateEntry);
const topUp = {
  _id: "sample",
  version: 1,
  number: 1,
  companyName: "Example Media",
  member: "Example",
  team: "Cognitive",
  entity: "dn",
  amount: 500,
  currency: "USD",
  status: "approved",
  priority: "Normal",
  notes: "",
  paymentMethod: "Bank Transfer",
  draftStatus: "not_applicable",
  createdAt: "2025-01-03T07:00:00Z",
  events: [],
  accountNames: [],
  bmNames: [],
};
const failures: string[] = [];
try {
  await vite.listen();
  const base = vite.resolvedUrls!.local[0];
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    page.setDefaultTimeout(4500);
    let route = "";
    const posts: string[] = [];
    const screen = async (name: string) => {
      if (process.env.UI_OUT)
        await page.screenshot({ path: process.env.UI_OUT + "/" + name + width + ".png", animations: "disabled" });
    };
    page.on("pageerror", (e) => {
      console.error(e.stack?.slice(0, 400));
      failures.push(route + " " + e.message);
    });
    await page.route("**/*", async (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (url.origin !== new URL(base).origin) return r.abort();
      if (!url.pathname.startsWith("/api/")) return r.continue();
      const path = url.pathname.slice(5);
      let json: unknown = {};
      if (req.method() === "POST") {
        posts.push(path);
      }
      if (path === "session") json = { username: "Ali M", role: "administrator" };
      if (path === "dashboard") json = getSnapshot();
      if (path === "finance-book")
        json = {
          next: null,
          rows: fixture.map((item, i) => ({
            item,
            key: keyOf(item, "item" + i),
            by: "Example",
            version: 1,
            at: "",
          })),
        };
      if (path === "notifications")
        json = { items: [], unread: 0, pending: 0, topUps: 0, indexing: false, next: null };
      if (path === "top-ups/summary") json = { pending: 0, approved: 1 };
      if (path === "transactions") json = { transactions: [], continueCursor: null, isDone: true, totalCount: 0 };
      if (path === "receivables-tracker") json = { items: [], receipts: [], canEdit: true };
      if (path === "redtrack")
        json = {
          fromDate: url.searchParams.get("fromDate"),
          toDate: url.searchParams.get("toDate"),
          currency: "USD",
          timezone: "UTC",
          savedAt: "2025-01-06T03:00:00Z",
          fetchedAt: "2025-01-06T03:00:00Z",
          rows:
            route === "revenue"
              ? [{ offer: "LeadPier", offerSource: "other", conversions: 1, revenue: 12345 }]
              : [],
          syncedDates: [],
          sources: [],
          links: [],
        };
      if (path === "amex/statements/accounts") json = [];
      if (path === "media-funding")
        json = { providers: [], accounts: [], unassigned: [], transactions: [], snapshots: [], assignments: [] };
      if (path === "top-ups")
        json = {
          page: [topUp, { ...topUp, number: 2, _id: "pending", status: "pending" }],
          isDone: true,
          continueCursor: "",
        };
      if (path === "contracts" || path === "documents") json = { page: [], isDone: true, continueCursor: "" };
      if (path === "media-spend") return r.fulfill({ status: 503, json: { message: "Fixture offline" } });
      await r.fulfill({ json });
    });
    const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
    const checkWidth = async (name: string) => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 2) failures.push(name + " overflow " + overflow + " at " + width);
    };
    for (route of (
      process.env.UI_PAGES ||
      "overview distribution management analytics revenue banks top-ups media-funding cash-flow cash-flow-invoices invoices expenses documents providers contracts media-spend redtrack"
    ).split(" ")) {
      try {
        await page.goto(base + "?page=" + route);
        await page.locator(".route-stage").waitFor();
        await page.waitForTimeout(300);
        const text = await page.locator(".route-stage").innerText();
        console.log(route, width, text.slice(0, 70).replaceAll("\n", " "));
        assert.ok(text.trim().length > 2);
        assert.ok(!text.includes("Finance records could not be refreshed"));
        await checkWidth(route);
        await screen(route);
        if (route === "distribution") {
          assert.ok(text.includes("Rest without crypto") && text.includes("$88,500.00"));
          const header = page
            .locator("table[aria-label='Partner balances in USD'] th")
            .first()
            .locator("button")
            .first();
          await header.click();
          assert.equal(new URL(page.url()).searchParams.get("partnerBookSort"), "Partner");
          await header.click();
          assert.equal(new URL(page.url()).searchParams.get("partnerBookDir"), "desc");
          await click("Record payment");
          await page.getByRole("dialog").waitFor();
          await screen("payment");
          await checkWidth("payment");
          await click("Cancel");
          await click("Paid");
          await click("Project rules");
        }
        if (route === "revenue") {
          await click("Check account");
          const form = page.getByRole("dialog");
          assert.equal(await form.getByLabel("Account", { exact: true }).inputValue(), "OLM");
          assert.equal(await form.getByLabel("Lead or other revenue · USD").inputValue(), "");
          assert.equal(await form.getByLabel("Deduction").inputValue(), "0");
          assert.equal(await form.getByLabel("Invoice cycle").isDisabled(), true);
          await click("Cancel");
          await click("Add revenue");
          await page.getByRole("dialog").waitFor();
          await checkWidth("add-account");
          const picker = page.getByRole("button", { name: "Expected payment: Select date" });
          await picker.click();
          const calendar = page.locator(".calendar-date-picker-popover");
          await calendar.getByRole("button", { name: "Cancel" }).click();
          await picker.click();
          await calendar.locator(".bank-calendar-grid button:enabled").first().click();
          await calendar.getByRole("button", { name: "Apply" }).click();
          await page.getByRole("button", { name: /^Expected payment: (?!Select date)/ }).waitFor();
          await click("Cancel");
        }
        if (route === "cash-flow") {
          await page.locator(".monday-close summary").click();
          await checkWidth("monday-review");
        }
        if (route === "banks") {
          await click("Hide card payments");
          assert.ok(page.url().includes("hideCards=1"));
          await click("Categorize");
          await click("Rules");
          await checkWidth("bank-rules");
        }
        if (route === "management") {
          await click("Add project");
          await page.getByRole("dialog").waitFor();
          await page.keyboard.press("Escape");
        }
        if (route === "top-ups") {
          await click("Select all");
          await page
            .getByRole("button", { name: /Mark paid/ })
            .first()
            .waitFor();
          await checkWidth("bulk");
          await screen("selected");
          await click("Clear selection");
        }
        if (route === "media-funding") {
          await click("Wagner");
          await click("Cognitive");
        }
      } catch (err) {
        failures.push(route + " " + width + " " + String(err).slice(0, 420));
      }
    }
    assert.equal(
      posts.some((p) => p === "finance-book" || p.startsWith("top-ups/")),
      false,
    );
    await page.close();
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  await vite.close();
}
