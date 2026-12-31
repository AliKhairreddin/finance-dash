import { defaultPolicy } from "../shared/collections";
import { receiptInput } from "../shared/meritReceipts";
import {
  financeOperatorCanAccess,
  mediaSpendReviewerCanAccess,
} from "../shared/dashboardAccess";
import {localQuin,pullProsper,ReportFailure} from "../server/projectReports";
import {readLeadPierUsers} from "../server/leadPierUsers";
import { LocalPublisherChecks } from "./local-publisher-checks";
// Isolated sample ledger. Only explicit review servers can contact their reporting APIs.
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api as functions } from "../convex/_generated/api";
import { fundingClose } from "../shared/fundingClose";
import {
  applyPaymentState,
  invoiceOutstanding,
  openInvoiceReceivables,
} from "../shared/income";
import { lockLedger } from "../shared/weeklyReview";
import { summarizeMediaSpend } from "../shared/mediaSpend";
import express from "express";
import { createBankAnalyticsAccumulator } from "../shared/analytics";
import { PDFDocument } from "pdf-lib";
import { getSnapshot } from "../server/store";
import {
  keyOf,
  coreProjects,
  sharesFor,
  validateEntry,
  beirutDay,
  monday,
  advance,
} from "../shared/financeClose";
import { calculateMetrics } from "../server/calculations";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildManagementReport } from "../shared/managementReport";
import { syntheticManagementReportSheets } from "../shared/testFixtures/managementReport";
const fixture = [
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
    splits: coreProjects.map((project) => ({
      project,
      shares: sharesFor(project, "2024-01-31", []),
    })),
  },
  {
    kind: "opening",
    balances: [20000, 35000, 15000, 18500],
    date: "2024-12-31",
    note: "",
  },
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
const app = express(),
  port = Number(process.env.FINANCE_REVIEW_PORT || 4173);
const today = beirutDay(),
  m = monday(today),
  start = advance(m, -7),
  last = advance(m, -1);
