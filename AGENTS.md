# Project Instructions

ALWAYS WORK ON `main` ONLY UNLESS THE USER EXPLICITLY REQUESTS ANOTHER BRANCH. DO NOT CREATE OR SWITCH TO ANOTHER BRANCH WITHOUT THAT EXPLICIT REQUEST.

DO NOT CREATE BACKWARDS COMPATIBILITY OR FALLBACK.

This dashboard is live. Preserve existing financial data and verify migrations before switching deployments.

## External API data and rate limits

Default to saving reusable API data in Convex and serving the dashboard from saved data. Do not call upstream reporting APIs on every page load or ordinary refresh.

- Set an explicit freshness policy: reuse historical data, refresh recent or mutable periods at bounded intervals, and account for late corrections. Prefer incremental synchronization or webhooks over repeated full-history pulls.
- Deduplicate records and concurrent requests, honor provider rate limits, and use bounded retries. Refresh controls must respect these limits and reuse valid saved data.
- Validate response completeness and financial totals before replacing saved data. Failed or partial pulls must preserve existing data and must not appear as zero spend or revenue. Track source timestamps and coverage and expose meaningful pending, stale, or failed states.
- State the storage scope honestly. Saving a report/filter combination is not the same as importing a complete dataset. Provide a deliberate reconciliation path for historical corrections when needed.
- Keep API keys server-side, preserve access controls, and respect provider retention restrictions. Truly live, transient, or non-retainable data can use direct requests or short-lived caching when required; do not apply this principle blindly to authentication or write operations.

## Production deployment

- The live site `finance.thatcanadian.dev` MUST use the Convex production deployment `famous-oyster-878` (`https://famous-oyster-878.convex.cloud`).
- `fabulous-elephant-597` is a development deployment. Never point the live Cloudflare Worker at it or use `convex dev` as a production release step.
- Pushing to `main` triggers GitHub Actions. After all checks pass, the production job runs `npm run deploy`, which explicitly selects production, verifies the production bank ledger, and deploys Cloudflare. Follow the run for the pushed commit through deployment and verify the live site. Do not start a duplicate local deployment. Use `npm run verify:production` to check production separately.
- `.env.local` is for local development. Its deployment URL or service token must never choose the release destination or the database verified during a release.
- Before any future database cutover, back up both environments including file storage, stop source writes for the final snapshot, preserve document/file IDs, compare the restored data, and verify the live Worker binding. Do not replace production data with development data during routine releases.

Treat vertical and horizontal interface space as valuable. Do not add persistent explanatory or helper copy when the interface is understandable without it. Put nonessential explanations in an accessible `i` information control with a tooltip or popover, while keeping essential labels, values, validation, errors, and actionable state visible.

For dashboard and website headers, put the title, count, filters, page actions, and bulk actions on one row whenever they fit. Use at most two rows as the available width narrows. Let search fields flex and group related controls before adding a row. On small screens, use accessible compact actions or an overflow menu to preserve readable labels and usable targets. Verify the layout at desktop and phone widths, including with items selected.

Always use the dashboard’s shared calendar button and popup for date selection. Use `CalendarDatePicker` for a single date and `CalendarPeriodPicker` or its existing wrapper for a date range. Both live in `src/components/ui/calendar-period-picker.tsx`. Reuse them in filters, forms, and dialogs on desktop and mobile. Replace native date inputs when touching a date control. Verify the full date label fits and the shared calendar opens, selects, applies, and cancels.

Whenever you create or modify a data-bearing table or columnar data list, make each meaningful data column sortable in both ascending and descending order. Use the shared accessible sort-header control, keep the active column and direction visibly indicated, and preserve sort state in the URL. New data columns must ship with their sort behavior; action-only columns are exempt.

When finishing any repo task with file changes, always verify the change, commit the code, push the branch, deploy Convex, and deploy Cloudflare before reporting completion. If a commit, push, or deploy cannot be completed, report the blocker clearly.

When multiple chats are working in this repository, they may coordinate so one
chat owns a combined release for changes produced by several chats. Coordination
does not waive or weaken the deployment requirement:

- A handoff or coordination message is not completion.
- There must always be one explicitly identified active release owner. If no
  other chat has explicitly accepted ownership, the current chat owns the
  release.
- The release owner must include every completed coordinated change, verify the
  combined result, commit it on `main`, push `main`, deploy Convex, and deploy
  Cloudflare.
- A contributing chat must not report its feature as complete while its changes
  are only local, uncommitted, unpushed, or undeployed. It must remain pending
  until the release owner confirms that the feature's commit is on
  `origin/main` and both deployments succeeded.
- If the release owner becomes blocked or stops, another active chat must
  explicitly take ownership and finish the release. Never silently leave
  completed feature changes local or undeployed.
