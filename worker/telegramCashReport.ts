import { isCashCurrency, revolutBalanceIssue, revolutEntities, revolutLabel } from "../shared/revolutBalances";
import { mercuryEntityLabel } from "../shared/mercuryEntities";
import { isActiveBalanceSource } from "../shared/banks";
import { slashEntityLabel } from "../shared/slashEntities";
import { slashReportDateIfDue } from "./telegramSlashReport";
import type { AccountBalance, FxRate, RevolutEntity } from "../shared/types";
import type { SlashVirtualAccountBalance } from "../shared/slashApi";
import { normalizeFinanceUsername, parseTelegramAuthUsers, type TelegramCopyButton } from "./telegram";
import { parseTelegramCommandUsers } from "./telegramCommandCatalog";

export const cashReportTimezone = "Asia/Beirut";
export const cashReportDeliveryStateKey = "cash-report-delivery";
const maximumMessageLength = 3_800;

export type CashReportAccount = AccountBalance & { syncedAt: string };

export function isCashReportAccount(account: CashReportAccount): boolean {
  return isActiveBalanceSource(account.source)
    && (account.source === "revolut" || account.source === "mercury" || account.source === "flex" && account.flex?.type === "banking")
    && account.status === "live" && isCashCurrency(account.currency);
}

export function isCashReportCryptoAccount(account: CashReportAccount): boolean {
  return account.source === "revolut" && account.status === "live"
    && !isCashCurrency(account.currency);
}

export function cashReportDateIfDue(timestamp: number): string | null {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: cashReportTimezone,
    year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
    hour: "2-digit", hourCycle: "h23"
  }).formatToParts(timestamp);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)!.value;
  if (value("weekday") !== "Mon" || Number(value("hour")) < 7) return null;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function timestampLabel(timestamp: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: cashReportTimezone, day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).format(new Date(timestamp));
}

function amountLabel(value: number, currency: string, fractionDigits = 2): string {
  return `${currency} ${value.toLocaleString("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits
  })}`;
}

