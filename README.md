# Finance Operations Dashboard

Finance Operations Dashboard is a full-stack cash-flow and reconciliation workspace for a media-buying business. It replaces a spreadsheet-driven process with durable transaction imports, counterparty/category learning, team-attributed revenue, invoice drafting and collection, profit distribution, holdings, and currency-aware operating views.

**Production:** [finance.thatcanadian.dev](https://finance.thatcanadian.dev)

> **Status:** Production deployment. The authenticated Cloudflare site uses Convex production `famous-oyster-878`. Local development uses a separate database.

## Problem and Approach

The original workflow required manually combining bank activity, partner revenue, providers, clients, categories, invoices, and partner distributions in a shared spreadsheet. The dashboard models those records directly and preserves the operator's decisions so recurring transactions become easier to reconcile over time.

The system follows three rules:

1. Never invent balances when an integration is unavailable.
2. Keep exact native-currency totals visible and label converted USD totals as approximate.
3. Keep external accounting state separate from local review decisions.

## Partner balances

Management Report → Ownership shows the four partners in the bordered Ali table. Existing partner logins receive their own statement, native-currency payment amounts and source notes. The server-side Convex setting `PARTNER_BALANCE_SPREADSHEET_ID` selects the workbook. Convex checks the three 2026 workbook tabs daily at 07:15 UTC and keeps a verified snapshot per reporting cutoff. The cutoff comes from the crypto valuation date and the coverage label identifies the profit and expense periods.

After a correction to the current source table, operators can run `npx convex run --prod partnerBalanceSync:sync '{}'`. The same 15-minute minimum interval, source rate limits and reconciliation checks apply. A failed refresh retains the previous statement.

## Core Workflows

- Import Wise statement CSVs and deduplicate overlapping uploads by transaction ID.
- Separate incoming and outgoing reconciliation queues.
- Suggest companies and categories from saved aliases, while requiring an explicit review before learning a new mapping.
- Assign transactions and cardholders to teams for filtered operating views.
- Pull recurring client revenue through configured APIs, keep invoice preparation on the Revenue page, and reserve transaction-row invoice drafting for exceptional incoming payments.
- Record outgoing bank payments as paid expenses, or enter unpaid supplier bills first and match the later bank payment by exact amount and currency.
- Preserve supplier-issued receipts and invoices as protected source documents; when an original cannot be obtained, generate a clearly labelled internal missing-document declaration PDF linked to the bank payment.
- Capture Estonia/EU-oriented supplier identity, registry and VAT numbers, economic content, business purpose, supply and due dates, native currency, and VAT treatment, including 24%, 13%, 9%, zero-rated, exempt, and reverse-charge cases.
- Keep local paid/review state independent from Merit accounting status.
- Store clients, suppliers, platforms, tags, invoice-ready details, and provider aliases.
- Preview partner-level or team-attributed revenue through TUNE/HasOffers and QuinStreet QMP without creating invoices. QuinStreet pulls run in US East via Convex and reuse matching report totals for five minutes.
- Run income automation every Monday at 09:00 in `Asia/Beirut`, with DST-aware scheduling, idempotent local drafts, and hourly catch-up retries after the weekly release time.
- Track weekly and monthly current-period revenue as accruing future invoices without double-counting after drafts are created.
- Create a Merit invoice only through a separately confirmed action, with distinct “Save in Merit” and “Save & deliver” choices.
- Match exact incoming bank payments to open invoices and predict collection dates from the latest five confirmed matches.
- Record partial or combined payments with source and notes while keeping dashboard paid state independent from Merit.
- Record cash, exchange, and wallet holdings, including fiat and crypto assets.
- Show a clearly labeled approximate USD total from keyless Coinbase rates while retaining exact native balances.
- Track profit-share, salary, payable, paid, waived, deferred, and manually adjusted distribution amounts.
- Import the legacy Management Report workbook into a dedicated Management workspace with summary, business-unit, platform, offer, ledger, and ownership views.
- Display Wise, Revolut, Slash, statement-based Amex, revenue, receivable, payable, company, and distribution workflows without fabricating unavailable data.

Cash Flow Position accepts arithmetic such as `=1000+250-50` in amount cells and preserves the formula alongside its numeric result. Export PNG downloads one portrait image directly, with each cash account/provider consolidated into a USD total and Wise DN and Wise LMD kept separate. Line notes, due dates, and the report note remain in the export. Each table has live-value and Save controls; Save All saves the complete working snapshot. A section save preserves other saved tables and leaves other local edits pending. Open balances includes search, and table sorting is retained in the URL.

Cash Flow Open invoices supports editing manual receivables, selecting visible items, CSV export, and atomic deletion of eligible manual receivables and local manual invoices. Merit-linked invoices, payment allocations, transaction links, and revenue-generated invoices remain protected. New manual invoices default to the previous week's start with an inclusive Sunday end date six days later; changing the start recalculates the end, and Last week restores those dates.

The Telegram `/pending_invoices` command lists unpaid sales invoices (including drafts) with outstanding amounts after allocations, in due-date order. `/slash_report` reads exact rolling 24-hour card activity and current virtual-account balances directly from Slash. The same report is delivered daily at 13:00 `Asia/Beirut` only to `TELEGRAM_SLASH_REPORT_RECIPIENTS` (Amin, Ali, and Ali M), with per-recipient retry state separate from the existing weekly cash report. It reports posted spend, pending charges, refunds, and suggested account funding for one further day of gross card activity (three days on Friday to reach Monday) plus the configured `SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD` reserve per open account. Saturday and Sunday reports show projected funding gaps for the remaining two or one days until Monday, and explain that bank transfers resume Monday. Weekdays are evaluated in Beirut time. The `/slash_report` command uses the same recipient restriction. It does not execute transfers or card repayments.

## Slash entities

Banks → Slash offers All entities, Mojo Labs LLC, CoverageBird LLC, and CoveragePro LLC. The entity selection is saved in the URL and scopes balances, transactions, groups, period activity, cashback, and account filters. The existing user-scoped `SLASH_API_KEY` accesses the three explicitly selected legal entities; `SLASH_LEGAL_ENTITY_ID` continues to identify Mojo and must match its discovery result. Additional entities are never imported automatically.

The current Slash charge-card balance API returns balances across entities even with `x-legal-entity`. `server/slashAccountOwnership.ts` contains the underlying IDs verified in each entity's Slash dashboard. Imports use explicit entity/account filters and this server-only ownership directory; unknown IDs or changed account groups stop the sync until their ownership is verified. Each balance is stored once under its immutable account ID. Virtual-account totals are deduplicated across their parent cash/credit balances.

The five-minute sync saves all three entities' account balances, virtual-account balances, and transaction pages in Convex. It validates every entity's account snapshot before replacing saved balances, uses a shared connection lease and a bounded multi-entity cursor, and marks a date range covered only after every entity finishes. Missing access or incomplete responses preserve saved data and surface a sync failure. Historical transactions retain their document/provider IDs, categories, matches, and ownership. The additive entity migration matches existing immutable account IDs in batches of 200. A new account set invalidates coverage without deleting history.

Recent activity uses the existing three-day overlap; history remains saved and can be reconciled deliberately with the existing transaction history sync. Ordinary reloads read Convex. `/cash`, weekly bank totals, and `/balances slash` use saved virtual-account balances (deduplicated across cash/credit parents), include all three entities, and reject missing or over-30-minute-old snapshots. Daily funding, cashback, and rejected-card reports read each entity's exact reporting window and label each entity separately. Existing Mojo card webhooks and named balance-alert rules remain scoped to Mojo.

The service-token-protected `/api/internal/slash/entities` endpoint verifies access and saved balances with GET; `?preview=cash` previews the report without sending Telegram messages. POST intentionally synchronizes the recent 45-day window using a resumable setup lane. This endpoint does not reveal credentials or execute payments. Production remains on `famous-oyster-878`.

## Mercury entities

Banks → Mercury offers All entities, Mojo Labs LLC, CoverageBird LLC, and CoveragePro LLC. The URL remembers the entity and scopes balances, transactions, groups, account filters, and period metrics. The existing `MERCURY_API_TOKEN` belongs to Mojo; `MERCURY_COVERAGEBIRD_API_TOKEN` and `MERCURY_COVERAGEPRO_API_TOKEN` belong to the other businesses. Tokens need only Fetch Depository Accounts and Fetch Transactions. They remain Cloudflare secrets. `MERCURY_CONNECTION_ID=mojo-labs` retains the existing ledger binding; it is not a company filter.

The five-minute bank sync reads and validates every entity's full account list and `legalBusinessName` before saving balances. All entities share the existing lease and a bounded ten-page transaction budget, with per-entity creation/posted-time cursors. Failed access, overlapping accounts, unknown owners, or incomplete pagination cannot certify complete coverage. Recent activity uses the existing three-day overlap; saved history is reused and explicit history sync reconciles corrections. Ordinary reloads serve Convex data. The additive metadata migration tags historical transactions by verified immutable account ID in batches of 200, preserving amounts, IDs, categories, matches, and ownership. Account-set changes invalidate coverage without deleting history; setup includes a deliberate reconciliation from Mojo's account-opening date.

Telegram `/cash`, weekly bank totals, and `/balances mercury` use the saved balances automatically. Cash reports require all three verified business snapshots no older than 30 minutes and show each Mercury business and the combined bank total; the copy button consolidates provider totals to fit Telegram's 256-character limit. Credit and treasury accounts are outside this existing cash-ledger integration's scope.

The service-token-protected `/api/internal/mercury/entities` endpoint reads saved accounts with GET. POST intentionally syncs a bounded recent window, or an explicit `fromDate`/`toDate` reconciliation window, using a resumable setup lane. POST with `action=migrate` continues metadata-only backfill without rereading Mercury. `preview=cash` previews the Telegram report without sending messages. Production remains on `famous-oyster-878`.

## Architecture

```mermaid
flowchart LR
    U["React operations UI"] --> API["Express locally / Cloudflare Worker"]
    API <--> C["Convex durable state"]
    API --> W["Wise CSV and API adapters"]
    API --> R["Revolut / Slash / Amex adapters"]
    API --> T["TUNE partner revenue"]
    API --> QMP["Convex US East → QuinStreet QMP"]
    API --> M["Merit invoice adapter"]
    API --> D["Protected expense source documents"]
    CRON["Cloudflare scheduled event"] --> API
    SHEET["Management Report workbook"] --> IMPORT["Validated manual import"]
    IMPORT --> C
    C --> U
```

### Runtime Modes

- **Local:** Vite frontend plus an Express server; local state is written under `.local/` when Convex is not configured.
- **Cloudflare:** Static assets and API routes run from one Worker.
- **Convex:** Stores the durable dashboard snapshot and rejects unauthenticated or stale whole-state writes.

## Reliability and Data Integrity

### Exact and Approximate Currency Views

Derived cash, revenue, payable, distribution, and profit metrics stay grouped by native currency. Headline cards and panel totals convert those buckets into one USD amount using timestamped, keyless Coinbase rates; the exact native-currency split remains visible underneath or in the underlying rows. Rates refresh hourly and with Sync, retain last-known values during a feed interruption, and disclose stale or unsupported currencies instead of presenting an incomplete amount as a total.

### Learned Matching Without Silent Mutation

Counterparty and category aliases are created from reviewed matches. Revenue rules are persisted child records under client companies: deleting a client removes its future pull rules and clears company references without deleting the underlying invoice, revenue-run, or transaction history.

### Stale-Write Protection

Convex state includes revision-aware write protection so an older browser snapshot cannot silently overwrite newer decisions.

### Amex statement imports

Banks → Amex → **Statements** accepts PDF statements and CSV activity exports, with a sortable preview and recent import history. Currency defaults to EUR and CSV date order is detected automatically. Dutch Amex **Account Activity** exports (`Datum,Omschrijving,Kaartlid,Rekening #,Bedrag`) work unchanged, including month/day/year dates, decimal commas, and per-card attribution. For other exports, automatic detection uses unambiguous dates across the file; ambiguous dates require a manual date-order selection. Currency, date order, and primary card last four digits can be changed before upload. Originals remain protected and downloadable. Imports do not create a live card balance.

The Telegram **/amex** command explains the workflow. Ali and Ali M can send a PDF directly: American Express statements are detected separately from supplier receipts/invoices. For CSVs or unclear filenames, add the caption `/amex EUR 1234`, replacing `1234` with the primary card’s last four digits. Use the same primary card for each upload; supplementary-card identifiers and cardholders remain attached to their rows. CSV date order is detected automatically; add `mdy` or `dmy` to choose it explicitly. Clear statements import automatically; uncertain PDF extraction is held for review in the dashboard. The bot returns a link to progress and duplicate counts.

Files are limited to 10 MB, 1,000 transactions, and 600 KB of normalized rows. Dutch/English CSV headers, decimal commas, quoted fields, refunds and repayments are supported. Invalid rows reject the whole preview. PDF extraction must finish completely and reconcile any printed charge/credit control totals; absent totals require review. A statement is not a supplier VAT invoice and never enters the expense-document intake path.

The original file hash prevents repeated extraction/import. Transaction identities use primary and supplementary card identifiers, currency, transaction date, amount, normalized description and occurrence count. Overlapping exports with matching transaction details retain existing categories, companies, owners and invoice links; identical repeated charges remain separate. Export complete days and consistent descriptions: descriptions that differ materially between PDF and CSV do not identify the same transaction automatically. Imports run as durable batches of 100; a failed import shows its progress and can resume. They update the shared ledger, analytics and profit facts, and enter the existing category/company classification queue immediately, with the scheduled queue processing remaining work every five minutes. Card repayments are internal transfers.

### Expense Source Documents

The Expenses workspace separates accounting records from bank movements. Supplier bills can be recorded before payment and become payables; a later outgoing transaction can be matched only when its currency and gross amount agree. Paid card or bank expenses can be recorded directly from the transaction row.

The preferred evidence is always the supplier-issued receipt or invoice, stored privately and linked to the expense record. If the supplier document is unavailable, an operator can generate an internal source-document declaration from the outgoing bank transaction and entered business details. That PDF is visibly marked as not being a supplier receipt or VAT invoice, and the workflow records no deductible input VAT for it.

### Explicit Merit Writes and Delivery

Manual revenue pulls are temporary previews. Preparing a draft re-fetches the selected period server-side and persists the revenue run and editable local invoice together; scheduled jobs continue to maintain accruals and configured automatic drafts. Neither path calls Merit. A confirmed operator action can either save an invoice in Merit or save and deliver it by email. The invoice becomes open immediately after Merit creation, before delivery is attempted, so retrying delivery cannot duplicate the accounting document. `MERIT_WRITES_ENABLED` is the hard deployment gate for both actions.

### Authoritative Merit Reads

Successful read-only Merit syncs import customers and vendors into Companies with their identity, contact, tax, address, currency, payment-term, bank, group, comment, and dimension data. Merit-linked invoices, customers, and vendors that no longer exist in a complete successful Merit response are removed locally. A failed or incomplete endpoint response never triggers deletion, and the sync does not write anything to Merit.

### Local Payment State

Invoices follow the dashboard lifecycle `draft → open → paid`. Merit payment status is read-only metadata and never controls or receives a local paid action. Payment allocations record source, date, amount, reference, and notes; allocations can cover part of an invoice or combine several payments.

Bank transactions are matched to open invoices every five minutes and immediately after manual bank/Merit sync, Merit refresh, and statement import. Exact and fee-tolerant links are saved before the AI pass; AI decisions are checked against current records before saving. A confirmed match that covers the exact outstanding amount automatically records a payment allocation and marks the invoice paid, using the bank's source, account, and payment date. Scheduled reruns do not duplicate payments. Ambiguous and fee-different candidates require review; incomplete candidate history prevents automatic payment recording. Record payment searches all banks, including Wise, Revolut, and Slash, shows the bank name beside each transaction, and preselects a saved match (including older transactions outside the first page). Selecting a transaction fills its bank details; manual payments require an explicit source selection.

### Secret Boundaries

Bank, partner, accounting, and OpenRouter credentials stay in the server/Worker environment. Merit API ID/key and `OPENROUTER_API_KEY` are never stored in Convex or returned to the browser. Calls into Convex require a matching `CONVEX_SERVICE_TOKEN`.

### Whole-Site Authentication

The Cloudflare Worker authenticates every page, API request, and application asset before serving it. Only the non-sensitive favicon, home-screen icons, and web app manifest are public so browsers can identify the app on the login screen. Users sign in with their configured username and a one-time Telegram code; explicitly configured passwordless users receive a Telegram sign-in alert instead. Amin can also use his email and password on the Finance site. The Worker secret `FINANCE_EMAIL_PASSWORD_USERS_JSON` holds the salted scrypt credential for this login, which opens his existing owner dashboard. A successful login creates a signed, `HttpOnly`, `Secure`, `SameSite=Strict` cookie that expires after 12 hours and is bound to the issuing hostname.

Ali and Ali M can open Amin’s, Meet’s, and Hetarth’s read-only dashboards from [Preview](https://finance.thatcanadian.dev/?page=preview) under Workspace, directly above Insights. Each preview uses the current administrator session. Select **Exit preview** to return to the Preview page. Meet and Hetarth sign in with their own accounts for their usual dashboard access.

Store `AUTH_SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_AUTH_USERS_JSON`, and `TELEGRAM_PASSWORDLESS_USERS_JSON` as Cloudflare Worker secrets. Missing or malformed authentication configuration locks the site and API closed.

Slash activity is available in Banks → Slash on `finance.thatcanadian.dev`, including grouped merchants, filters, history sync, card and virtual-account views, and expense PDF exports. The separate Slash site and password login have been retired.

Create the transaction-review-only Telegram login from an interactive terminal:

```bash
npm run auth:configure:transaction-reviewer
```

The reviewer signs in with the configured username and the one-time code delivered directly to their Telegram chat. Their workspace has visible All banks, Wise, Revolut, Slash, and Amex tabs above the transaction table, with the selected bank and sort state retained in the URL. Switching banks clears the account filter; clearing other filters keeps the selected bank. Reviewers receive only the transaction-review bootstrap data and may read bank transactions or override a transaction's category, company, and owner. Every other API route is denied at the Worker boundary. Ask the reviewer to message the Finance Dash bot first; the bot replies with the Telegram chat ID needed by the setup command. Never ask the reviewer to share a sign-in code.

Hetarth signs in at [Finance](https://finance.thatcanadian.dev/login) with `hetarth` (case insensitive). He can enter his password or choose **Send a Telegram code**. Both methods require his existing private chat mapping in `TELEGRAM_MEDIA_SPEND_USERS_JSON` and his reservation in `DASHBOARD_MEDIA_SPEND_USERS`. Keep him out of the administrator and passwordless mappings. Both methods open the same Media Spend and Provider funds workspace. His password works only on the Finance host.

Run `npm run auth:configure:hetarth -- /absolute/private/path/hetarth.txt` to issue or rotate only his password. The command writes a new owner-only file outside the repository and uploads the salted scrypt hash to the separate Worker secret `FINANCE_MEDIA_PASSWORD_USERS_JSON`. Share the password privately. Rotation revokes his password sessions and leaves Telegram sign-in available. Password attempts are limited to ten per 15 minutes independently of Telegram requests.

The five-minute bank sync also checks Slash's live virtual-account balances. Each open account named by `SLASH_VIRTUAL_ACCOUNT_ALERT_NAMES` is monitored independently. A Telegram alert is sent to every authorized user named by `SLASH_VIRTUAL_ACCOUNT_ALERT_RECIPIENTS` when an account first falls below `SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD`, and one recovery message is sent when that account returns to or above the threshold. The default deployment monitors Primary Account, Wagner, and Reservation Account at USD 10,000 only for Amin, Ali, and Ali M. Failed messages retry after a later healthy Slash sync, and repeated checks in the same balance band do not produce duplicate alerts.

The bot installs private, chat-scoped Finance Dash command menus. `TELEGRAM_COMMAND_ADMIN_USERS` receives the complete data and confirmed-action catalog; `TELEGRAM_COMMAND_READ_ONLY_USERS` receives every reporting, document, export, and view command but no mutations. The default full-access users are Ali and Ali M. The CEO read-only aliases are Amin, Sanjin/Sani, and Ben/Beno. Meet receives no Finance Dash command menu. Every command user must also be mapped to their immutable private Telegram chat ID in `TELEGRAM_AUTH_USERS_JSON`; an unmapped user can message the bot to receive the chat ID an administrator needs to add.

On Cash Flow → Position or Open invoices, **Share with partners** lets an authorized administrator select Amin, Sani, Ben, Ali, or Ali M and review the recipient names before confirming. Position sends the latest saved cash-flow snapshot. Open invoices sends current outstanding items, including labeled drafts and manual receivables, across all filters. Each recipient gets the selected page’s PNG. The Telegram command `/share_updates` opens the same selection flow. Sani/Sanjin and Ben/Beno each resolve to one private Telegram account.

Each request creates a `PartnerUpdates` Durable Object, captures the report data once, renders the chosen report using Browser Run, then sends its uncompressed PNG to each confirmed recipient. The website retains the update ID in its URL and shows individual delivery results; the requester also receives a Telegram delivery receipt. Retries reuse the saved images and target only explicit Telegram rejections. Interrupted or timed-out sends are marked unconfirmed and require checking Telegram before requesting another send. The `npm run build` command also builds the standalone `partner-report.js` and `partner-report.css` assets used by Browser Run.

Use `/menu` in Telegram for the role-specific catalog and `/help <command>` for syntax. The native Telegram command list labels every command as `▶ TAP`, `⚙ OPTIONAL`, or `✍ TYPE DETAILS`; selecting a required-detail command without its argument returns its exact syntax and an example without running anything. Responses use compact mobile-friendly sections, human-readable Eastern timestamps, bounded bulleted lists, and no link-preview clutter. Regular transaction lists omit long internal IDs, while `/transaction <ID>` retains the full reference in the dedicated detail view. All new bot messages and captions allow Telegram’s native Copy action. Text messages and document captions of up to 256 characters also get a Copy text button; sign-in codes retain their dedicated Copy code button. `/invoice_pdf`, `/expense_document`, and `/export_transactions` deliver the file directly; `/screenshot <page>` uses an authenticated Cloudflare Browser Run capture; and `/open <page>` returns the live authenticated URL. Administrators can manage persistent Slash alert rules and a daily UTC digest with `/alert_add`, `/alert_remove`, `/alert_pause`, `/alert_resume`, `/alert_test`, and `/digest`. All mutation commands require the exact `CONFIRM` marker.

`/cash` and the weekly Telegram report show separate **Revolut · DN** and **Revolut · LMD** USD cash totals and native balances. Both use the same saved wallets as the Finance dashboard. Slash and Mercury show each legal entity, and Flex shows the Mojo Labs bank balance. Each open Slash virtual account counts once. The **Copy bank totals** button keeps the two Revolut amounts separate and consolidates Slash and Mercury by bank to fit Telegram’s 256-character limit. Crypto appears separately by Revolut entity with native quantities, USD estimates, and quote timestamps. The report identifies missing balances or exchange rates, includes combined bank and currency totals when available, and splits long messages across Telegram’s message limit.

The same report is sent **every Monday at 07:00 Asia/Beirut**, including Beirut's daylight-saving changes, to `TELEGRAM_CASH_REPORT_RECIPIENTS` (Ali and Ali M). The existing minute cron checks the local weekday/date/time and retries incomplete deliveries after 07:00 on that Monday only. Each recipient has separate durable delivery progress, including progress through a multipart report. This schedule is independent of the optional `/digest` summary. The bot's private command menu includes `/cash` for users who already have reporting access, on any day.

Top-Up Request group members can approve, adjust, and reject requests using the existing Telegram card. Membership is checked with Telegram for each action and amount reply; a dashboard account is not required. Only Ali M can mark a request paid. Amount replies remain tied to the member who opened the adjustment, and stale or forwarded cards cannot change requests. Audit events use the configured account name or the member's name with their numeric Telegram ID. These permissions apply only to the configured group and do not grant dashboard or private bot command access.

### Regression Coverage

The current test suite covers currency math, empty-state behavior, service-token enforcement, stale writes, atomic invoice reservations, company deletion, secret scrubbing, and API fail-closed behavior.

## Technology

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, shadcn/ui |
| Local API | Express 5, TypeScript |
| Cloud API | Cloudflare Workers |
| State | Convex |
| Integrations | Wise, Revolut, Slash, Amex, TUNE/HasOffers, QuinStreet QMP, Merit |
| Quality | Node test runner, TypeScript project references |

## Repository Layout

```text
src/                    React dashboard and UI components
server/                 Local API, calculations, matching, persistence, integrations
worker/                 Cloudflare Worker API and scheduled handler
shared/                 Currency, revenue, distribution, category, and provider logic
convex/                 Durable dashboard state and schema
.env.example            Supported runtime configuration
wrangler.jsonc          Worker routes, vars, and scheduled triggers
```

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

The frontend runs on `http://localhost:5173` and proxies `/api` requests to the Express server on `http://localhost:8787`.

## Configuration

Use [`.env.example`](.env.example) as the configuration reference. Integration groups include:

- Convex URL/deployment and `CONVEX_SERVICE_TOKEN`;
- Wise API token and selected business profile IDs (their visible balances are discovered automatically);
- Revolut Business client ID, refresh token, and certificate private key (see [`docs/revolut-setup.md`](docs/revolut-setup.md));
- Slash API credentials;
- Amex OAuth, account IDs, and approved API paths;
- Merit invoice creation and email-delivery settings;
- TUNE network credentials and QuinStreet QMP client/report credentials (see [`docs/quinstreet-revenue.md`](docs/quinstreet-revenue.md));
- Coinbase exchange-rate endpoint for approximate USD conversion;
- server-only OpenRouter configuration.

Missing credentials should produce unavailable/empty integration states rather than seeded financial numbers.

## Management Report Imports

The Management workspace keeps the legacy workbook in this dashboard while preserving a clear boundary between a closed manual report snapshot and live operating data. The importer reads every workbook tab for source lineage, normalizes the ten current reporting tabs, records data-quality checks, and exposes only sanitized reporting data through the public API. The authoritative `VB - Consolidated` tab drives headline and monthly P&L totals, while unit, platform, ownership, offer, and bank tabs remain available for drill-down. Hidden supporting rows and sensitive transaction references are never returned by `/api/management-report`.

Prepare a local snapshot:

```bash
npm run import:management-report -- "https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit"
```

Upload the same content-addressed snapshot to Convex after configuring `CONVEX_URL` and the server-only `MANAGEMENT_REPORT_IMPORT_TOKEN`:

```bash
npm run import:management-report -- "https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit" --convex
```

A local `.xlsx` path is also accepted. Imports are idempotent by workbook content hash. The Summary view keeps its selected YTD or monthly period, table sorting, and unit filters in the URL. Future bank, advertising, revenue, invoice, and FX APIs should write normalized ledger and metric records behind the same reporting model instead of recreating spreadsheet formulas.

Management Summary amounts open shareable breakdown pages for revenue, marketing and operating spend, gross/net profit, margin, and PLP platform allocations. Business-unit subtotals link to their imported workbook lines and source cells. Profit calculations reconcile against the reported values; missing cells and differences stay visible. Operating-cost lines below a unit's `TOTAL SPEND` subtotal appear separately as excluded amounts. Breakdown navigation uses the saved import without reimporting or fetching upstream data.

Analytics spend and revenue charts retain every category individually, with no size threshold or synthetic “Other” bucket. The category tables sort by name, transactions, amount, or share, retain their selection and sort in the URL, and open the existing company/merchant breakdown and filtered transaction view. Converted charts continue to disclose missing FX coverage; native amounts remain authoritative.

## Wise Statement Imports

Wise balances and transactions are synchronized automatically every five minutes across the configured business profiles. The sync resumes from durable checkpoints, rereads a short overlap window for late provider changes, and deduplicates transactions by their Wise balance-scoped provider reference. CSV import remains available for historical recovery:

- export one statement per currency balance;
- keep Wise's original `statement_<balanceId>_<currency>_...csv` filename so the dashboard can verify the balance against the live Digital Nudge or Love Me Do profile;
- use **All** to auto-route verified files from both entities, or open **DN**/**LMD** to reject files from the other profile before upload;
- upload monthly, weekly, or daily depending on the desired cadence;
- overlapping date ranges are safe because transaction IDs are deduplicated within each Wise entity;
- review unmatched companies/categories and save aliases for future imports.

## Slash Transaction Loading

The Slash view loads the most recent 45 calendar days by default. Use the From and To controls to load an exact inclusive UTC date range, or use **Show 45 earlier days** below the table to extend the current window. Every selected range follows Slash cursor pagination through all available transactions; it is not capped at a fixed row count.

Eligible Slash card purchases retain the API's native cashback amount and rate. The Slash summary separates cashback earned on purchases from cashback credits posted to the account, and each eligible transaction displays its earned amount and effective rate.

### Daily Slash cashback exceptions

Automatic cashback reports are disabled in production. Ali and Ali M can use `/cashback_report` in Telegram to review the previous Beirut calendar day's posted Slash card purchases. The command reads all pages directly from Slash. `TELEGRAM_SLASH_CASHBACK_REPORT_RECIPIENTS` controls access. Enabling `SLASH_SPEND_NOTIFICATIONS_ENABLED` also enables daily cashback delivery at 13:00 Beirut time.

The target is **2.3%**. Each card with a purchase below that rate or cashback amount is listed with its name, last four digits, virtual account, spend, reported cashback, expected cashback, and shortfall. Cent rounding on individual purchases is allowed. Higher rewards on other purchases do not hide a shortfall. Missing `cashbackInfo` is labeled unconfirmed and excluded from the reported shortfall, rather than treated as zero. Pending/failed charges, refunds, repayments, and transfers are excluded. The report explicitly states when there were no purchases or no exceptions. API errors or incomplete card data stop report generation.

### Daily Slash rejected cards

Slash also sends **immediate declined-card alerts** and one **payment-approved-again update** to Ali and Ali M through signed `aggregated_transaction.create` / `aggregated_transaction.update` webhooks. Alerts include the card name and last four digits, Beirut authorization time, merchant, attempted USD amount and original currency when present, virtual account, current available balance, MCC, provider decline reason, transaction ID and a dashboard link. Full card numbers and CVVs are never stored or sent. A zero-dollar verification decline is still reported; a zero-dollar approval does not count as recovery.

Recovery requires a separate, later purchase authorization for a nonzero amount on the same card after its most recent decline. Reclassifying the declined transaction itself does not trigger this card recovery update. It confirms that particular new payment was approved, without claiming every merchant or amount will work. Original authorization timestamps prevent a settlement update for an older payment from falsely resolving an incident. Repeated events are deduplicated, late declines include a known later approval when available, and recipient delivery progress survives retries. The webhook is acknowledged after durable persistence, before bank lookups or Telegram calls; alarms process it immediately and retry temporary failures.

`npm run deploy` registers or verifies the production webhook automatically after Cloudflare deployment. `npm run slash:configure:card-alerts` can rerun this idempotent setup separately using the production service token. The receiver verifies raw request bytes against Slash's published RSA signing keys, including the announced October 5, 2026 key rotation. It never changes authorization decisions or card settings.

At 13:00 `Asia/Beirut`, Ali and Ali M receive a Telegram report of the previous Beirut calendar day's rejected Slash card payments. `TELEGRAM_SLASH_REJECTED_CARDS_REPORT_RECIPIENTS` controls delivery and access to `/rejected_cards`, which runs the same report on demand. The report reads all pages directly from Slash, using `filter:detailed_status=declined` and `filter:category=card`; generic failures, cancellations, reversals, refunds and transfers are excluded. Slash's transaction `date` is the creation time for failed transactions. Zero-dollar card verification declines are included.

Affected cards show their name, last four digits, virtual account, rejected payment count and attempted USD amount, followed by each merchant, Beirut time and Slash's decline reason. Missing reasons are explicitly marked. Attempted amounts are labeled as not charged. Days without declines receive an explicit summary. Delivery progress and multipart retries are isolated from cashback, funding and weekly cash reports. API, pagination or incomplete-card/account errors stop delivery and retry on the next minute tick without sending an all-clear message.

## Integration Status

| Integration | Current role |
| --- | --- |
| Wise | Selected multi-business balance and transaction sync with durable checkpoints; CSV statement import for historical recovery |
| Revolut | Read-only Business API adapter with runtime RS256 client assertions; requires certificate authorization |
| Slash | Account/transaction adapter prepared; requires API access |
| Amex | OAuth and account/transaction adapter prepared; requires approved API access |
| TUNE-compatible networks | Partner-level and team-attributed revenue pulls |
| Merit | Authoritative read-only invoice, customer, vendor, and tax sync; explicit save or save-and-email actions guarded by stored tax rules, confirmation, and a deployment switch |
| Coinbase rates | Keyless approximate fiat and crypto USD rates; native balances remain authoritative |

Prepared adapters are not presented as active integrations until the required provider access and credentials exist.

## Verification

```bash
npm run check
```

The gate runs TypeScript validation, regression tests, and the production frontend build.

## Deployment

Push to `main` and follow [Dashboard checks](https://github.com/AliKhairreddin/finance-dash/actions/workflows/check.yml). After every check passes, GitHub Actions checks out the tested commit on a fresh runner and runs `npm run deploy`. Pull requests run checks only. Releases run one at a time. A queued release or rerun stops before publishing if its commit is no longer the head of `main`. An in-progress release finishes before the next one starts.

The GitHub `production` environment allows only the `main` branch. Its secrets are `CONVEX_DEPLOY_KEY` for `prod:famous-oyster-878`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN` with Worker deploy access and zone read, Workers Routes edit and Email Routing Rules edit on `thatcanadian.dev`. Keep these in the environment and out of the repo. Treat write access to `main` as production release access.

Check the deploy job before retrying a failed release. It logs the failing command and suppresses private production output. After correcting a credential or a temporary service failure, rerun the failed job for the current head of `main`. A failure after the Convex push can leave the backend ahead of the Worker. A failed post-deployment check can occur after both services have updated. Verify both before retrying. Avoid a second release from a local checkout.

Cloudflare Bot Fight Mode stays enabled. The release script verifies email routes via the Cloudflare API and tags the Worker with the release timestamp. On its next minute tick the deployed Worker runs the authenticated Slash, Telegram and Statements setup handlers internally and checks sign-in and API isolation. A single service-only Convex record in `releaseChecks` stores the newest release timestamp, state, failing step if any and top-up readiness. The Worker can claim a release only once, within five minutes of tagging. The deploy job waits up to six minutes for that specific result. Check the scheduled Worker logs if it times out.

The release command explicitly selects `prod:famous-oyster-878` from `.env.production`, rejects deployment overrides for another environment, builds the app, deploys Convex, reconciles pending provider billing totals from saved media data, verifies the **production** bank ledger using production's service token, and only then publishes the Cloudflare Worker. It also checks that the Worker's `CONVEX_URL` matches production. It fails before publishing when any of these checks fail. Production is served at `finance.thatcanadian.dev`.

The first normalized-ledger rollout requires this order: verified Convex backup, `npm run deploy:convex`, `npm run ledger:cutover` with the configured stable connection IDs and any explicit audited legacy dispositions, `npm run ledger:verify`, then `npm run deploy:cloudflare`.

`npm run verify:production` verifies the production ledger without publishing. `npm run deploy:convex` deploys the production backend and reconciles provider billing totals; `npm run deploy:cloudflare` builds, reconciles pending provider billing totals, verifies production, and publishes the Worker. `npm run convex:dev` is exclusively for local development against `.env.local`.

The September 19, 2026 cutover transferred 249,274 application records and 206 stored files to production. Every restored table, document ID, value, and file matched the frozen source snapshot. The former live development deployment remains paused to prevent stale clients from writing to it; resume it only for intentional, isolated development. Routine releases deploy code only and must never reimport development data. Before another database migration, back up both environments, stop source writes for the final snapshot, and compare the restored records and files before changing the live connection.

## External Documentation

- [Wise Platform](https://docs.wise.com/)
- [Revolut Business API](https://developer.revolut.com/docs/business/business-api)
- [Slash API](https://docs.slash.com/)
- [American Express APIs](https://developer.americanexpress.com/)
- [Merit API](https://api.merit.ee/connecting-robots/reference-manual/authentication/)
- [TUNE Affiliate API](https://developers.tune.com/affiliate)

### Media account providers and payment methods

At 3:30 PM India time (10:00 UTC), the Worker automatically imports LemonMax spend with one unfiltered range request, importing every returned platform, workspace, business manager, and ad account. The request refreshes the latest fourteen days or catches up missing coverage in fourteen-day batches. The connected API returns spend across platforms, including Facebook, Google, NewsBreak and TikTok. The dashboard saves zero-spend rows when supplied. Manual re-imports make one request for up to fourteen completed days and can run again the same day, including after an incomplete import. An atomic Convex reservation prevents overlapping imports. Source errors are reported without automatic retries; manual imports do not replace the scheduled daily update. Empty dates never erase stored data or advance coverage; valid dates in the response are retained. Expiring leases fence interrupted imports, and unchanged rows are not rewritten. Zero-spend accounts are visible using the single-day view's existing include-zero toggle.

Account-provider assignments record Card or Credit line for each target, with effective dates. Only spend assigned as Credit line reduces a provider's estimated balance: opening balance + net bank funding + adjustments − credit-line spend. Card spend remains visible separately and never reduces provider credit. A BM's choice applies to its accounts. The opening balance includes activity through its date, so only subsequent funding and spend enter the calculation. Independent account payment methods (needs review, provider funded, our card, or Meta credit line) remain available for reporting, but do not determine provider balances. Bank repayments are not additional media spend. A balance is unavailable while any nonzero assigned spend lacks a Card/Credit line choice, recalculation is pending, bank matching is paused, or funding lacks a currency conversion.

Assignment changes recalculate saved daily spend for both the old and new providers. Revision checks prevent incomplete or superseded recalculations from publishing a balance. `npm run media-funding:reconcile` completes pending production recalculations and verifies spend totals and balance formulas; add `-- --force` for deliberate reconciliation of all saved history. These commands use existing Convex media data, preserve bank and source records, and never fetch upstream history or infer billing types for unclassified assignments.

Provider assignments default to January 1, 2026. The Media spend billing filter offers **Needs billing choice**, **Card**, and **Credit line**, applies to the selected report dates, and is retained in the URL. Needs billing choice includes accounts with a provider assignment and no billing type; unassigned accounts remain available through the provider filter. Explicit maintenance command `npm run media-funding:backdate -- --apply` backs up current assignments, extends equivalent histories to January 1, consolidates redundant segments, and reconciles saved balances. It refuses real provider/billing changes, overlapping BM assignments, loss of earlier coverage, or a stale backup. Without `--apply` it only reports the plan.

Daily media reconciliation learns complete account-name patterns from at least two distinct manually assigned accounts. It assigns only unambiguous matches, preserves manual boundaries, records the inferred pattern, and never learns from its own assignments. Removing an assignment suppresses automatic reassignment for that interval. Naming does not classify payment methods or reconcile bank payments. Meta bank matching can be paused with the service-authenticated `mediaFunding:setBankFundingPaused` mutation while account-level/card/credit-line evidence is collected; raw bank records remain unchanged.

The Cognitive account and daily tables show the **LemonMax method** reported by the API. Provider, BM, reported-method and manual payment-method filters apply across media-spend views. CSV exports contain all sorted, filtered table rows, including rows beyond the visible page.


Invoice payment matching automatically settles confirmed incoming payments within ±100 USD of the remaining invoice balance. Currency and company/reference checks, duplicate detection, posted/settled status, and manual exclusions still apply. Non-USD differences require a saved, non-stale USD conversion rate no older than 48 hours. `PaymentAllocation.amount` records actual cash; signed `settlementAdjustment` and `settlementAdjustmentUsd` record the accepted difference separately. The adjustment closes the receivable without changing the bank ledger or Merit payment status.

Invoices has a **Sync with Merit** control. Production manual and scheduled imports use the same Convex lease and five-minute cooldown; an expired lease cannot save. All invoice, customer, supplier, and tax reads must succeed before replacing saved data. Reloads read saved state. The existing scheduled import remains every 15 minutes. Local development uses its existing local store with one in-flight import and the same cooldown.

QuinStreet month-to-date reports are stored separately in `quinstreetMonthlyReports`, one report per enabled rule and Monday coverage period, retained as historical reporting snapshots. Each Monday at 09:00 Asia/Beirut (with five-minute catch-up for missing reports), the report covers the 1st through the previous Sunday in the rule's billing timezone. **Refresh QuinStreet** deliberately reconciles corrections, with the same five-minute request cooldown. A failed refresh retains the saved report and reports the error. These cumulative reports do not alter weekly invoice periods, create invoices, or add duplicate receivables.

Hetarth's existing media-spend role can create supplier/provider setups, edit commissions/opening balances, and manage account assignments in **Provider balances**. Its supplier directory exposes names and IDs only; other finance pages and bank-ledger editing remain restricted. Commissions are deducted from gross funding: a $100,000 payment at 2% adds $98,000 of spendable credit. Changing the rate recalculates included funding after the opening balance date. New live cash-flow snapshots include the saved provider balance after assigned credit-line spend; saved historical snapshots keep their recorded values. Pending reconciliation or unconverted funding must not be saved as a zero balance.

### Cognitive open balances

Finance administrators see **Open balances · Cognitive** in **Provider funds**. Each row links to one account tab. The Cognitive column groups only explicitly linked accounts. Dates are specific to each account. Bank entries, provider openings and cash-flow estimates remain independent of these reported USD amounts.

Convex checks every 15 minutes using a single read-only XLSX export of the workbook from the reviewed import. The export must remain readable by the server. It uses HTTP validators when Google supplies them, honors retry delays and records only changed reports. A visible Provider funds tab checks the saved results every minute. Failed checks keep the last verified balances and show a warning. To retry, run `npx convex run --prod cognitiveSync:sync '{}'` under the same concurrency and freshness limits.

The refresh matches reviewed tab names independently of tab order and retains their original sheet links and provider assignments. It excludes Central and Crypto payment. New tabs require review before inclusion. Renames, removed tabs, missing totals, lost coverage and reconciliation failures require checking the source or reimporting reviewed mappings. Recheck payment, fee, settlement and spend totals against their rows. Keep card spend separate and leave uncertain provider IDs unset.

Keep the reviewed JSON plan outside source control. Supply `report` in the shape of `cognitiveReport` in `convex/mediaFundingSourceSchema.ts`, the provider tab IDs from workbook metadata as `sourceTabIds`, and the prior saved version timestamp as `expectedModifiedAt` (null on first import). Use the UTC observation timestamp for `report.modifiedAt` on a reviewed correction. Check with `npx tsx scripts/import-provider-open-balances.ts <plan>`, then append `--apply` to save and verify. Convex keeps prior revisions and rejects incomplete replacements.

### Statement accounting connections

Exact appears under Transactions for the selected company. Authorized Exact legal names are matched to AMG, AR-TEC and LoveMeDo, with an explicit administrator mapping for other names. Its existing saved-data sync and confirmed draft/document writes remain in use.

Revolut company ownership is checked daily using bank-detail beneficiaries. The verified fiat accounts are imported from the existing Finance bank ledger every five minutes, without downloading history on page loads. Only settled/posted payments are added. Unverified accounts are excluded; possible duplicate imports and provider corrections require review. The available history is the history already synchronized into Finance. The current connection identifies Digital Nudge; LMD requires its own authorization.

MZS Bouw's Rompslomp view saves sales invoices and expenses in Convex. A token must identify KVK 89354907. Configure `ROMPSLOMP_ENCRYPTION_KEY` in production Convex before connecting. Tokens stay encrypted server-side. The recent 90 days refresh every six hours, full history reconciles weekly, and explicit refresh is bounded to 15 minutes. Complete pagination is required before replacing saved data; failures preserve the previous snapshot. The snapshot is limited to 5,000 records per resource and 800 KB combined, with a visible error if exceeded.

Customer invoices require a saved legal issuer, tax and date policy. Generation uses saved evidence without a model request; outgoing payments produce internal expense records. Company templates have distinct layouts and version history. Existing issued PDFs are retained.

### Flex and Slash notifications

Flex accounts and universal transactions are synchronized into the Convex bank ledger with API version `2026-09-21`. Configure Cloudflare secrets `FLEX_API_KEY` (only `accounts:read` and `transactions:read`) and `FLEX_ORGANIZATION_ID`. Key rotation preserves the organization-scoped connection and transaction identities. Replace the key before its Flex expiry; credentials never enter browser responses or source control.

The initial import starts at the earliest reported account opening. Every five minutes, bounded cursor batches refresh recent activity and use `lastModifiedAt` to reconcile older corrections. Coverage is recorded only after complete pagination; rate limits, partial responses and failures preserve saved data. Reloads read Convex. Administrators can deliberately reconcile a historical range through service-authenticated `POST /api/internal/flex/sync?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD`; repeat while `complete` is false. `GET` reads saved status without calling Flex. Imported financial records are retained as the dashboard ledger; operational alert deliveries expire after 90 days.

Available cash and available card credit are separate. Collateral/loan accounts that appear only on transactions retain their activity without fabricated balances. A card purchase is counted once even when Flex labels the movement internal; transfers between owned accounts have two internal legs. Source balance timestamps are retained. Existing manual Flex entries and `/flex <company> <amount>` remain in their separate manual ledger, excluded from API totals.

Ali and Ali M receive Flex card decline and recovery alerts. They also receive alerts when available balance or credit drops below $10,000 and when it recovers. `FLEX_NOTIFICATIONS_ENABLED` controls delivery. Historical declines predating activation and balances older than 30 minutes do not trigger alerts. Delivery uses a persistent outbox, deduplicated events and bounded retries. `SLASH_SPEND_NOTIFICATIONS_ENABLED=false` stops automatic Slash card-decline/recovery, low-balance, daily balance/funding, cashback and rejection messages, including queued deliveries.

At 13:00 Beirut time, Ali and Ali M receive the daily Flex cashback report for Mojo Labs LLC. It covers the previous Beirut calendar day and uses the saved Flex ledger. It lists settled card spend by card and currency, and separately totals Flex rebate credits and reversals by posting date. The public transaction API supplies no per-purchase reward amount or rate. Adjustments with an unknown origin are flagged. The scheduler retries incomplete or stale coverage and unfinished deliveries. `FLEX_CARD_ALERT_RECIPIENTS` selects the recipients and `FLEX_NOTIFICATIONS_ENABLED` controls delivery. [Flex transaction API contract](https://api.flex.one/docs/specs/transactions.yaml)
