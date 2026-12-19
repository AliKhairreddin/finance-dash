# Collections

Finance administrators Alaa, Ali and Ali M can use [Collections settings](https://finance.thatcanadian.dev/?page=settings&settingsSection=collections) and the [review queue](https://finance.thatcanadian.dev/?page=cash-flow-invoices&receivablesView=collections). This release only prepares local drafts. There is no client send endpoint, delivery toggle or Gmail send permission. Existing manual Merit invoice delivery remains separate.

## Using the queue

Choose a client in Settings. Check the billing addresses and CCs, then mark the contacts verified. This controls only Collections. Saving a rule never rewrites an invoice or Merit. A missing contact, unknown invoice delivery, possible receipt, unresolved balance, or stale bank feed holds a reminder for review. Confirm external invoice delivery using its actual date and evidence. A saved Merit invoice alone is insufficient evidence.

Payment history uses the saved Receivables estimate. An invoice override wins over the client rule, and a specific payment promise wins over both. Clearing an override restores client timing. History estimates may need the next tracker refresh. The forecast is distinct from the original due date. Net terms count calendar days from the invoice date. End of month can include additional days. Payment runs use the next eligible day on or after the terms date, strictly after delivery. For monthly runs, a day beyond month end uses the final calendar day. Dates dependent on unconfirmed delivery are provisional.

The default first reminder is at 09:00 Beirut time on the first weekday after the latest applicable date, including the issued due date, client terms, delivery and expected payment. Business days are Monday through Friday. Only logged external reminders count toward subsequent reminders. They repeat every three business days, escalating to Ali after three and continuing every seven calendar days, with weekend targets moved to Monday. Review alone never counts as contact. Reply and dispute events pause follow-ups and notify Ali through his enabled private tracker chat. Resume explicitly after resolving the issue. A payment promise does not clear a hold.

Convex refreshes drafts every five minutes. Collections reads current open sales invoices and saved allocations, including existing settlement adjustments. Partial payments recalculate the balance and invalidate superseded text. Settled or removed invoices leave the open list immediately. The closed case history retains its audit trail. The UI shows up to 200 closed cases and the latest 100 events per case. Collections does not create accounting transactions.

Revolut, Mercury and Slash are required, plus other active API feeds including Flex. The routine bank job skips retired Wise while historical data remains available. Collections checks the active connection, current UTC coverage and a 15-minute freshness limit. Before review, it checks coverage from the issue date and unallocated incoming payments with matching payer or invoice evidence. Bounded searches that cannot establish completeness hold the reminder. No page refresh triggers a provider request.

## Connecting Finance Gmail

This is a separate Google Workspace authorization from Statements. Use the Digital Nudge organization's internal Google Cloud OAuth app with the Gmail API enabled. Register a web client for Collections with this exact redirect URI.

`https://finance.thatcanadian.dev/api/collections/gmail/callback`

Configure the production Convex environment for `famous-oyster-878` through the secure environment settings. Supply `COLLECTIONS_GOOGLE_CLIENT_ID` and `COLLECTIONS_GOOGLE_CLIENT_SECRET`. Preserve the existing `MAILBOX_ENCRYPTION_KEY`. Never paste keys into chat or source files.

Use **Connect Gmail** in Collections settings. Select `finance@digital-nudge.com` in Google's account chooser and approve only Gmail metadata access. A different primary mailbox will be rejected. The permission allows access to mailbox headers. Finance requests sender and subject fields for new mail, ignores sent mail, drafts, spam and trash, and stores matched headers only. No message bodies or attachments are imported. Only a verified billing contact or CC with an unambiguous open invoice reference in the subject can pause that case automatically. Log unmatched correspondence manually.

New-mail monitoring starts at the authorized Gmail history position and runs every five minutes. A leased, paginated check advances its cursor only after processing the page. Retries respect provider delays. A lost history cursor, revoked permission or five failures requires review and reconnection. Review messages from the coverage gap manually before resuming. Disconnect removes local credentials and prevents outstanding work from applying. Google account permissions can also be revoked from Google security settings. Reconnecting starts from the current mailbox position.

Sending requires a separate future release and explicit Google send authorization after Finance confirms the setup. No queued draft is a send instruction.
