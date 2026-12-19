import { trackerClock, trackerShift, validTrackerDate } from "./receivablesTracker";
import type { Invoice } from "./types";

export function canManageCollections(username: string, role: string) {
  return role === "administrator" && ["alaa", "ali", "ali m"].includes(username.trim().toLowerCase().replace(/\s+/g, " "));
}

export const defaultPolicy = {
  time: "09:00",
  firstDays: 1,
  interval: 3,
  escalateAfter: 3,
  escalatedInterval: 7,
  paused: false,
  subject: "Payment follow-up for invoice {invoice}",
  first: "Hello {client} team,\n\nWe haven’t been able to match a payment for invoice {invoice}, due {due}. The outstanding balance is {balance}. Could you confirm when we can expect payment?\n\nIf you’ve already sent payment, please share the transfer reference so we can reconcile it.\n\nThank you,\nFinance",
  follow: "Hello {client} team,\n\nI’m following up on invoice {invoice}. Our records show {balance} outstanding. Could you send an update on payment timing or share the remittance details if payment is on its way?\n\nThank you,\nFinance",
  escalated: "Hello {client} team,\n\nWe’re still working to resolve the outstanding balance of {balance} on invoice {invoice}, due {due}. Please confirm the payment date or let us know if anything needs our attention.\n\nThank you,\nFinance"
};
export type CollectionPolicy = typeof defaultPolicy;
export const templateFields = ["client", "invoice", "due", "expected", "balance", "attempt"] as const;

export function validatePolicy(policy: CollectionPolicy) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(policy.time)) throw new Error("Choose a valid Beirut time.");
  for (const days of [policy.firstDays, policy.interval, policy.escalateAfter, policy.escalatedInterval]) {
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("Choose whole numbers from 1 to 90.");
  }
  for (const text of [policy.subject, policy.first, policy.follow, policy.escalated]) {
    if (!text.trim() || text.length > 3000 || /[{}]/.test(text.replace(/\{(\w+)\}/g,
      (match, key) => templateFields.some(k => k === key) ? "" : match))) throw new Error("Check template length and placeholders.");
  }
  if (/[\r\n]/.test(policy.subject) || policy.subject.length > 180) throw new Error("Use a single subject line up to 180 characters.");
}

export function addresses(input: string) {
  return input.split(/[;,\n]/).map(s => s.trim()).filter(Boolean);
}
export function validateRecipients(to: string[], cc: string[], verified: boolean) {
  const all = [...to, ...cc];
  if (verified && !to.length) throw new Error("Add a billing contact before confirming recipients.");
  if (all.length > 15 || all.some(s => s.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s))) throw new Error("Use up to 15 valid email addresses.");
  if (new Set(all.map(s => s.toLowerCase())).size !== all.length) throw new Error("Remove duplicate addresses from To and CC.");
}

function weekday(date: string) {
  return ![0, 6].includes(new Date(date + "T12:00:00Z").getUTCDay());
}
function businessDaysAfter(date: string, days: number) {
  if (!validTrackerDate(date) || !Number.isInteger(days) || days < 1 || days > 90) throw new Error("Invalid reminder schedule.");
  while (days > 0) {
    date = trackerShift(date, 1);
    if (weekday(date)) days--;
  }
  return date;
}

export function collectionSchedule(policy: CollectionPolicy, input: {
  due: string; expected: string; promised: string; lastContact: string; attempts: number;
}, now = trackerClock()) {
  const { due, expected, promised, lastContact, attempts } = input;
  const escalated = attempts >= policy.escalateAfter;
  const anchor = [due, expected, promised].sort().at(-1)!;
  const first = businessDaysAfter(anchor, policy.firstDays);
  let next = first;
  if (lastContact) {
    const repeat = escalated ? trackerShift(lastContact, policy.escalatedInterval) : businessDaysAfter(lastContact, policy.interval);
    if (repeat > next) next = repeat;
  }
  while (!weekday(next)) next = trackerShift(next, 1);
  const dueNow = now.date >= next && now.time >= policy.time && weekday(now.date);
  return { next, dueNow, escalated };
}

export function invoiceIdentity(i: Invoice) {
  return JSON.stringify([i.id, i.externalId, i.providerId, i.customerName, i.invoiceNumber, i.issueDate, i.dueDate, i.amount, i.currency, i.entity]);
}

export function collectionDraft(invoice: Invoice, outstanding: number, expected: string, attempts: number, policy: CollectionPolicy) {
  const values: Record<typeof templateFields[number], string> = {
    client: invoice.customerName, invoice: invoice.invoiceNumber, due: invoice.dueDate, expected,
    balance: invoice.currency + " " + outstanding.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    attempt: String(attempts + 1)
  };
  const render = (text: string) => text.replace(/\{(\w+)\}/g, (_, key: keyof typeof values) => values[key]);
  return {
    subject: render(policy.subject).replace(/[\r\n]+/g, " "),
    body: render(attempts >= policy.escalateAfter ? policy.escalated : attempts ? policy.follow : policy.first)
  };
}

export const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const netDays = [7, 14, 15, 30, 45, 60, 75, 90];
export type PaymentTerms = { kind: "invoice" } | { kind: "receipt" } | { kind: "net"; days: number } | { kind: "eom"; days: number };

