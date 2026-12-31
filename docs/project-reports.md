# Project revenue review

Management → Projects shares the monthly draft with Monthly close. Select the last fully reported day. A new Projects visit defaults to the Sunday before the current Beirut Monday. Each report replaces the applicable month-to-date fields, starting on the first day of the selected month. Check the remaining days of the previous month separately when a week crosses a month boundary.

## Local review

Build the app with `npm run build`, then start `npm run review:projects`. Open [Projects on loopback](http://127.0.0.1:4191/?page=management&closeView=Projects). The local ledger contains sample data and resets on restart. Only an explicit preview can contact the selected reporting API. Reports entered in the browser stay local. Avoid using a real account credential on another host. The regular offline preview has no project API access.

A calendar day can end in Beirut while the reporting day is still open in the US. An early report can be previewed only. Lead Prosper uses Eastern midnight and MediaAlpha uses Pacific midnight. For QMP and LeadPier we use Pacific midnight as a conservative cutoff pending confirmation of their report timezones. The check uses the original capture time, including cached results. Pull a new report after the cutoff. Confirm the last available Optics day on the original report.

Select Check API or Import report. Check the period, products, previous amounts and replacements. Confirm the import and apply to the draft. Use Edit figures for the manual spend, fees, returns, sharing adjustments and confirmed overlaps. Save draft after review. Check the individual source cutoffs before month end. Monthly close still requires a reviewed worksheet and a source note for approval. There is no scheduled fetch, automatic approval, invoice or payment action in Projects.

## Sources

- [Lead Prosper](https://api.leadprosper.io/public/docs/openapi-v2.json) uses the v2 aggregate statistics endpoint with daily grouping in America/New_York. The two campaign IDs are 29264 for Auto and 34982 for Home. Only buyer amounts, names, IDs and the campaign lead counts go to review. Unknown buyers require a selection. External buyers such as QuinStreet and MediaAlpha are excluded. Verify AWL returns with the final statement. Confirm both campaign counts against the Direct Post view on the same dates before applying. Counts stay distinct from buyer revenue.
- [QuinStreet](./quinstreet-revenue.md) uses the existing QMP rules for Auto Insurance and Home Insurance on the authenticated Worker. Check that the saved report includes one daily record per product and explicit lead, click and total earnings. The local server accepts separate QMP credentials for a single preview. It never copies production secrets.
- [MediaAlpha](https://insurance-exchange.mediaalpha.com/#analytics/pub-reports) accepts the product summary in Pacific time. Select Auto and Home for the exact month-to-date period. Include Product, Clk Rev, Lead Rev and Revenue. The combined total row is optional and must reconcile when supplied. No scheduled report or API access has been configured here.
- [Data Grande](https://ops.datagrande.io/optics/report/view) uses DIGITAL NUDGE's actual Revenue. Paste campaign IDs and revenue with headers Campaign and Revenue. Include paused campaigns with activity and verify against the total on the original report. Daily data may include a Date column in ISO format. The importer ignores Spend, Postback revenue and Profit. Missing days in daily files, review-pending rows and inconsistent totals block application. Check the dates and campaign scope directly for an undated summary. No Optics API access has been confirmed.

## LeadPier Users report

Open LeadPier in Projects to load the [Users report](https://dash.leadpier.com/organization-statistics/leads/users) with the selected dates. Verify Amin's signed-in account, full period and absence of other filters. Use the Copy button above the table. Paste into Import report and select Preview LeadPier. The clipboard omits the account and dates, so review them in the portal before confirming. The check matches both the public key and name with whitespace and capitalization normalized.

| P. Key | Exact user | Project | Channel |
| --- | --- | --- | --- |
| 23927 | Inch Dig LMR Email | ACP | Email |
| 23928 | Inch Dig LMR SMS | ACP | SMS |
| 26111 | Inch Dig Home Data Email | HCP | Email |
| 26110 | Inch Dig Home Data SMS | HCP | SMS |

Inch Dig LMR Home and unqualified Inch Dig Home Data are separate users. The full table is used only for validation. Visitor, lead and sold counts must match the footer exactly. The USD revenue sum may differ by one cent due to display rounding. No portion of that difference is allocated. An explicit zero can be imported. An absent row leaves its amount unchanged and the source marked partial. A missing previously imported channel blocks replacement until reviewed. For the overall weekly publisher comparison use [Partner checks](./publisher-checks.md) separately. Never add the organization total to these channels.

The Finance preview API accepts a same-origin administrator POST to `/api/project-reports/leadpier` using JSON fields `source` (LeadPier), `from` (first of the month), `through` (inclusive ISO day) and `usersTsv` (full clipboard table including header and footer). The isolated review server also requires `X-Finance-Review: local`. It returns only matched amounts and preview metadata. No provider call, credential, raw-table persistence or ledger write occurs. The preview is labeled Report. No direct reporting endpoint was verified in the [LeadPier v3 reference](https://dd.leadpier.com/). Obtain a documented read-only reporting endpoint, authentication requirements, timezone and missing-user convention before enabling direct retrieval.

## Server operation

The project preview route requires the administrator role and a same-origin request. Use a dedicated read-only Lead Prosper credential in the Worker secret LEAD_PROSPER_REPORT_TOKEN. The local one-request test form does not set that secret. QuinStreet reuses the existing Worker and Convex credential path. The browser never receives production tokens.

Convex retains up to eight successful Lead Prosper previews for the configured account, scoped by cutoff. Cached results are reusable for 15 minutes or for a day when the period is more than 35 days old. Entries older than a day are pruned on a later successful fetch. Failed requests respect cooldowns. Clear or rotate the cache scope before changing the Lead Prosper account. QuinStreet follows its existing five-minute reporting cache. Local previews have a 30-second per-source cooldown and no report cache.

When a worksheet is saved, the project retains the applied field amounts, cutoff, capture time and method. A later manual change is visible beside the original amount. New imports reset the worksheet review flag. A saved draft with mixed dates requires review before approval. Keep source-level spending and ad-platform assignments manual for these three projects.
