# Action Required and notification history

The Finance dashboard shows the first three pending actions on the signed-in user's home page. The count opens the full queue. The bell opens history, including completed actions and informational notices. Review Now marks the notification read and links to the existing workflow. Only a change in that workflow can complete an action. The inbox does not send email, Telegram messages, approvals or payments.

## Workflow inventory

| Source | Action or event | Who sees it |
| --- | --- | --- |
| Management Report | A publishable month in the current workbook lacks a publication for that import. Review and publish it for sign-off. | Administrators and finance operators |
| Monthly review | Missing invitations, failed or unconfirmed email, requested changes, or a changed distribution requiring a new publication | Administrators and finance operators |
| Owner dashboard | Review and approve or request changes on a current invitation, including the associated distribution where required | The invited owner, using the existing owner login mapping |
| Owner decision | An approval creates an informational notice. A change request returns to Finance. | Administrators and finance operators |
| Top-ups | Pending approval, approved requests awaiting payment or draft resolution, and failed notification delivery | Administrators. The top-up viewer has no approval rights. |
| Documents | Review extraction, retry failure, confirm purchase references or related files, or match a payment | Administrators and top-up reviewers. Finance operators can review, retry and match. |
| Contracts | Assign the legal company | Administrators |
| Banks | Categorize a transaction on a bound account | Administrators, finance operators and transaction reviewers |
| Amex | Review a staged statement or retry a failed import | Administrators and finance operators |
| Media spend and funding | Choose a payment method, resolve provider mismatch, or confirm billing type | Administrators and media reviewers |
| Revenue and invoices | Check a failed pull, prepare a closed period, review drafts, verify uncertain Merit creation, replacement or failed delivery | Administrators |
| Receivables | Flagged or undated items, items to invoice, overdue payments, uncertain or disabled deliveries | Administrators |
| Weekly reports | Unaccepted rows | The submitting administrator |
| Collections | Draft review, escalation, issues, dispute or reply hold | The existing Collections allowlist |
| Statements | Pending transaction review or completion, document review, import confirmation or failure, draft or failed invoice generation, merchant suggestions | Finance administrators with Statements membership, view and the relevant action permission, subject to company and financial account access |

Running jobs, scheduled reminders, valid grace periods, optional suggestions without an approval step and paid or cancelled records do not by themselves create actions. Existing source-specific delivery logs and read markers remain independent.

## Data and rollout

Convex adds four indexed tables. `financeNotifications` stores each action stage and its readers, destination, source and timestamps. `financeNotificationCounts` holds totals and pending counts by audience. `financeNotificationReads` holds per-user read totals. `financeNotificationBackfill` holds work cursors and media invalidation state. New optional fields are `managementReportImports.submittedBy` and `bankLedgerRevision.actionDates`. No financial values or existing decisions are migrated.

The first scheduled pass starts automatically within a minute. The backfill processes one bounded page at a time and resumes from committed cursors. It imports outstanding work, without reconstructing past read events or historical completions. New uploads record the authenticated submitter. Where older records do not identify a person, the UI shows the originating system or workflow.

For direct workflows, writes and notification updates commit together. The bank worker drains changed dates every 30 seconds. Funding changes invalidate a paginated media scan. Receivables and income refresh every minute. Collections uses its existing five-minute reconciliation plus updates on explicit actions and email replies. The dashboard refreshes every ten seconds while visible, on focus and on supported change events. Large initial queues take additional passes.

The display uses the existing overdue rule for receivables and scheduled time for Collections. The default overdue threshold is 72 hours, or 24 hours for urgent top-ups. These thresholds only affect the display. They never authorize, escalate or submit an item.

## Adding a source

1. Add a pure adapter in `convex/actionSources.ts` and register the table. Return one task per actionable stage and an empty array after resolution. Every module writing the table should use the mutation builders in `convex/workflowMutations.ts`. The registry also drives backfill.
2. For computed queues, reconcile a complete source scope with `reconcile` in `convex/notificationStore.ts`. Keep stage keys stable across retries. Use `inform` for a single non-actionable event.
3. Reuse the existing authorization rules for audiences and destinations. The Worker supplies the authenticated identity. Convex rechecks access for lists and reads. Keep the target resource's permissions and action validation in place.
4. Add tests for replay, read state, loss of access, deep links and completion. Run `npm run check`, `npm run verify:notifications`, `npm run verify:codegen` and `npm run test:notifications:e2e`. The browser test uses Playwright Chromium or the executable indicated by `CHROMIUM_PATH`.