export function validateTerms(terms: PaymentTerms) {
  if ("days" in terms && (!Number.isInteger(terms.days) || terms.days < (terms.kind === "net" ? 1 : 0) || terms.days > 365))
    throw new Error("Check the number of calendar days in the payment terms.");
}

export function termsDate(terms: PaymentTerms, issue: string, due: string, sent: string) {
  validateTerms(terms);
  if (!validTrackerDate(issue)) return;
  if (terms.kind === "invoice") return validTrackerDate(due) ? { date: due, label: "Invoice due date" } : undefined;
  if (terms.kind === "receipt") return { date: sent || issue, label: "Due upon receipt" + (sent ? "" : " · provisional") };
  if (terms.kind === "net") return { date: trackerShift(issue, terms.days), label: "Net " + terms.days };
  const [year, month] = issue.split("-").map(Number);
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { date: trackerShift(end, terms.days), label: terms.days ? terms.days + " days after EOM" : "End of month" };
}

export type PaymentTiming =
  | { kind: "terms" }
  | { kind: "history" }
  | { kind: "after"; days: number }
  | { kind: "weekly"; day: number }
  | { kind: "cycle"; days: number; start: string }
  | { kind: "monthly"; day: number };

export function validateTiming(rule: PaymentTiming) {
  if (rule.kind === "history" || rule.kind === "terms") return;
  if (rule.kind === "after" || rule.kind === "cycle") {
    if (!Number.isInteger(rule.days) || rule.days < 1 || rule.days > 365) throw new Error("Use a payment interval of 1–365 days.");
    if (rule.kind === "cycle" && !validTrackerDate(rule.start)) throw new Error("Choose a starting payment date.");
  } else if (!Number.isInteger(rule.day) || (rule.kind === "weekly" ? rule.day < 0 || rule.day > 6 : rule.day < 1 || rule.day > 31)) {
    throw new Error("Choose a valid payment day.");
  }
}

export function scheduledPayment(rule: PaymentTiming, sent: string, term?: { date: string; label: string }) {
  validateTiming(rule);
  if (!validTrackerDate(sent) || rule.kind === "history") return;
  if (rule.kind === "terms") return term;
  if (rule.kind === "after") return { date: trackerShift(sent, rule.days), label: rule.days + " days after delivery" };
  // Use the first payment run on or after the terms date, strictly after delivery.
  if (term && term.date > sent) sent = trackerShift(term.date, -1);
  if (rule.kind === "weekly") {
    const weekday = new Date(sent + "T12:00:00Z").getUTCDay();
    return { date: trackerShift(sent, (rule.day - weekday + 7) % 7 || 7), label: "Weekly · " + weekdays[rule.day] };
  }
  if (rule.kind === "cycle") {
    const days = (Date.parse(sent) - Date.parse(rule.start)) / 86400000;
    const cycles = Math.max(0, Math.floor(days / rule.days) + 1);
    return { date: trackerShift(rule.start, cycles * rule.days), label: rule.days === 14 ? "Biweekly · " + weekdays[new Date(rule.start).getUTCDay()] : "Every " + rule.days + " days" };
  }
  const [year, month] = sent.split("-").map(Number);
  const inMonth = (m: number) => new Date(Date.UTC(year, m - 1, Math.min(rule.day, new Date(Date.UTC(year, m, 0)).getUTCDate()))).toISOString().slice(0, 10);
  const date = inMonth(month);
  return { date: date > sent ? date : inMonth(month + 1), label: "Monthly on day " + rule.day };
}

export function expectedPayment(i: Invoice, profile: { timing: PaymentTiming; terms: PaymentTerms } | undefined,
  tracked?: { expectedDate?: string; dateConfidence?: string; dateBasis?: string },
  saved?: { identity: string; promised: string; deliveredOn: string; closed: boolean } | null) {
  const current = saved && !saved.closed && saved.identity === invoiceIdentity(i) ? saved : null;
  if (current?.promised) return { date: current.promised, label: "Client promise", confidence: "confirmed" };
  if (tracked?.expectedDate && tracked.dateConfidence !== "estimate" && tracked.dateConfidence !== "client rule")
    return { date: tracked.expectedDate, label: tracked.dateBasis || "Confirmed date", confidence: tracked.dateConfidence || "confirmed" };
  const sent = current?.deliveredOn || (i.sentAt && i.meritDeliveryStatus === "delivered" ? trackerClock(new Date(i.sentAt)).date : "");
  if (profile) {
    const term = termsDate(profile.terms, i.issueDate, i.dueDate, sent);
    const calculated = scheduledPayment(profile.timing, sent || i.issueDate, term);
    if (calculated) {
      const provisional = !sent && profile.timing.kind !== "terms";
      return { date: calculated.date, label: calculated.label + (provisional ? " · provisional" : ""), confidence: "client rule" };
    }
  }
  if (tracked?.expectedDate && tracked.dateConfidence === "estimate")
    return { date: tracked.expectedDate, label: tracked.dateBasis || "History estimate", confidence: "estimate" };
}