function mondayCapture(day) {
  const hour = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Beirut", hour:"2-digit",hourCycle:"h23"});
  const stamp = new Date(day+"T07:00:00Z");
  return new Date(stamp.getTime()+(7-Number(hour.format(stamp)))*3600000).toISOString();
}
const now = new Date().toISOString();
const projectAccess = process.argv.includes("--project-reports");
const allowReports = process.argv.includes("--publisher-checks");
const reportFetch = globalThis.fetch.bind(globalThis);
const publisherChecks = new LocalPublisherChecks(async (input, init) => {
  if (!allowReports || !(input instanceof URL) || init?.redirect !== "error")
    throw Error("Read-only partner reports are disabled");
  const target = input.origin + input.pathname;
  if (
    (target === "https://api.clickcrm.com/affiliates/v1/byday" &&
      !init.method) ||
    (target === "https://api.eflow.team/v1/affiliates/reporting/entity" &&
      init.method === "POST")
  )
    return reportFetch(input, init);
  throw Error("Unsupported report");
});
globalThis.fetch = async () => {
  throw new Error("Remote services disabled in review mode");
};
const d = getSnapshot();
d.accounts = [
  {
    source: "revolut",
    name: "Revolut · DN",
    id: "example1",
    balance: 83500,
    currency: "USD",
    status: "seeded",
    updatedAt: now,
    revolutEntity: "dn",
  },
  {
    source: "mercury",
    name: "Mercury · Mojo Labs",
    id: "example2",
    balance: 41500,
    currency: "USD",
    status: "seeded",
    updatedAt: now,
  },
];
d.payables = [
  {
    id: "b1",
    supplier: "Example Studio",
    balance: 1250,
    currency: "USD",
    category: "Software",
    aliases: [],
    monthBuckets: {},
  },
  {
    id: "b2",
    supplier: "Example Media",
    balance: 3200,
    currency: "USD",
    category: "Media buying",
    aliases: [],
    monthBuckets: {},
  },
];
d.receivables = [
  {
    id: "r1",
    name: "Example Client",
    currency: "USD",
    balance: 23500,
    source: "manual",
    dueDate: advance(m, 4),
  },
];
d.openBalances = [
  {
    id: "q1",
    name: "Cognitive",
    currency: "USD",
    balance: 9400,
    source: "manual",
  },
  {
    id: "q2",
    name: "Wagner",
    currency: "USD",
    balance: 7000,
    source: "manual",
  },
];
d.providers = [
  "Kissterra",
  "LeadPier",
  "Madrivo",
  "Example Media",
  "Example Studio",
].map((name, i) => ({
  name,
  id: "p" + i,
  type: i < 3 ? "client" : "supplier",
  tags: [],
  aliases: [name + " LLC", name + " Group", name + " Billing"],
  source: "manual",
  createdAt: now,
}));
d.invoices = ["open", "draft"].map((status, i) => ({
  id: "inv" + i,
  providerId: "p" + i,
  documentType: "sales_invoice",
  origin: "manual",
  customerName: d.providers[i].name,
  amount: i ? 5100 : 6700,
  currency: "USD",
  status,
  meritDeliveryStatus: i ? "not-sent" : "saved",
  invoiceNumber: i ? "DRAFT-02" : "INV-001",
  issueDate: start,
  dueDate: advance(m, 2),
  source: "manual",
  description: "Sample • weekly earnings",
  createdAt: now,
  updatedAt: now,
  revenueRunIds: [],
  ...(!i ? { meritStatus: "open", externalId: "sample" } : {}),
}));
d.receivables = [
  { ...d.receivables[0], name: "Madrivo Makar", notes: "Monthly · no invoice" },
  {
    id: "r2",
    name: "ACP · Auto",
    balance: 2800,
    currency: "USD",
    source: "manual",
    dueDate: last,
    notes: "ACP / sample buyer",
  },
  {
    id: "tracker:review-olm",
    name: "LeadPier OLM",
    balance: 7200,
    currency: "USD",
    source: "manual",
    dueDate: advance(m, 1),
    notes: "Follow up · Tariq",
  },
];
d.expenses = [
  {
    id: "b1",
    recordNumber: "B-001",
    recordType: "supplier_bill",
    paymentStatus: "unpaid",
    transactionId: "txn1",
    supplierName: "Example Studio",
    issueDate: start,
    dueDate: m,
    businessPurpose: "Platform",
    category: "Software",
    description: "Quarterly license",
    grossAmount: 1250,
    vatAmount: 0,
    netAmount: 1250,
    vatTreatment: "zero",
    currency: "USD",
    documents: [],
    createdAt: now,
    updatedAt: now,
  },
];
d.payables = d.payables.slice(0, 1);
const txs = [
  "Example Media",
  "Example Studio",
  "Sample Client",
  "We Buy Media",
].map((name, i) => ({
  id: "txn" + i,
  source: "revolut",
  accountId: "example1",
  accountName: "Revolut · DN",
  revolutEntity: "dn",
  date: advance(start, i),
  description: name,
  rawName: name,
  counterparty: name,
  amount: [500, 1250, 6200, 2400][i],
  currency: "USD",
  direction: i === 2 ? "in" : "out",
  status: "posted",
  category: ["Advertising", "Software", "Revenue", "Uncategorized"][i],
  ...(i === 1 ? { cardId: "demo", cardLastFour: "2300" } : {}),
}));
const previewPdf = async (lines) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([580, 640]);
  lines.forEach((text, i) =>
    page.drawText(text, { x: 46, y: 564 - i * 55, size: i === 0 ? 22 : 14 }),
  );
  return Buffer.from(await doc.save());
};
const contractFile = await previewPdf([
  "Services agreement - LOCAL SAMPLE",
  "Digital Nudge and Example Media",
  "Illustrative terms only. No obligations.",
  "Review date " + advance(today, 21),
]);
const expenseFile = await previewPdf([
  "Software - LOCAL SAMPLE",
  "Example Studio / Digital Nudge",
  "Example bill B-001",
  "USD 1,250.00",
]);
const contract = {
  _id: "contract-local",
  fileName: "Services - Example Media.pdf",
  source: "upload",
  size: contractFile.length,
  contentType: "application/pdf",
  providerId: "p3",
  sourceContext: "Local review",
  status: "assigned",
  suggestedEntity: "Digital Nudge",
  createdAt: now,
  updatedAt: now,
};
const bill = {
  _id: "bill-local",
  fileName: "Example Studio B-001.pdf",
  source: "email",
  size: expenseFile.length,
  contentType: "application/pdf",
  month: start.slice(0, 7),
  status: "needs_review",
  kind: "expense",
  createdAt: now,
  updatedAt: now,
  extraction: {
    kind: "expense",
    entity: null,
    counterparty: "Example Studio",
    documentNumber: "B-001",
    amount: 1250,
    currency: "USD",
    issueDate: start,
    dueDate: m,
    description: "Platform",
    confidence: 0.93,
    reviewReasons: ["Confirm legal entity"],
  },
};
const serviceToken = "local-synthetic-only";
process.env.CONVEX_SERVICE_TOKEN = serviceToken;
const mem = convexTest(schema, {
  "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
  "../convex/receivables.ts": () => import("../convex/receivables"),
  "../convex/financeBook.ts": () => import("../convex/financeBook"),
});
const stateId = await mem.run((ctx) =>
  ctx.db.insert("dashboardState", {
    key: "default",
    providers: d.providers,
    invoices: [],
    expenses: [],
    manualReceivables: d.receivables,
    teams: [],
    transactionCategoryRules: [],
    revenueRuns: [],
    revenuePartners: [],
    revenueAccruals: [],
    paymentAllocations: [],
    holdings: [],
    fxRates: [],
    automationRuns: [],
    profitDistributionAdjustments: [],
    wiseCardHolderTeamAssignments: [],
    wiseStatementImports: [],
    updatedAt: now,
  }),
);
await mem.run(async (ctx)=>{await ctx.db.insert("receivableItems",{
 key:"review-olm",kind:"tariq",payer:"LeadPier OLM",stream:"LeadPier OLM",category:"Monthly",week:m,amount:7200,currency:"USD",entity:"dn",period:start+" – "+last,expectedDate:advance(m,1),dateOverride:true,
 payerSent:false,sent:false,archived:false,createdAt:now,updatedAt:now,revision:1
})});
d.investments = [
  {
    id: "sample-btc",
    name: "Revolut Crypto",
    balance: 19600,
    currency: "USD",
    source: "manual",
  },
];
function currentDashboard() {
  const receivables = [
    ...d.receivables,
    ...openInvoiceReceivables(d.invoices, d.paymentAllocations),
  ];
  const pendingFunding = [];
  const openBalances = d.openBalances.map((line) => {
    const closing = fundingClose(rows, requests, line.name, today).total;
    if (closing === null) {
      pendingFunding.push(line.name);
      return {
        ...line,
        notes: "Pending opening or spend · last weekly balance",
      };
    }
    return { ...line, balance: closing };
  });
  return {
    ...d,
    receivables,
    openBalances,
    pendingFunding,
    metrics: calculateMetrics(
      d.accounts,
      receivables,
      openBalances,
      d.payables,
      d.investments,
    ),
  };
}
Object.assign(d.approximateUsdTotals, {
  accountsUsd: 125000,
  totalUsd: 125000,
});
d.integrationStatus = d.integrationStatus.filter((x) => x.mode !== "partial");
const prev = advance(today.slice(0, 7) + "-01", -1);
const report = buildManagementReport(syntheticManagementReportSheets(), {
  asOf: "2026-05-31",
  importedAt: "2026-06-01",
}).dashboard;
const f = fixture.filter(
  (x) => x.kind !== "agency" && x.kind !== "month" && x.kind !== "crypto",
);
const sampleMonth = fixture.find((x) => x.kind === "month");
for (let back = 1; back <= Number(prev.slice(5, 7)); back++) {
  const date = new Date(
    Date.UTC(+prev.slice(0, 4), +prev.slice(5, 7) - back + 1, 0),
  )
    .toISOString()
    .slice(0, 10);
  f.push({
    ...sampleMonth,
    date,
    projects: sampleMonth.projects.map((x, i) => ({
      ...x,
      revenue: 9000 + 850 * back + 200 * i,
    })),
    splits: coreProjects.map((project) => ({
      project,
      shares: sharesFor(project, date, []),
    })),
  });
}
for (const [team, agency, usd, spend] of [
  ["Cognitive", "Example Media", 12400, 3000],
  ["Wagner", "Example Agency", 8500, 2000],
]) {
  f.push(
    {
      kind: "agency",
      agency,
      team,
      date: advance(start, -1),
      usd,
      commission: 0,
      action: "Opening",
      note: "",
    },
    {
      kind: "week",
      date: start,
      team,
      lines: [{ agency, spend, commission: 0 }],
      note: "Demo",
    },
  );
}
f.push(
  {
    kind: "treasury",
    date: start,
    at: mondayCapture(start),
    accounts: [{ name: "Example bank accounts", usd: 119000 }],
    crypto: 20100,
    quotes: [],
    note: "Previous Monday · demo",
  },
  {
    kind: "treasury",
    date: m,
    ledger: lockLedger({ ...d, manualReceivables: d.receivables }),
    at: mondayCapture(m),
    accounts: d.accounts.map((a) => ({ name: a.name, usd: a.balance })),
    crypto: 19600,
    quotes: [],
    note: "Demo",
  },
  {
    kind: "earning",
    partner: "Kissterra",
    payer: "Kissterra",
    team: "Cognitive",
    account: "Example account",
    cycle: "weekly",
    leads: 5200,
    clicks: 800,
    fee: 0,
    due: advance(m, 3),
    date: start,
    source: "Partner report",
    note: "",
  },
);
f.push(
  {
    ...fixture[0],
    date: start,
    account: "Demo",
    payer: "LeadPier",
    cycle: "weekly",
    fee: 0,
    note: "",
    due: advance(m, 5),
  },
  {
    ...fixture[0],
    date: start,
    partner: "Madrivo",
    payer: "Madrivo",
    account: "Makar",
    clicks: 0,
    leads: 1900,
    fee: 0,
    note: "",
    due: advance(m, 2),
  },
);
f.forEach(validateEntry);
const rows = f.map((item, i) => ({
  item,
  key: keyOf(item, "item" + i),
  version: 1,
  by: "Example",
  at: now,
}));
for (const r of rows)
  await mem.run((ctx) => ctx.db.insert("financeEntries", r));