export function buildTelegramCashReport(input: {
  accounts: readonly CashReportAccount[];
  slashAccounts: readonly SlashVirtualAccountBalance[];
  rates: readonly FxRate[];
  asOf: string;
  includeRevolut?: boolean;
  capture?:(snapshot:import("../shared/financeClose").EventOf<"treasury">)=>void;
}): string {
  // Slash virtual accounts partition its funds. Never add its parent cash/credit rows again.
  const bankAccounts = input.accounts.filter(isCashReportAccount);
  const cryptoAccounts = input.accounts.filter((account) => isCashReportCryptoAccount(account) && account.balance !== 0);
  const slashAccounts = input.slashAccounts.filter((account) => !account.closedAt);
  if (new Set(slashAccounts.map((account) => account.id)).size !== slashAccounts.length) {
    throw new Error("Slash returned duplicate virtual accounts; cash report could not be totaled");
  }
  const rates = new Map(input.rates.filter((rate) =>
    !rate.stale && Number.isFinite(rate.rateUsd) && rate.rateUsd > 0
  ).map((rate) => [rate.asset.toUpperCase(), rate]));
  const totals = new Map<string, number>();
  const revolutAccounts = input.accounts.filter(account => account.source === "revolut" && account.status === "live");
  if (revolutAccounts.some(row => !row.revolutEntity)) throw new Error("Revolut balance company is unavailable");
  const expectedEntities = input.includeRevolut ? revolutEntities : revolutEntities.filter(entity => revolutAccounts.some(row => row.revolutEntity === entity));
  const missingEntities = expectedEntities.filter(entity => !revolutAccounts.some(row => row.revolutEntity === entity));
  const cryptoBalances = new Map<RevolutEntity, Map<string, number>>();
  const groups = new Map([...expectedEntities.map(revolutLabel), "Slash", "Mercury"].map((name) => [name, new Map<string, number>()]));
  const add = (group: string, currency: string, balance: number) => {
    if (!Number.isFinite(balance)) throw new Error("Invalid bank balance");
    const asset = currency.toUpperCase();
    const balances = groups.get(group) ?? new Map<string, number>();
    balances.set(asset, (balances.get(asset) ?? 0) + balance);
    groups.set(group, balances);
    totals.set(asset, (totals.get(asset) ?? 0) + balance);
  };
  for (const account of bankAccounts) {
    if (account.source === "mercury" && !account.mercuryEntity) throw new Error("Mercury balance company is unavailable; cash report could not be grouped");
    const group = account.source === "mercury" ? `Mercury · ${mercuryEntityLabel(account.mercuryEntity!)}` : account.source === "flex" ? "Flex · Mojo Labs LLC" : revolutLabel(account.revolutEntity!);
    add(group, account.currency, account.balance);
  }
  for (const account of slashAccounts) add(account.slashEntity ? `Slash · ${slashEntityLabel(account.slashEntity)}` : "Slash", account.currency, account.balance);
  for (const account of cryptoAccounts) {
    if (!Number.isFinite(account.balance)) throw new Error("Invalid crypto balance");
    const asset = account.currency.toUpperCase();
    const entity = account.revolutEntity!;
    const balances = cryptoBalances.get(entity) ?? new Map<string, number>();
    balances.set(asset, (balances.get(asset) ?? 0) + account.balance);
    cryptoBalances.set(entity, balances);
  }
  const missing = [...totals].filter(([asset, balance]) => balance !== 0 && asset !== "USD" && !rates.has(asset))
    .map(([asset]) => asset).sort();
  const totalUsd = [...totals].reduce((total, [asset, balance]) =>
    total + balance * (asset === "USD" ? 1 : rates.get(asset)?.rateUsd ?? 0), 0
  );
  const captured:{name:string,usd:number}[]=[];
  const lines = [
    "🏦 Bank balances",
    `${timestampLabel(input.asOf)} · Beirut`,
    "",
    missingEntities.length ? "Bank USD total unavailable — missing Revolut balances" : missing.length === 0 ? `Bank total ≈ ${amountLabel(totalUsd, "USD")}` : "Bank USD total unavailable — missing exchange rates",
    ""
  ];
  for (const entity of expectedEntities) {
    if (!missingEntities.includes(entity) && !groups.get(revolutLabel(entity))!.size) {
      groups.get(revolutLabel(entity))!.set("USD", 0);
    }
  }
  for (const [group, balances] of groups) {
    if (balances.size === 0) {
      if (missingEntities.some(entity => revolutLabel(entity) === group)) lines.push(`${group} — USD total unavailable`, "");
      continue;
    }
    const missingGroupQuote = [...balances].some(([asset, balance]) => balance !== 0 && asset !== "USD" && !rates.has(asset));
    const groupUsd = [...balances].reduce((total, [asset, balance]) =>
      total + balance * (asset === "USD" ? 1 : rates.get(asset)?.rateUsd ?? 0), 0
    );
    captured.push({name:group,usd:Number(groupUsd.toFixed(2))});
    lines.push(missingGroupQuote ? `${group} — USD total unavailable` : `${group} ≈ ${amountLabel(groupUsd, "USD")}`);
    const hasBalance = [...balances.values()].some((balance) => balance !== 0);
    for (const [asset, balance] of [...balances].sort(([a], [b]) => a.localeCompare(b))) {
      if (balance === 0 && hasBalance) continue;
      lines.push(`• ${amountLabel(balance, asset)}`);
    }
    lines.push("");
  }
  lines.push("Bank totals by currency");
  for (const [asset, balance] of [...totals].sort(([a], [b]) => a.localeCompare(b))) {
    if (balance === 0) continue;
    lines.push(`• ${amountLabel(balance, asset)}`);
  }
  if (cryptoBalances.size > 0) {
    lines.push("", "Crypto (separate)");
    for (const [entity, balances] of cryptoBalances) {
      lines.push(revolutLabel(entity));
      for (const [asset, balance] of [...balances].sort(([a], [b]) => a.localeCompare(b))) {
        const quote = rates.get(asset);
        lines.push(`• ${amountLabel(balance, asset, 8)}${quote
          ? ` ≈ ${amountLabel(balance * quote.rateUsd, "USD")}` : " · USD value unavailable"}`);
      }
    }
  }
  for (const entity of expectedEntities) {
    const issue = revolutBalanceIssue(input.accounts, entity, Date.parse(input.asOf));
    if (issue) lines.push(`⚠️ ${issue}`);
  }
  if (missing.length > 0) lines.push(`⚠️ No current USD quote: ${missing.join(", ")}. Native balances shown.`);
  const usedQuotes = [...totals].filter(([asset, balance]) => asset !== "USD" && balance !== 0)
    .flatMap(([asset]) => rates.has(asset) ? [rates.get(asset)!] : []);
  if (usedQuotes.length > 0) {
    const oldestQuote = usedQuotes.map((rate) => rate.asOf).sort()[0];
    lines.push(`FX: ${timestampLabel(oldestQuote)} · Coinbase`);
  }
  const cryptoQuotes = [...cryptoBalances.values()].flatMap(balances => [...balances.keys()]).flatMap((asset) => rates.has(asset) ? [rates.get(asset)!] : []);
  if (cryptoQuotes.length > 0) {
    lines.push(`Crypto quotes: ${timestampLabel(cryptoQuotes.map((rate) => rate.asOf).sort()[0])} · Coinbase`);
  }
  const date=cashReportDateIfDue(Date.parse(input.asOf));
  if(date&&input.capture&&!missingEntities.length&&!missing.length&&captured.length&&!expectedEntities.some(e=>revolutBalanceIssue(input.accounts,e,Date.parse(input.asOf)))){
    const holdings=[...cryptoBalances.values()].flatMap(b=>[...b]);
    const crypto=holdings.length&&holdings.every(([k])=>rates.has(k))?Number(holdings.reduce((s,[k,n])=>s+n*rates.get(k)!.rateUsd,0).toFixed(2)):null;
    input.capture({kind:"treasury",date,at:input.asOf,accounts:captured,crypto,quotes:[...rates.values()].map(q=>({asset:q.asset,rate:q.rateUsd,at:q.asOf})),note:"Monday bank report · Beirut"});
  }
  return lines.join("\n");
}

