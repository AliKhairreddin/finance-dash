import test from "node:test";
import assert from "node:assert/strict";
import {
  pullProsper,
  readProsper,
  localQuin,
  pullConfiguredQuin,
  quinPreviewMessage,
} from "./projectReports";
import {
  buyerLines,
  checkPeriod,
  grandeReport,
  mediaReport,
  prepareProjects,
  priorSunday,
} from "../shared/projectReports";
import { hasDailyReport } from "../shared/quinstreet";
import { sourceLabels, sourceTotals } from "../shared/projectWorksheet";
import {
  coreProjects,
  validateEntry,
  type Project,
  type Month,
} from "../shared/financeClose";
import type { RevenuePartner, RevenueRun } from "../shared/types";
const cutoff = "2024-05-02";
const periodStart = "2024-05-01";
const days = [periodStart, cutoff];
function campaigns() {
  return [29264, 34982].map((id, i) => ({
    campaign: {
      id,
      leads_total: 35,
      breakdown: days.map((date, j) => ({ date, leads_total: 17 + j })),
    },
    buyers: [
      {
        id: 7,
        name: i ? "ExchangeFlo shared" : "AWL",
        gross_revenue: 23,
        returned_revenue: 1,
        net_revenue: 22,
      },
      {
        id: 9,
        name: "QuinStreet",
        gross_revenue: 200,
        returned_revenue: 0,
        net_revenue: 200,
      },
    ],
    suppliers: [{ private: "DO NOT RETURN" }],
  }));
}
const blank = (project: string): Project => ({
  project,
  mode: "pending",
  spend: 0,
  net: 0,
  note: "",
  fees: 0,
  expenses: 0,
  revenue: 0,
});
const table =
  "Product\tLead Rev\tClk Rev\tRevenue\nAuto\t30.00\t5\t35\nHome\t75\t2\t77\nTotal\t105\t7\t112";
const manual = () => coreProjects.map(blank);
const data =
  "Campaign\tStatus\tRevenue\tSpend\tPostback revenue\nCID0001\tLive\t$10.22\t21\t500\nCID0002\tPaused\t4.78\t65\t999";
