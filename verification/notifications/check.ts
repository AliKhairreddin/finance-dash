import assert from "node:assert/strict";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
import { api } from "../../convex/_generated/api";
import { buildManagementReport } from "../../shared/managementReport";
import { syntheticManagementReportSheets } from "../../shared/testFixtures/managementReport";

const url = process.env.TEST_CONVEX_URL!;
assert.equal(new URL(url).hostname, "127.0.0.1");
const client = new ConvexHttpClient(url);
const serviceToken = process.env.TEST_SERVICE_TOKEN!;
const period = "2026-05-31";
const { dashboard } = buildManagementReport(syntheticManagementReportSheets(), { asOf: period, importedAt: period });
await client.mutation(anyApi.verificationFixture.seed, { dashboard: JSON.parse(JSON.stringify(dashboard)) });
const finance = { serviceToken, username: "Ali M", role: "administrator" } as const;
const owner = { serviceToken, username: "Sani", role: "owner" } as const;
const list = (session: typeof finance | typeof owner, history = false) =>
  client.query(api.notifications.list, { ...session, history, cursor: "" });
const inbox = await list(finance);
assert.equal(inbox.pending, 1);
assert.equal(inbox.items[0].period, "May 2026");
assert.equal(inbox.items[0].status, "Waiting Finance Review");
await client.mutation(api.notifications.markRead, { ...finance, id: inbox.items[0].id });
assert.equal((await list(finance)).pending, 1);
assert.equal((await list(finance)).unread, 0);
await client.mutation(api.ownerReviews.saveContacts, { serviceToken, addresses: {
  Amin: "a@example.org", Sanjin: "s@example.org", Ben: "b@example.org" } });
const id = await client.mutation(api.ownerReviews.publish, { serviceToken, actor: finance.username, importId: "source",
  period, expectedRevision: 0, recipients: ["Sanjin", "Ben"] });
assert.equal((await list(owner)).pending, 1);
await client.mutation(api.ownerReviews.decide, { serviceToken, id, owner: "Sanjin", state: "approved", comment: "" });
assert.equal((await list(owner)).pending, 0);
assert.equal((await list(owner, true)).items[0].status, "Approved");
assert.ok((await list(finance, true)).items.some(item => item.kind === "info"));
console.log("Convex notification creation, deduplication, reads, publication, approval and history passed.");
