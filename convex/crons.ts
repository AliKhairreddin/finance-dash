import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("Refresh bank review actions", { seconds: 30 }, internal.queueActions.refreshBank, {});
crons.interval("Refresh receivables actions", { minutes: 1 }, internal.queueActions.refreshTracker, {});
crons.interval("Refresh media actions", { minutes: 1 }, internal.queueActions.refreshMedia, {});
crons.interval("Index pending Finance actions", { minutes: 1 }, internal.notifications.backfill, {});
crons.interval("Check Finance Gmail reply headers", { minutes: 5 }, internal.collectionMailbox.poll, {});
crons.interval("Prepare collection drafts for review", { minutes: 5 }, internal.collections.refresh, {});
// Recovers a dropped continuation; leases and freshness keep this from duplicating pulls.
crons.interval("Resume Exact synchronization", { minutes: 5 }, internal.exactSync.pump, {});
crons.interval("Resume mailbox receipt imports", { minutes: 5 }, internal.statementMailboxSync.pump, {});
crons.interval("Research queued statement merchants", { minutes: 1 }, internal.statementIntelligence.pump, {});
crons.interval("Process approved statement automation",{minutes:1},internal.statementAutomation.pump,{});
crons.interval("Import saved Revolut activity into Statements", {minutes:5}, internal.statementRevolut.pump, {});
crons.interval("Synchronize MZS Bouw accounting", {minutes:15}, internal.rompslompSync.pump, {});
crons.interval("Refresh Cognitive provider open balances", { minutes: 15 }, internal.cognitiveSync.sync, {});
crons.daily("Refresh Ali partner balances", { hourUTC: 7, minuteUTC: 15 }, internal.partnerBalanceSync.sync, {});
crons.daily("Expire dashboard activity", { hourUTC: 0, minuteUTC: 15 }, internal.dashboardActivity.prune, {});
export default crons;
