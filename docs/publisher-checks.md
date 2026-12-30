# Weekly publisher checks

Run `npm run build` then `npm run review:partners` and open [Partner checks](http://127.0.0.1:4173/?page=revenue&revenueView=Partner+checks). This is an opt-in local preview on the loopback interface. The standard `npm run review:local` keeps outbound requests disabled. The live Worker and Monday scheduling are unchanged.

Use one completed Monday–Sunday week and one account at a time. Results appear in a separate review area. The surrounding ledger contains sample data. A successful comparison does not post earnings, create a receivable, modify an invoice, or authorize a message.

## Report sources

- **BuyGoods** · Choose Global API Links, JSON Format, Sales by day. Use the masked connection field locally. The server validates the host and path and builds a new request for the selected week. A seven-day request is below the 50-record page size. It must return seven unique dates. Each day's net commissions must reconcile with gross and voided commissions. Payments are separate. Check the date range even if the portal preset says Monday to Sunday.
- **Madrivo** · Use the [partner API key issued by the network](https://helpdesk.everflow.io/collaborator/using-your-partner-platform-api-key) for that account. The request follows Reporting → Daily → Actions → Show API Request, using the date dimension, USD and Eastern time. Compare the [report summary and date rows](https://developers.everflow.io/api-reference/post-partnersreportingentity). The parser is tested with synthetic responses. Validate the first live response against the UI before enabling further use. Missing days or no records require review.
- **LeadPier** · Use Organization Statistics → Leads → Period with daily grouping. Paste two tab-separated columns, ISO date and daily revenue. The portal's week total is retained when the difference from daily rounding is at most one cent. Do not combine the organization total with its individual user totals.
- **SmartFinancial** · Choose the date range and all relevant campaigns and lead types. Paste campaign names including IDs in parentheses and the Total Rev. amounts as two tab-separated columns. Each campaign ID must occur once, and the sum must equal the dashboard total. Auto and Home are separated when all titles are unambiguous. Confirm account identity independently of campaign names.

LeadPier and SmartFinancial use aggregate dashboard comparisons. No lead submission APIs or browser sessions are used as revenue connectors.

## Local access and retention

Each explicit test sends one report request through an allowlisted server endpoint. Only one request runs at a time, and the same provider has a 30-second cooldown. Loading the page or changing the date reads the temporary results without contacting a publisher. Keys expire after one hour or server restart. A failed refresh preserves the previous check and its timestamp. Clearing an account removes its in-memory access and all its checked weeks. No secret belongs in an account label, log, commit, message or report file.

Before scheduling, map each provider account to a verified team, payer, timezone and invoice cadence. Configure persistent secrets in the deployment's secret store and durable per-account snapshots with retries and duplicate prevention. Confirm real access separately for each account. No local key or result is promoted by deployment.