export function cashReportCopyButton(message: string): TelegramCopyButton | undefined {
  const totals = new Map<string, number | null>();
  for (const line of message.split("\n")) {
    const match = /^(Revolut · (?:DN|LMD)|Slash|Mercury)(?: · [^\n]+)? ≈ USD (-?[\d,]+\.\d{2})$/u.exec(line);
    if (match && totals.get(match[1]) !== null) totals.set(match[1], (totals.get(match[1]) ?? 0) + Number(match[2].replaceAll(",", "")));
    const unavailable = /^(Revolut · (?:DN|LMD)|Slash|Mercury)(?: · [^\n]+)? — USD total unavailable$/u.exec(line);
    if (unavailable) totals.set(unavailable[1], null);
  }
  const text = [...totals].map(([name, total]) => total === null ? `${name} — USD total unavailable` : `${name} ≈ ${amountLabel(total, "USD")}`).join("\n");
  return text && text.length <= 256 ? { label: "Copy bank totals", text } : undefined;
}

export function splitCashReport(message: string): string[] {
  const parts: string[] = [];
  let part = "";
  for (const line of message.split("\n")) {
    if (line.length > maximumMessageLength) throw new Error("Cash report line exceeds Telegram's message limit");
    if (part && part.length + line.length + 1 > maximumMessageLength) {
      parts.push(part.trimEnd());
      part = "";
    }
    part += `${part ? "\n" : ""}${line}`;
  }
  if (part.trim()) parts.push(part.trimEnd());
  return parts.length > 1 ? parts.map((text, index) => `🏦 ${index + 1}/${parts.length}\n${text}`) : parts;
}

export type CashReportKind = "weekly-cash" | "daily-slash" | "daily-slash-cashback" | "daily-slash-rejected-cards" | "daily-flex-cashback";
type CashReportRecipientEnv = Pick<WorkerEnv, "TELEGRAM_AUTH_USERS_JSON" | "TELEGRAM_CASH_REPORT_RECIPIENTS" | "TELEGRAM_SLASH_REPORT_RECIPIENTS" | "TELEGRAM_SLASH_CASHBACK_REPORT_RECIPIENTS" | "TELEGRAM_SLASH_REJECTED_CARDS_REPORT_RECIPIENTS" | "FLEX_CARD_ALERT_RECIPIENTS">;

const reportSettings = {
  "daily-flex-cashback": { recipients: "FLEX_CARD_ALERT_RECIPIENTS", statePrefix: "telegram-flex-cashback-report", dateIfDue: slashReportDateIfDue },
  "weekly-cash": { recipients: "TELEGRAM_CASH_REPORT_RECIPIENTS", statePrefix: "telegram-cash-report", dateIfDue: cashReportDateIfDue },
  "daily-slash": { recipients: "TELEGRAM_SLASH_REPORT_RECIPIENTS", statePrefix: "telegram-slash-report", dateIfDue: slashReportDateIfDue },
  "daily-slash-cashback": { recipients: "TELEGRAM_SLASH_CASHBACK_REPORT_RECIPIENTS", statePrefix: "telegram-slash-cashback-report", dateIfDue: slashReportDateIfDue },
  "daily-slash-rejected-cards": { recipients: "TELEGRAM_SLASH_REJECTED_CARDS_REPORT_RECIPIENTS", statePrefix: "telegram-slash-rejected-cards-report", dateIfDue: slashReportDateIfDue }
} as const;

