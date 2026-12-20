import { Triggers } from "convex-helpers/server/triggers";
import { customCtx, customMutation } from "convex-helpers/server/customFunctions";
import { mutation as raw, internalMutation as rawInternal } from "./_generated/server";
import type { DataModel } from "./_generated/dataModel";
import { adapters, project, type Source } from "./actionSources";
import { syncMonthly } from "./monthlyActions";
import { inform, link } from "./notificationStore";
import { monthLabel } from "../shared/ownerReview";

const triggers = new Triggers<DataModel>();
for (const table of Object.keys(adapters) as Source[]) {
  triggers.register(table, (ctx, change) => project(ctx, table, change.id, change.newDoc));
}
triggers.register("managementReportImports", async (ctx, { newDoc }) => {
  if (newDoc?.status === "complete") await syncMonthly(ctx);
});
triggers.register("partnerBalanceSnapshots", async ctx => syncMonthly(ctx));
triggers.register("ownerReviews", async (ctx, { oldDoc, newDoc: r }) => {
  // Publishing writes a new revision and its invitations in the same transaction.
  if (!r?.current || (!r.mail.length && !r.signOffSource)) return;
  await syncMonthly(ctx);
  for (const decision of r.decisions) {
    if (oldDoc?.decisions.some(d => d.owner === decision.owner) || decision.state !== "approved") continue;
    await inform(ctx, "decision:" + r._id, { key: decision.owner, audience: "finance",
      title: "Owner approval", status: "Approved", description: decision.owner + " approved the financial report.",
      period: monthLabel(r.period), submittedAt: decision.at, submittedBy: decision.owner, department: "Finance",
      href: link("management", { managementPeriod: r.period, financeReview: "open" }) });
  }
});

export const mutation = customMutation(raw, customCtx(triggers.wrapDB));
export const internalMutation = customMutation(rawInternal, customCtx(triggers.wrapDB));