test("Beirut Monday cutoff remains in the preceding Sunday's month and rejects incomplete periods", () => {
  assert.equal(priorSunday("2027-02-01"), "2027-01-31");
  assert.equal(
    checkPeriod(priorSunday("2027-01-04"), "2027-01-04"),
    "2027-01-01",
  );
  assert.throws(() => checkPeriod("2027-01-04", "2027-01-04"));
  assert.throws(() => checkPeriod("2024-02-30"));
});
test("Lead Prosper uses only aggregate stats for both campaign IDs, without echoing secrets or raw rows", async () => {
  const report = await pullProsper(
    cutoff,
    "test-secret-only",
    async (input, init) => {
      const url = new URL(String(input));
      assert.equal(
        url.origin + url.pathname,
        "https://api.leadprosper.io/public/v2/stats",
      );
      assert.equal(url.searchParams.get("start_date"), periodStart);
      assert.equal(url.searchParams.get("end_date"), cutoff);
      assert.equal(url.searchParams.get("timezone"), "America/New_York");
      assert.deepEqual(url.searchParams.getAll("campaign[]"), [
        "29264",
        "34982",
      ]);
      assert.equal(init?.method, "GET");
      assert.equal(init?.redirect, "error");
      assert.equal(
        new Headers(init.headers).get("Authorization"),
        "Bearer test-secret-only",
      );
      return Response.json(campaigns());
    },
  );
  assert.doesNotMatch(JSON.stringify(report), /test-secret-only|DO NOT RETURN/);
  assert.deepEqual(report.counts, [35, 35]);
  const rows = buyerLines(report.buyers!);
  assert.deepEqual(
    rows.map((r) => r.amount),
    [23, 1, 22],
  );
  assert.equal(rows[2].project, "HCP");
  const merged = prepareProjects(manual(), report, cutoff);
  assert.equal(merged[2].revenue, 22);
  assert.equal(merged[2].worksheet!.checks![0].leads, 35);
  report.buyers![1].destination = "EverQuote";
  assert.throws(() => buyerLines(report.buyers!), /dedicated/);
});
test("Missing days, duplicate campaigns, inconsistent returns and unmapped buyers fail closed", () => {
  const c = campaigns();
  c[0].campaign.breakdown.pop();
  assert.throws(() => readProsper(c, cutoff), /incomplete/);
  const a = campaigns();
  assert.throws(() => readProsper([...a, a[0]], cutoff), /duplicate/);
  const b = campaigns();
  b[0].buyers[0].returned_revenue = 3;
  assert.throws(() => readProsper(b, cutoff), /reconcile/);
  const d = campaigns();
  d[0].buyers[0].name = "Unassigned";
  assert.throws(
    () => prepareProjects(manual(), readProsper(d, cutoff), cutoff),
    /Assign/,
  );
});
test("Provider error bodies and authentication values do not enter previews", async () => {
  await assert.rejects(
    pullProsper(
      cutoff,
      "test-secret",
      async () =>
        new Response("test-secret", {
          status: 429,
          headers: { "retry-after": "33" },
        }),
    ),
    (e: Error & { retryAt: number }) =>
      e.retryAt > Date.now() + 32000 && !String(e).includes("test-secret"),
  );
});
test("QMP uses one OAuth exchange and a single download per period for both products", async () => {
  const payload = {
    data: {
      numberOfRecords: 4,
      columns: [
        "date",
        "category",
        "total_earn",
        "clicks",
        "grs_leads",
        "payable_leads",
        "click_earn",
        "lead_earn",
      ],
      records: ["Auto Insurance", "Home Insurance"].flatMap((p, i) =>
        days.map((date) => ({
          0: date,
          1: p,
          2: 10 + i,
          3: 4,
          4: 3,
          5: 2,
          6: 4 + i,
          7: 6,
        })),
      ),
    },
  };
  let n = 0;
  const report = await localQuin(
    cutoff,
    {
      clientId: "demo",
      clientSecret: "demo-secret",
      reportKey: "sample-report",
    },
    async (input, init) => {
      const u = new URL(String(input));
      assert.equal(u.origin, "https://reporting.qmp.ai");
      assert.equal(init?.redirect, "error");
      n++;
      if (n === 1) {
        assert.equal(init.method, "POST");
        return Response.json({ access_token: "masked" });
      }
      assert.equal(init.method, "GET");
      assert.equal(u.searchParams.get("endDate"), cutoff);
      return Response.json(payload);
    },
  );
  assert.equal(n, 2);
  assert.deepEqual(
    report.lines.map((l) => l.amount),
    [12, 8, 12, 10],
  );
  const missingClick = { ...payload.data.records[3], 6: null, 7: "11.00" };
  const checkSplit = async (row: unknown) => localQuin(
    cutoff, { clientId: "test", clientSecret: "test", reportKey: "test" },
    async (url) => Response.json(String(url).includes("generatetoken")
      ? { access_token: "temporary" }
      : { data: { ...payload.data, records: [...payload.data.records.slice(0, 3), row] } }),
  );
  const split = await checkSplit(missingClick);
  assert.deepEqual(split.reconciledZeros, ["Home " + cutoff + " clicks"]);
  assert.deepEqual(split.lines.map(line => line.amount), [12, 8, 17, 5]);
  await assert.rejects(checkSplit({ ...missingClick, 7: 10.99 }), /Missing click_earn/);
  const filter = { categoryField: "category", categoryValue: "Auto Insurance" };
  payload.data.records[1][0] = periodStart;
  assert.equal(hasDailyReport(payload, filter, periodStart, cutoff), false);
});
test("Configured QuinStreet rules require two unique products with matching range and verified split", async () => {
  const rules = ["Auto", "Home"].map((n) => ({
    categoryValue: n + " Insurance",
    source: "quinstreet",
    enabled: true,
    revenueField: "total_earn",
    categoryField: "category",
    currency: "USD",
  })) as RevenuePartner[];
  const run = {
    status: "pulled",
    revenue: 29,
    clickRevenue: 14,
    leadRevenue: 15,
    periodStart,
    periodEnd: cutoff,
    createdAt: new Date().toISOString(),
    currency: "USD",
  } as RevenueRun;
  const report = await pullConfiguredQuin(cutoff, rules, async () => run);
  assert.equal(report.lines.length, 4);
  await assert.rejects(
    pullConfiguredQuin(cutoff, [...rules, rules[1]], async () => run),
  );
  await assert.rejects(
    pullConfiguredQuin(cutoff, rules, async () => ({
      ...run,
      clickRevenue: 25,
    })),
  );
  await assert.rejects(
    pullConfiguredQuin(cutoff, rules, async () => ({
      ...run,
      periodStart: cutoff,
    })),
  );
});
test("MediaAlpha parses displayed and CSV formats, checking both products and the combined total", () => {
  assert.deepEqual(
    mediaReport(table, cutoff).lines.map((l) => l.amount),
    [30, 5, 75, 2],
  );
  assert.equal(
    mediaReport(
      'Product,Clk Rev,Lead Rev,Revenue\nHome,"$1,200.15",0,"$1,200.15"\nAuto,3,0,3',
      cutoff,
    ).lines[1].amount,
    1200.15,
  );
  for (const bad of [
    table.replace("Home", "Auto"),
    table.replace("112", "110"),
    table.replace("75", ""),
    table.replace("35", "65"),
  ])
    assert.throws(() => mediaReport(bad, cutoff));
});
test("Data Grande uses actual revenue including paused rows, never spend or Postback, and blocks pending or incomplete dates", () => {
  const dg = grandeReport(data, cutoff, "15");
  const p = prepareProjects(manual(), dg, cutoff)[4];
  assert.equal(p.revenue, 15);
  assert.equal(p.spend, 0);
  assert.throws(() =>
    grandeReport(data.replace("CID0002", "CID01"), cutoff, "15"),
  );
  assert.throws(() => grandeReport(data, cutoff, "14"));
  assert.throws(() =>
    grandeReport("Campaign,Date,Revenue\nCID1,2024-05-01,5", cutoff, "5"),
  );
  assert.throws(() =>
    prepareProjects(
      manual(),
      grandeReport(data.replace("Live", "Review pending"), cutoff, "15"),
      cutoff,
    ),
  );
  assert.throws(() =>
    grandeReport("Campaign,Postback revenue\nCID1,100", cutoff, "100"),
  );
});
test("Replacing cumulative figures never alters manual spend, other costs, or other projects", () => {
  const rows = manual(),
    p = rows[2],
    labels = sourceLabels("ACP"),
    values = labels.map(() => 0);
  values[labels.indexOf("Meta")] = 333;
  values[labels.indexOf("Operating costs")] = 712;
  rows[2] = {
    ...p,
    mode: "detail",
    ...sourceTotals("ACP", values),
    worksheet: { through: cutoff, checked: true, values },
  };
  const report = mediaReport(table, cutoff);
  const once = prepareProjects(rows, report, cutoff),
    twice = prepareProjects(once, report, cutoff);
  assert.deepEqual(once, twice);
  assert.equal(twice[2].worksheet?.checked, false);
  assert.equal(twice[2].spend, 333);
  assert.equal(
    twice[2].worksheet!.values[labels.indexOf("Operating costs")],
    712,
  );
  assert.equal(twice[2].revenue, 35);
  assert.equal(twice[4], rows[4]);
  assert.equal(rows[2].revenue, 0);
  assert.throws(() => prepareProjects(once, report, "2024-05-01"));
  assert.throws(
    () =>
      prepareProjects(once, { ...report, through: "2024-05-01" }, "2024-05-01"),
    /later/,
  );
  assert.throws(() =>
    prepareProjects(
      once,
      {
        ...report,
        lines: [
          ...report.lines,
          { project: "ACP", label: "Meta", amount: 999 },
        ],
      },
      cutoff,
    ),
  );
  const month: Month = {
    kind: "month",
    date: "2024-05-31",
    status: "draft",
    salaryEUR: 8000,
    rate: 0,
    cpPct: 25,
    projects: twice,
    note: "",
    splits: [],
  };
  assert.doesNotThrow(() => validateEntry(month));
});