function cashReportSettings(kind: CashReportKind) {
  if (!Object.hasOwn(reportSettings, kind)) throw new Error("Invalid cash report kind");
  return reportSettings[kind];
}

function cashReportRecipientNames(env: CashReportRecipientEnv, kind: CashReportKind): string[] {
  const field = cashReportSettings(kind).recipients;
  return parseTelegramCommandUsers(env[field], field);
}

export function cashReportRecipient(env: CashReportRecipientEnv, name: string, kind: CashReportKind) {
  const names = cashReportRecipientNames(env, kind);
  const normalized = normalizeFinanceUsername(name);
  const users = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON);
  const user = users?.find((candidate) => candidate.normalizedUsername === normalized);
  if (!user || !names.some((candidate) => normalizeFinanceUsername(candidate) === normalized)) {
    const report = kind === "weekly-cash" ? "Cash" : kind === "daily-flex-cashback" ? "Flex" : "Slash";
    throw new Error(`${report} report access is not authorized for ${name}`);
  }
  return user;
}

export interface CashReportDeliveryState {
  date: string;
  parts: string[];
  nextPart: number;
}

export function cashReportDelivered(state: CashReportDeliveryState | undefined, date: string): boolean {
  return Boolean(state && (state.date > date || (state.date === date && state.nextPart === state.parts.length)));
}

export async function deliverCashReportParts(
  storage: Pick<DurableObjectStorage, "get" | "put">,
  date: string,
  message: string,
  send: (part: string, index: number, parts: readonly string[]) => Promise<void>
): Promise<boolean> {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date) || !message.trim()) throw new Error("Invalid cash report delivery");
  let state = await storage.get<CashReportDeliveryState>(cashReportDeliveryStateKey);
  if (cashReportDelivered(state, date)) return false;
  if (!state || state.date !== date) {
    state = { date, parts: splitCashReport(message), nextPart: 0 };
    await storage.put(cashReportDeliveryStateKey, state);
  }
  while (state.nextPart < state.parts.length) {
    await send(state.parts[state.nextPart], state.nextPart, state.parts);
    state = { ...state, nextPart: state.nextPart + 1 };
    await storage.put(cashReportDeliveryStateKey, state);
  }
  return true;
}

export async function sendTelegramCashReportIfDue(
  env: CashReportRecipientEnv & Pick<WorkerEnv, "TELEGRAM_OTP_STATE">,
  scheduledTime: number,
  buildReport: () => Promise<string>,
  kind: CashReportKind = "weekly-cash"
): Promise<number> {
  const settings = cashReportSettings(kind);
  const date = settings.dateIfDue(scheduledTime);
  if (!date) return 0;
  const names = cashReportRecipientNames(env, kind);
  let report: Promise<string> | undefined;
  const results = await Promise.allSettled(names.map(async (name) => {
    const recipient = cashReportRecipient(env, name, kind);
    const state = env.TELEGRAM_OTP_STATE.getByName(`${settings.statePrefix}:${recipient.normalizedUsername}`);
    if (await state.isCashReportDelivered(date)) return false;
    report ??= buildReport();
    const sent = await state.deliverCashReport(date, recipient.username, await report, kind);
    if (sent) console.log(JSON.stringify({ event: "telegram_cash_report_sent", recipient: recipient.username, date, kind }));
    return sent;
  }));
  const failures = results.flatMap((result, index) => {
    if (result.status === "fulfilled") return [];
    console.error(JSON.stringify({
      event: "telegram_cash_report_recipient_failed", recipient: names[index], date, kind,
      error: result.reason instanceof Error ? result.reason.message : "Cash report failed"
    }));
    return [result.reason];
  });
  if (failures.length > 0) throw new AggregateError(failures, "Cash report delivery failed; unfinished recipients will retry");
  return results.filter((result) => result.status === "fulfilled" && result.value).length;
}
