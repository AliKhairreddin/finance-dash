# QuinStreet QMP revenue

The dashboard pulls QuinStreet revenue from a saved QMP publisher report. The Auto/Home lead-delivery APIs are separate and are not used for revenue reporting.

## How reporting works

All QMP previews, draft checks, monthly refreshes and scheduled pulls use the same server-side Convex action. Production uses `famous-oyster-878` in Northern Virginia. Convex makes both the OAuth client-credentials exchange and report download. The dashboard user needs no VPN or QMP login. [Convex publishes shared outbound IP ranges by region](https://docs.convex.dev/production/networking) for providers that require an allowlist.

The Worker passes the credentials over HTTPS only for the authenticated action. It sends no browser headers. The action accepts only the QMP reporting endpoint and refuses redirects. Keep the API base URL setting blank. Local development requires the configured Convex deployment, its service token, and the local QMP secrets below.

Convex reuses validated totals for five minutes across enabled rules with the same QMP report, period and columns. Auto and Home share a download and keep distinct totals. Up to eight sets of totals and fetch times per client are retained under opaque keys in `integrationSyncJobs`. The next successful download removes expired sets. Raw reports, token responses and API credentials are never written there. Manual previews create no revenue runs or invoices in storage. Pull again after five minutes to check for corrections. The separate saved monthly snapshots keep their existing schedule and reconciliation control.

Each client has one download in progress at a time. A failure preserves previous totals, reports the failed step, and pauses new downloads for at least a minute or longer when QMP sends Retry-After. For a live check, a server operator can POST to `/api/internal/quinstreet/check` with the production service bearer token. This checks enabled rules for the last completed week under the same limits and returns only coverage and fetch timestamps. A 403 from QMP indicates denied access. Confirm the cause with the provider before assuming a country restriction.

## Required QMP setup

Create one saved QMP performance report for the lines of business. The report must:

- be available through **Download via API** in QMP;
- use **Date-Daily** so arbitrary requested date ranges stay exact;
- include the **Category** attribute;
- include **Total Net Earnings($)** (`total_earn`), Clicks (`clicks`), Gross Leads (`grs_leads`), Payable Leads (`payable_leads`), Click Net Earnings (`click_earn`), and Lead Net Earnings (`lead_earn`);
- return fewer than 15,000 rows for each requested period.

The production report is named **Finance Dash - Auto + Home Revenue**. Its report key is stored only as a Worker secret. The dashboard applies an exact category filter per revenue rule, so Auto and Home do not overlap.

## Local secrets

Add the following to `.env.local` without committing the file:

```dotenv
QUINSTREET_QMP_CLIENT_ID=
QUINSTREET_QMP_CLIENT_SECRET=
QUINSTREET_QMP_REPORT_KEY=
```

The QMP UI calls the first two values **API Key** and **Password**. They are used as HTTP Basic credentials to obtain an OAuth client-credentials token.

## Production secrets

Save the same values as encrypted Cloudflare Worker secrets:

```sh
npx wrangler secret put QUINSTREET_QMP_CLIENT_ID
npx wrangler secret put QUINSTREET_QMP_CLIENT_SECRET
npx wrangler secret put QUINSTREET_QMP_REPORT_KEY
```

Do not add credential values to `wrangler.jsonc` or any tracked source file.

## Dashboard rules

In **Settings → Companies**, open the QuinStreet client and add two revenue rules:

1. **QuinStreet Auto** using source **QuinStreet QMP**, category column `category`, and category value `Auto Insurance`.
2. **QuinStreet Home** using source **QuinStreet QMP**, category column `category`, and category value `Home Insurance`.

For both rules, use:

- the exact publisher name shown in QMP;
- `QUINSTREET_QMP_CLIENT_ID` for the client-ID environment name;
- `QUINSTREET_QMP_CLIENT_SECRET` for the client-secret environment name;
- `QUINSTREET_QMP_REPORT_KEY` for the saved-report environment name;
- `total_earn` for the revenue column;
- a blank API-base-URL environment name to use `https://reporting.qmp.ai`.

The Revenue page can then pull either rule for a selected period. A successful QuinStreet row shows clicks, gross and payable leads, average net earnings per click and payable lead, and separate Lead revenue and Click revenue dollar totals alongside Total revenue. The revenue totals use the report's net earnings columns directly. Both revenue columns support ascending and descending sorting, with the selection saved in the URL. Rates divide aggregate earnings by aggregate units; daily rounded rates are never averaged. Zero-unit rates appear as unavailable. Drafting and sending an invoice remain separate actions.

A locally created QuinStreet client can be used for pull-only reporting with automatic drafting disabled. Import the customer from Merit before enabling automatic drafts or sending an invoice.