test("Lead Prosper reconciles fractional cents before rounding and handles signed returns", () => {
  const c = campaigns();
  Object.assign(c[0].buyers[0], {
    gross_revenue: "11.005",
    returned_revenue: -0.0025,
    net_revenue: "11.0025",
  });
  const report = readProsper(c, cutoff);
  const awl = report.buyers![0];
  assert.equal(awl.gross, 11.01);
  assert.equal(awl.returned, 0.01);
  assert.equal(prepareProjects(manual(), report, cutoff)[2].revenue, 11);
  Object.assign(c[0].buyers[0], { gross_revenue: null });
  assert.throws(() => readProsper(c, cutoff), /missing/);
});
test("Optics clipboard table accepts wrapped campaign links, rejects other companies", () => {
  const copy =
    "CAMPAIGN\tSTATUS\tSPEND\tREVENUE\tPROFIT\nCID0011\nDay by day →\nVisit site ↗\nAuto Insurance · Google · Clicks\tLive\t$10.00\t$5.13\t-$4.87\nCID0012\tPaused\t$0\t$3.00\t$3.00";
  assert.equal(grandeReport(copy, cutoff, "8.13").lines[0].amount, 8.13);
  assert.throws(
    () => grandeReport("Campaign,Company,Revenue\nCID1,Other,4", cutoff, "4"),
    /Digital Nudge/,
  );
});