const requests = [
  { ...topUp, createdAt: now, providerId: "example" },
  {
    ...topUp,
    createdAt: now,
    companyName: "Example Agency",
    team: "Wagner",
    status: "pending",
    amount: 3500,
    number: 2,
    _id: "pending",
  },
];
requests.push({
  ...topUp,
  _id: "paid",
  createdAt: now,
  companyName: "Example Agency",
  team: "Wagner",
  number: 3,
  status: "paid",
  paymentMethod: "Trust",
  events: [
    { at: last + "T09:00:00Z", actor: "Review", amount: 500, action: "paid" },
  ],
});
for (const r of requests)
  Object.assign(r, { updatedAt: now, originalAmount: r.amount, wiseLink: "" });
const paymentsRecorded = new Set();
const notices = [
  "Review monthly close",
  "Check agency balance",
  "Top-up request #2",
].map((title, i) => ({
  id: "n" + i,
  title,
  department: ["Finance", "Finance", "Top-ups"][i],
  company: ["Digital Nudge", "Example Media", "Example Agency"][i],
  period: i === 0 ? prev.slice(0, 7) : start + " – " + last,
  description: [
    "Review project results before approval.",
    "Verify the opening balance and weekly spend.",
    "Wagner · USD 3,500.00",
  ][i],
  status: ["Waiting Finance Review", "Needs review", "Pending"][i],
  kind: "action",
  read: false,
  startedAt: Date.now() - 3600000,
  submittedAt: Date.now() - 3600000,
  submittedBy: "Local demo",
  dueAt: Date.now() + 3600000,
  href: "/?page=" + ["management", "media-funding", "top-ups"][i],
}));
app.use((req, res, next) => {
  if (
    req.headers.host !== "127.0.0.1:" + port &&
    req.headers.host !== "localhost:" + port
  )
    return res.sendStatus(403);
  res.set("Cache-Control", "no-store");
  res.set(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data:; worker-src 'self' blob:; frame-src 'self' blob:; form-action 'self'; base-uri 'none'",
  );
  next();
});

