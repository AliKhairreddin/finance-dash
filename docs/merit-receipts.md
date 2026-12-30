# Receipt review in Finance

Recording a receipt in Finance updates the local receivable. A separate administrator action in **Merit receipts** requests a write against one issued sales invoice. The local sample server simulates the receipt in memory. Loading a page reads the saved journal and makes no Merit requests.

## Setup before enabling writes

The Worker uses the existing Merit credentials. Set the optional Worker secret `MERIT_RECEIPT_BANKS` to a JSON array with one verified destination per combination of source, account name and currency. Keep the actual data outside the repository. Each row has string fields `source`, `accountName`, `currency`, `bankId` and `iban`. An empty account name applies only to allocations without an account name. An empty or ambiguous mapping leaves the receipt in review. Reconfirm after a mapping change.

Verify the account mapping, API permissions and payment response on a test company first. The local tests cover the integration contract with simulated responses. They do not prove that the configured tenant accepts the request.

## Posting and recovery

1. Confirm the customer, invoice number, date, currency, amount, payment source and destination account. Post older allocations first. Review any fees, conflicting payments or existing Merit receipts manually.
2. The Worker reads [invoice details](https://api.merit.ee/connecting-robots/reference-manual/sales-invoices/get-invoice-details/), checks the expected history and reserves the allocation in Convex. It makes one [payment request](https://api.merit.ee/connecting-robots/reference-manual/payments/create-payment/), then reads the invoice again. Confirmation requires the exact total and paid state, the expected previous payment IDs and one new payment ID with the matching date and amount.
3. If interrupted after reservation, use **Verify in Merit**. A second submission reads back the payment and cannot send the allocation again. If unresolved, compare the invoice, bank record and saved reference manually. An unmatched reservation holds further automated posting on that invoice for review. Never create a new allocation to retry a payment.
4. An invoice already marked paid in Merit displays that status separately. Changing an issued multi-line invoice is outside this receipt action. Preserve the existing [replacement restrictions](merit-invoice-edits.md).

## Local verification

Run `npm test` and `npm run build`. For each browser check, start a fresh `npm run review:local` process on its own loopback port using `FINANCE_REVIEW_PORT`. Set the same variable for the matching check. The checks are `node scripts/check-local.mjs`, `node scripts/check-finance-flow.mjs`, `node scripts/check-workflows.mjs` and `node scripts/check-agency-preview.mjs`. Set `REVIEW_CHROMIUM` to a Chromium executable when needed. The working sample data resets on server restart.