test("A Beirut Monday preview remains provisional until the reporting day ends at source, including cached reports", () => {
  const d = "2024-05-02";
  const lead = readProsper(campaigns(), d);
  const publisher = mediaReport(table, d);
  for (const [report, midnight] of [
    [lead, "2024-05-03T04:00:00Z"],
    [publisher, "2024-05-03T07:00:00Z"],
    [
      {
        ...publisher,
        source: "QuinStreet" as const,
        method: "API" as const,
        lines: publisher.lines.map((l) => ({
          ...l,
          label: l.label.replace("MediaAlpha", "QuinStreet"),
        })),
      },
      "2024-05-03T07:00:00Z",
    ],
  ] as const) {
    const early = new Date(Date.parse(midnight) - 1).toISOString();
    assert.throws(
      () => prepareProjects(manual(), { ...report, at: early }, d),
      /Preview only/,
    );
    const projects = prepareProjects(manual(), { ...report, at: midnight }, d);
    const month: Month = {
      kind: "month",
      date: "2024-05-31",
      status: "draft",
      salaryEUR: 8000,
      rate: 0,
      cpPct: 25,
      projects,
      note: "",
      splits: [],
    };
    assert.doesNotThrow(() => validateEntry(month));
    projects[2].worksheet!.checks![0].at = early;
    assert.throws(() => validateEntry(month), /report references/);
  }
});

test("US winter time is respected for reports taken while Beirut is already on the next day", () => {
  const report = mediaReport(table, "2024-12-29");
  assert.throws(
    () =>
      prepareProjects(
        manual(),
        { ...report, at: "2024-12-30T07:59:59Z" },
        report.through,
      ),
    /Pacific/,
  );
  assert.doesNotThrow(() =>
    prepareProjects(
      manual(),
      { ...report, at: "2024-12-30T08:00:00Z" },
      report.through,
    ),
  );
});

test("Lead Prosper leases isolate dates, enforce retry delays and retain verified totals on failure", async () => {
  const { claimProsper, finishProsper } =
    await import("../convex/integrationSync");
  const { call, database } = await import("./convexTestDb");
  const old = process.env.CONVEX_SERVICE_TOKEN;
  const serviceToken = "temporary-test-only";
  process.env.CONVEX_SERVICE_TOKEN = serviceToken;
  try {
    const ctx = database({});
    const lease = { serviceToken, through: cutoff, leaseId: "first" };
    const other = { ...lease, through: periodStart, leaseId: "second" };
    await assert.rejects(
      call(claimProsper, ctx, { ...lease, serviceToken: "invalid" }),
      /Unauthorized/,
    );
    assert.deepEqual(await call(claimProsper, ctx, lease), { acquired: true });
    assert.deepEqual(await call(claimProsper, ctx, other), { busy: true });
    const totals = JSON.stringify(readProsper(campaigns(), cutoff));
    await call(finishProsper, ctx, { ...lease, totals, retryAt: 0 });
    assert.deepEqual(await call(claimProsper, ctx, lease), { cached: totals });
    assert.deepEqual(await call(claimProsper, ctx, other), { busy: true });
    const job = ctx.tables.integrationSyncJobs[0];
    job.nextAllowedAt = 0;
    assert.deepEqual(await call(claimProsper, ctx, other), { acquired: true });
    await assert.rejects(
      call(finishProsper, ctx, { ...lease, totals, retryAt: 0 }),
      /expired/,
    );
    const retryAt = Date.now() + 120000;
    await call(finishProsper, ctx, { ...other, retryAt });
    assert.equal(job.nextAllowedAt, retryAt);
    assert.deepEqual(await call(claimProsper, ctx, lease), { cached: totals });
    assert.doesNotMatch(
      JSON.stringify(job),
      /temporary-test-only|DO NOT RETURN/,
    );
  } finally {
    if (old === undefined) delete process.env.CONVEX_SERVICE_TOKEN;
    else process.env.CONVEX_SERVICE_TOKEN = old;
  }
});

test("QMP preview isolates configuration, service and earnings errors without exposing raw values", () => {
  for (const text of ["Missing private-key", "QuinStreet QMP authorization failed private-key", "unexpected private-key"]) {
    assert.ok(!quinPreviewMessage(new Error(text)).includes("private-key"));
  }
  const mismatch = "HCP · leads and clicks do not match total revenue.";
  assert.equal(quinPreviewMessage(new Error(mismatch)), mismatch);
  assert.match(quinPreviewMessage(new Error("QuinStreet QMP report timed out")), /download/);
});