// Explicit, loopback-only preview. Do not retain user credentials in this server.
const projectWait=new Map(), projectBusy=new Set();
app.post(["/api/project-reports","/api/project-reports/leadpier"], (req,res,next)=>{
  res.set("Cache-Control", "private, no-store");
  if (!projectAccess || req.get("sec-fetch-site")!=="same-origin" ||
    req.get("host")!=="127.0.0.1:"+port || req.get("origin")!=="http://127.0.0.1:"+port ||
    req.get("x-finance-review")!=="local" || !req.is("application/json")) {
    return res.status(403).json({message:"Use the local project review server for API checks."});
  }
  next();
});
app.post("/api/project-reports/leadpier", express.json({limit:"128kb"}),(req,res)=>{
  try {return res.json(readLeadPierUsers(req.body));}
  catch(e) {return res.status(400).json({message:e instanceof Error?e.message:"Invalid Users report."});}
},(_err,_req,res,_next)=>res.status(400).json({message:"Invalid Users report."}));
app.post("/api/project-reports",express.json({limit:"6kb"}),async(req,res)=>{
  const {source,through,token,clientId,clientSecret,reportKey}=req.body??{};
  if(!["Lead Prosper","QuinStreet"].includes(source)||typeof through!=="string")return res.sendStatus(400);
  if(projectBusy.has(source)||projectWait.get(source)>Date.now())
    return res.status(429).json({message:"Wait at least 30 seconds between requests."});
  projectBusy.add(source);projectWait.set(source,Date.now()+30000);
  try{
    const data=source==="Lead Prosper"
      ? await pullProsper(through,typeof token==="string"?token:"",reportFetch)
      : await localQuin(through,{clientId,clientSecret,reportKey},reportFetch);
    return res.json(data);
  }catch(e){
    if(Number.isFinite(e?.retryAt))projectWait.set(source,Math.max(projectWait.get(source),e.retryAt));
    return res.status(409).json({message:e instanceof ReportFailure?e.message:"Unable to verify the report. Check QMP access and daily totals."});
  }finally{projectBusy.delete(source);}
},(_err,_req,res,_next)=>res.status(400).json({message:"Invalid input."}));

setInterval(() => publisherChecks.expire(), 60000).unref();
app.use(
  "/api/publisher-checks",
  (req, res, next) => {
    if (
      !allowReports ||
      req.get("sec-fetch-site") !== "same-origin" ||
      req.get("x-finance-review") !== "local" ||
      req.get("host") !== "127.0.0.1:" + port
    )
      return res.sendStatus(403);
    if (
      req.method === "POST" &&
      (req.get("origin") !== "http://127.0.0.1:" + port ||
        !req.is("application/json"))
    )
      return res.sendStatus(403);
    next();
  },
  express.json({ limit: "40kb" }),
  async (req, res) => {
    try {
      if (req.method === "GET")
        return res.json(publisherChecks.info(String(req.query.start)));
      if (req.method !== "POST") return res.sendStatus(405);
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
        return res.sendStatus(400);
      return res.json(await publisherChecks.handle(req.body));
    } catch (error) {
      return res.status(400).json({
        message:
          error instanceof Error && error.constructor === Error
            ? error.message
            : "Unable to check this report.",
      });
    }
  },
  (_error, _req, res, _next) =>
    res.status(400).json({ message: "Invalid report input." }),
);
app.use(express.json());
const simulatedReceipts = new Map();
const reportTime = Date.parse(mondayCapture(m));
const archive = {
  id: "sample-report-000001",
  reportDate: m,
  sentAt: new Date(reportTime).toISOString(),
};
app.use((req, res, next) => {
  const match = /^\/api\/preview\/([^/]+)(\/.*)$/.exec(req.url);
  if (!match) return next();
  const meet = match[1] === "meet";
  const request = new Request("http://127.0.0.1/api" + match[2]);
  if (
    req.method !== "GET" ||
    !(meet
      ? financeOperatorCanAccess(request)
      : match[1] === "hetarth" && mediaSpendReviewerCanAccess(request))
  )
    return res.sendStatus(403);
  if (request.url.endsWith("/api/session"))
    return res.json({
      username: meet ? "Meet" : "Hetarth",
      role: meet ? "finance-operator" : "media-spend-reviewer",
    });
  req.url = "/api" + match[2];
  next();
});

app.use("/api", async (req, res) => {
  const path = req.path.slice(1),
    q = req.query;
  if (req.method !== "GET" && req.get("origin") !== "http://" + req.get("host"))
    return res.sendStatus(403);
  try {
    if (req.method === "POST" && path === "merit/receipts") {
      const { action, allocationId, code, ids } = req.body;
      const inspect = (id) =>
        receiptInput(d.invoices, d.paymentAllocations, id);
      if (action === "status")
        return res.json(
          ids.map((id) => {
            const i = inspect(id);
            return {
              id,
              status: simulatedReceipts.has(id)
                ? "Verified"
                : i.preceding.every((p) => simulatedReceipts.has(p.id))
                  ? "Ready"
                  : "Review",
              code: i.code,
              bank: "DEMO",
            };
          }),
        );
      const i = inspect(allocationId);
      if (
        action !== "post" ||
        i.code !== code ||
        !i.preceding.every((p) => simulatedReceipts.has(p.id))
      )
        throw Error("Check receipt");
      simulatedReceipts.set(allocationId, code);
      if (
        i.expected + Math.round(i.payment.amount * 100) ===
        Math.round(i.invoice.amount * 100)
      )
        i.invoice.meritStatus = "paid";
      return res.json({ verified: true });
    }
    if (
      req.method === "GET" &&
      path === "monthly-review/cash-flow" &&
      q.id === archive.id
    )
      return res
        .type("image/svg+xml")
        .send(
          '<svg xmlns="http://www.w3.org/2000/svg" width="880" height="250" viewBox="0 0 880 250"><rect fill="#103c3a" width="880" height="250" rx="14"/><g fill="white" font-family="sans-serif"><text x="36" y="52" font-size="18">ARCHIVED SAMPLE · ' +
            m +
            ' · 07:00 BEIRUT</text><text x="36" y="122" font-size="36">Bank snapshot   $125,000.00</text><text x="36" y="188" font-size="22">Cognitive   $9,400.00      /      Wagner   $7,000.00</text></g></svg>',
        );
    if (req.method === "GET" && path === "partner-updates/" + archive.id)
      return res.json({
        ...archive,
        reportKind: "cash-flow",
        recipients: [
          { name: "Sample recipient", status: "sent", sentAt: archive.sentAt },
        ],
      });
    if (req.method === "POST" && /^transactions\/[^/]+\/category$/.test(path)) {
      const t = txs.find((x) => x.id === path.split("/")[1]);
      if (!t || !req.body.category || req.body.scope !== "transaction")
        throw Error("Select an individual transaction.");
      t.category = req.body.category;
      t.categorySource = "manual";
      return res.json(t);
    }
    if (req.method === "POST" && path === "cash-flow/snapshots") {
      const { section, ...data } = req.body;
      const prior = d.cashFlowSnapshots.find((s) => s.id === data.id);
      if (
        !data.asOfDate ||
        (section && !prior) ||
        d.cashFlowSnapshots.some(
          (s) => s.asOfDate === data.asOfDate && s.id !== data.id,
        )
      )
        throw Error("Check the snapshot date and selection.");
      const stamp = new Date().toISOString();
      const saved = {
        ...(section ? { ...prior, [section]: data[section] } : data),
        id: prior?.id ?? "preview-" + crypto.randomUUID(),
        createdAt: prior?.createdAt ?? stamp,
        updatedAt: stamp,
      };
      if (prior) Object.assign(prior, saved);
      else d.cashFlowSnapshots.unshift(saved);
      return res.json(saved);
    }
    const pay = path.match(/^invoices\/([^/]+)\/payments$/);
    if (req.method === "POST" && (pay || path === "invoices/payments/bulk")) {
      const {
        amount,
        transactionId,
        source,
        accountName,
        paidAt,
        reference,
        note,
        operationId,
      } = req.body;
      const targets = pay ? [decodeURIComponent(pay[1])] : req.body.invoiceIds;
      const token =
        operationId ??
        JSON.stringify([
          targets,
          amount,
          transactionId,
          source,
          accountName,
          paidAt,
          reference,
        ]);
      if (paymentsRecorded.has(token))
        return res.json(pay ? { ok: true } : currentDashboard());
      if (!targets?.length || new Set(targets).size !== targets.length)
        throw Error("Select distinct invoices.");
      const allocations = targets.map((invoiceId) => {
        const i = d.invoices.find((x) => x.id === invoiceId);
        if (!i || i.status !== "open")
          throw Error("Only issued open invoices can be collected.");
        const left = invoiceOutstanding(i, d.paymentAllocations),
          value = pay ? amount : left;
        if (
          !(value > 0 && value <= left) ||
          (transactionId &&
            d.paymentAllocations.some((a) => a.transactionId === transactionId))
        )
          throw Error("Review amount and transaction.");
        return {
          id: crypto.randomUUID(),
          invoiceId,
          transactionId,
          amount: value,
          currency: i.currency,
          source,
          accountName,
          reference,
          note,
          mode: "manual",
          paidAt,
          createdAt: new Date().toISOString(),
        };
      });
      d.paymentAllocations.push(...allocations);
      paymentsRecorded.add(token);
      d.invoices = applyPaymentState(d.invoices, d.paymentAllocations);
      return res.json(pay ? { ok: true } : currentDashboard());
    }
    if (req.method === "POST" && path === "finance-book") {
      const { item, id, version } = req.body;
      validateEntry(item);
      const key = keyOf(item, id),
        prior = rows.find((r) => r.key === key);
      if (
        version !== (prior?.version ?? 0) ||
        prior?.item?.status === "approved"
      )
        throw Error("Record changed or closed.");
      const row = {
        item,
        key,
        version: version + 1,
        by: "Local demo",
        at: new Date().toISOString(),
      };
      await mem.run(async (ctx) => {
        const old = await ctx.db
          .query("financeEntries")
          .withIndex("by_key", (q) => q.eq("key", key))
          .unique();
        if (old) await ctx.db.replace(old._id, row);
        else await ctx.db.insert("financeEntries", row);
      });
      if (prior) Object.assign(prior, row);
      else rows.push(row);
      return res.json(row);
    }
    if (req.method === "POST" && path === "receivables-tracker/item") {
      await mem.mutation(functions.receivables.saveItem, {
        item: req.body.item,
        serviceToken,
        actor: "demo",
      });
      d.receivables = (
        await mem.run((ctx) => ctx.db.get(stateId))
      ).manualReceivables;
      return res.json({ ok: true });
    }
    if (req.method === "POST" && path === "finance-book/draft") {
      const { providerId, lines } = req.body;
      const itemRows = lines.map((l) =>
        rows.find((r) => r.key === l.key && r.version === l.version),
      );
      if (
        !lines.length ||
        !itemRows.every(
          (r) =>
            r?.item?.kind === "earning" &&
            r.item.cycle === "weekly" &&
            !d.invoices.some((i) => i.weeklyKeys?.includes(r.key)),
        )
      )
        throw Error("Check weekly draft sources");
      const invoiceNumber = "LOCAL-" + (1 + d.invoices.length);
      d.invoices.push({
        ...d.invoices[1],
        id: invoiceNumber,
        invoiceNumber,
        providerId,
        customerName: d.providers.find((p) => p.id === providerId).name,
        weeklyKeys: lines.map((l) => l.key),
        amount: itemRows.reduce(
          (s, r) => s + r.item.leads + r.item.clicks - r.item.fee,
          0,
        ),
        manualLines: itemRows.map((r) => ({
          description: r.item.account,
          amount: r.item.leads + r.item.clicks - r.item.fee,
        })),
      });
      return res.json({ invoiceNumber });
    }
    if (req.method === "POST" && path === "receivables-tracker/collect") {
      await mem.mutation(functions.receivables.collectOpen, {
        ...req.body,
        serviceToken,
        actor: "demo",
      });
      d.receivables = (
        await mem.run((ctx) => ctx.db.get(stateId))
      ).manualReceivables;
      return res.json({ ok: true });
    }
    if (req.method === "POST" && /^top-ups\/[^/]+\/action$/.test(path)) {
      const r = requests.find((t) => t._id === path.split("/")[1]);
      if (
        !r ||
        r.version !== req.body.version ||
        !["approve", "paid", "reject"].includes(req.body.action)
      )
        throw Error("Check request status");
      r.status = { approve: "approved", paid: "paid", reject: "rejected" }[
        req.body.action
      ];
      if (r._id === "pending") notices[2].read = true;
      r.version++;
      r.events.push({
        action: req.body.action,
        actor: "Demo",
        at: new Date().toISOString(),
        amount: r.amount,
      });
      return res.json(r);
    }
  } catch (e) {
    return res.status(409).json({ message: e.message });
  }
  if (req.method === "POST" && path === "notifications") {
    for (const n of notices)
      if (
        (n.id === "n2" &&
          req.body?.requests &&
          req.body?.ids?.includes(requests[1]._id)) ||
        req.body?.ids?.includes(n.id) ||
        req.body?.id === n.id
      )
        n.read = true;
    return res.json({ ok: true });
  }
  if (path === "merit/sync" && req.method === "POST")
    return res
      .status(403)
      .json({ message: "Local review · Merit is disconnected" });
  if (req.method !== "GET")
    return res.status(403).json({
      message:
        "Local preview · external services and unsupported changes are disabled.",
    });
  const top = notices.filter(
    (x, i) => i === 2 && !x.read && requests[1].status === "pending",
  );
  const fromDate = q.fromDate || start,
    toDate = q.toDate || last;
  const shown = txs.filter(
    (r) =>
      r.date >= fromDate &&
      r.date <= toDate &&
      (!q.hideCards || !r.cardId) &&
      (q.match !== "needs-review" || r.category === "Uncategorized") &&
      (!q.category || q.category === r.category) &&
      (!q.direction || q.direction === r.direction) &&
      (!q.source ||
        q.source === "all" ||
        String(q.source).startsWith("revolut")) &&
      (!q.search || r.rawName.toLowerCase().includes(q.search.toLowerCase())),
  );
  const days = Array.from(
    {
      length: Math.min(
        92,
        Math.max(0, 1 + (Date.parse(toDate) - Date.parse(fromDate)) / 86400000),
      ),
    },
    (_, i) => advance(fromDate, i),
  );
  const media = days.map((date, i) => ({
    key: "day-" + i,
    source: "lemonmax",
    workspace: 1,
    date,
    platform: "facebook",
    businessManagerId: "1",
    businessManagerName: "Sample desk",
    agencyId: 1,
    agencyName: "Example Media",
    accountId: "1",
    accountName: "Auto US",
    spend: i === 6 ? 600 : 400,
    currency: "USD",
    syncedAt: now,
  }));
  const tracker =
    path === "receivables-tracker"
      ? await mem.query(functions.receivables.list, { serviceToken })
      : {};
  if (req.method === "GET" && path === "contracts/contract-local/file")
    return res.type("application/pdf").send(contractFile);
  if (req.method === "GET" && /^documents\/bill-(local|copy)\/file$/.test(path))
    return res.type("application/pdf").send(expenseFile);
  function analytics() {
    const a = createBankAnalyticsAccumulator({
      fromDate,
      toDate,
      providers: d.providers,
      teams: d.teams,
    });
    a.addPage(txs.filter((r) => r.date >= fromDate && r.date <= toDate));
    return {
      ...a.finish(),
      coverage: [{ source: "revolut", missingRanges: [] }],
    };
  }
  const api = {
    analytics: path === "analytics" ? analytics() : {},
    "ai/models": [],
    "merit/sync": { running: false, retryAt: 0 },
    "activity-log": {
      users: ["Review user"],
      usage: [
        { username: "Review user", minutes: 8, lastActiveAt: Date.now() },
      ],
      cursor: null,
      events: ["login", "view", "action"]
        .map((kind, i) => ({
          kind,
          id: String(i),
          username: "Review user",
          at: Date.now() - (3 - i) * 60000,
          detail: ["Signed in", "Overview", "Reviewed a sample receipt"][i],
          status: 200,
        }))
        .reverse(),
    },
    "monthly-review/cash-flow": { rows: [archive], next: null },
    "monthly-review/imported": { importId: "sample-review", periods: [] },
    "monthly-review/partner-balances": {
      failed: false,
      checkedAt: Date.now(),
      snapshot: {
        asOf: last,
        coverage: "Local sample",
        openingPeriod: start,
        total: null,
        partners: [
          {
            name: "Amin",
            opening: 10000,
            movement: 500,
            salaryRemaining: 500,
            distributionRemaining: 0,
            crypto: 4900,
            owed: 15400,
            paid: { Salary: 0, Expenses: 0, Distributions: 0 },
            payments: [],
            revision: 1,
            review: null,
          },
        ],
      },
    },
    "receivables-tracker/reports": [],
    collections: {
      mode: "review-only",
      cfg: { value: defaultPolicy, revision: 0 },
      clients: [],
      banks: [],
      rows: [],
    },
    "collections/closed": [],
    "collections/gmail/status":{configured:false,connected:false,reconnect:false},
    session: { username: "Ali M", role: "administrator" },
    dashboard: path === "dashboard" ? currentDashboard() : null,
    "finance-book": { rows, hour: 9, next: null },
    notifications: {
      items:
        q.view === "history"
          ? notices
          : q.section === "top-ups"
            ? top
            : notices.slice(0, 2),
      pending: 2,
      unread: notices.slice(0, 2).filter((x) => !x.read).length + top.length,
      topUps: top.length,
      indexing: false,
      next: null,
    },
    "top-ups/summary": {
      pending: requests.filter((t) => t.status === "pending").length,
      approved: requests.filter((t) => t.status === "approved").length,
    },
    "top-ups": {
      page: q.status ? requests.filter((r) => r.status === q.status) : requests,
      isDone: true,
      continueCursor: "",
    },
    "amex/statements/accounts": [],
    "monthly-review/list": { rows: [], next: null },
    "management-report": { dashboard: report },
    "media-funding": {
      providers: [],
      accounts: [],
      unassigned: [],
      transactions: [],
      assignments: [],
      snapshots: [],
    },
    "receivables-tracker": {
      ...tracker,
      canEdit: true,
      eligibleUsers: [],
      reports: [],
      deliveries: [],
      recommendations: [],
    },
    "documents/recheck": null,
    "media-spend": {
      fromDate,
      toDate,
      version: 1,
      configured: true,
      missingConfiguration: [],
      sync: {
        status: "healthy",
        coveredFrom: fromDate,
        coveredThrough: toDate,
        lastSuccessAt: now,
      },
      currency: "USD",
      missingDates: [],
      rows: media,
      summary: summarizeMediaSpend(media),
    },
    "media-spend/assignments": { assignments: [], providers: [] },
    "media-spend/wagner": {
      fromDate,
      toDate,
      groupBy: q.groupBy || "agency",
      generatedAt: now,
      savedAt: now,
      dataThrough: toDate,
      currency: "USD",
      totals: { spend: 2000, commission: 0, total: 2000 },
      rows:
        q.groupBy === "date"
          ? days.map((key, i) => {
              const spend =
                i === 0
                  ? 2000 - Math.floor(2000 / days.length) * (days.length - 1)
                  : Math.floor(2000 / days.length);
              return {
                key,
                label: key,
                spend,
                commission: 0,
                total: spend,
                accountId: null,
                campaignId: null,
              };
            })
          : [
              {
                key: "demo",
                label: "Example Agency",
                spend: 2000,
                commission: 0,
                total: 2000,
                accountId: null,
                campaignId: null,
              },
            ],
    },
    "media-spend/wagner/dimensions": Object.fromEntries(
      [
        "agency",
        "ad_account",
        "buyer",
        "team",
        "source",
        "vertical",
        "category",
        "rt_campaign",
      ].map((k) => [k, []]),
    ),
    redtrack: {
      fromDate: q.fromDate,
      toDate: q.toDate,
      currency: "USD",
      timezone: "UTC",
      savedAt: now,
      fetchedAt: now,
      rows: [],
      syncedDates: [],
      sources: [],
      links: [],
    },
    transactions: {
      fromDate,
      toDate,
      transactions: shown,
      totalCount: shown.length,
      isDone: true,
      continueCursor: null,
    },
    contracts: { page: [contract], isDone: true, continueCursor: "" },
    documents: {
      page: [
        bill,
        {
          ...bill,
          _id: "bill-copy",
          fileName: "B-001 copy.pdf",
          source: "upload",
        },
      ],
      isDone: true,
      continueCursor: "",
    },
  };
  if (path === "redtrack") {
    const r = api.redtrack;
    r.syncedDates = [];
    r.rows = (
      q.team === "Wagner"
        ? ["Madrivo", "LeadPier"]
        : ["Kissterra", "Kissterra", "SF Auto"]
    ).map((name, i) => ({
      key: "s" + i,
      date: fromDate,
      offerSourceId: String(i).padStart(24, "0"),
      offerSource: name,
      offerId: "o" + i,
      offer: name,
      trafficChannelId: "c",
      trafficChannel: "Meta",
      campaignId: "c" + i,
      campaign: "Demo",
      revenue: 100,
      conversions: 4,
      allRevenue: 100,
      allConversions: 4,
    }));
    r.sources = r.rows.map((t) => ({
      name: t.offerSource,
      id: t.offerSourceId,
    }));
    r.links = [];
  }
  if (Object.hasOwn(api, path)) return res.json(api[path]);
  console.log("Not in review data", path);
  return res
    .status(503)
    .json({ message: "Local preview · this source is offline." });
});
app.get(
  [
    "/",
    "/index.html",
    "/preview/meet",
    "/preview/hetarth",
    "/top-up",
    "/payments",
  ],
  (req, res) => {
    const file =
      req.path.startsWith("/preview/") ||
      req.path === "/" ||
      req.path === "/index.html"
        ? "index.html"
        : "top-up.html";
    res.type("html").send(
      readFileSync("dist/" + file, "utf8")
        .replace(
          "<title>",
          (projectAccess ? '<meta name="local-project-reports" content="enabled">' : "") + (allowReports
            ? '<meta name="local-partner-checks" content="enabled">'
            : "") + "<title>Local demo · ",
        )
        .replace(
          "<body>",
          '<body><style>.skip-navigation:not(:focus){transform:translateY(-240%)!important}@media(min-width:961px){.app-shell .dashboard-sidebar{height:calc(100dvh - 22px);max-height:calc(100dvh - 22px)}}</style><div style="font:600 11px/22px system-ui;text-align:center;background:#103c3a;color:#ecfffa;position:relative;z-index:5">LOCAL PREVIEW &nbsp; · &nbsp; SAMPLE DATA' +
            (projectAccess ? " EXCEPT PROJECT REPORTS" : allowReports ? " EXCEPT PARTNER CHECKS" : "") +
            " &nbsp; · &nbsp; NO LIVE CHANGES</div>",
        ),
    );
  },
);
app.use(express.static(resolve("dist")));
app.listen(port, "127.0.0.1", () =>
  console.log("Review ready http://127.0.0.1:" + port + "/?page=overview"),
);
