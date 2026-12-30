import { cents, dollars, type EventOf } from "./financeClose";
export type ManualLine = { description: string; amount: number };
export function checkedLines(lines: ManualLine[], total: number) {
  if (
    !Array.isArray(lines) ||
    !lines.length ||
    lines.length > 100 ||
    lines.some(
      (l) =>
        !l ||
        typeof l.description !== "string" ||
        !l.description.trim() ||
        l.description.length > 140 ||
        !Number.isFinite(l.amount) ||
        l.amount <= 0 ||
        dollars(l.amount) !== l.amount,
    ) ||
    lines.reduce((v, l) => v + cents(l.amount), 0) !== cents(total)
  )
    throw Error("Enter positive line amounts adding up to the invoice total.");
  return lines.map((l) => ({
    description: l.description.trim(),
    amount: l.amount,
  }));
}
export function identifyPartner(text: string) {
  const clean = text.toLowerCase();
  if (/\b(kiss?terra)\b/.test(clean)) return "Kissterra";
  if (/\b(sf|smart\s*financial)\b/.test(clean)) return "SmartFinancial";
  if (/lead\s*pier/.test(clean)) return "LeadPier";
  if (/buy[ -]?goods/.test(clean)) return "BuyGoods";
  if (/healthy labs/.test(clean)) return "Healthy Labs";
  if (/suco|suited45/.test(clean)) return "SuCo";
  if (/click[ -]?dealer/.test(clean)) return "ClickDealer";
  if (/llama|cyclopps/.test(clean)) return "Llama | Cyclopps";
  if (/madrivo/.test(clean)) return "Madrivo";
  if (/motive interactive/.test(clean)) return "Motive Interactive";
  if (/\b(acp|hcp|data grande)\b/.test(clean))
    return clean.match(/\b(acp|hcp|data grande)\b/)![0].toUpperCase();
  return text.trim();
}
export function cycleFor(
  partner: string,
  account: string,
): "weekly" | "monthly" {
  const p = identifyPartner(partner);
  return p === "Llama | Cyclopps" ||
    p === "Motive Interactive" ||
    (p === "Madrivo" && /makar/i.test(account)) ||
    (p === "LeadPier" && /olm|dudu/i.test(account)) ||
    (p === "SmartFinancial" && /ishan|olm|sandra/i.test(account))
    ? "monthly"
    : "weekly";
}
export const netEarning = (e: EventOf<"earning">) =>
  dollars(e.leads + e.clicks - e.fee);
export const emailEligible = (company: string) =>
  /^kissterra(?:\s|$)/i.test(company.trim());

// Retain the original ledger key, including on historical invoices. Canonical
// identity is only used for duplicate detection and account discovery.
export function accountIdentity(
  partner: string,
  account: string,
  team: string,
) {
  const clean = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const company = identifyPartner(partner);
  const alias = clean(account);
  const name =
    company === "SmartFinancial" && /^(?:sf )?(?:sandra|olm)$/.test(alias)
      ? "olm"
      : company === "LeadPier" && /^(?:leadpier )?(?:dudu|olm)$/.test(alias)
        ? "olm"
        : alias;
  return JSON.stringify([
    clean(company),
    name,
    clean(team) === "cognitive pixel" ? "cognitive" : clean(team),
  ]);
}
export function activityPartner(offer: string, source: string) {
  const signal = identifyPartner(offer);
  const title = offer.toLowerCase();
  const primary = identifyPartner(source);
  if (["ACP", "HCP"].includes(primary)) {
    const home = /\b(?:hcp|home coverage pro|home insurance)\b/.test(title);
    const auto = /\b(?:acp|auto coverage pro|auto insurance)\b/.test(title);
    if (home !== auto) return home ? "HCP" : "ACP";
    if (auto && home) return "Review offer · " + offer.trim();
  }
  return signal !== offer.trim() ||
    [
      "Kissterra",
      "LeadPier",
      "SmartFinancial",
      "Madrivo",
      "Motive Interactive",
      "ACP",
      "HCP",
      "DATA GRANDE",
      "BuyGoods",
      "Healthy Labs",
      "ClickDealer",
      "Llama | Cyclopps",
      "SuCo",
    ].includes(signal)
    ? signal
    : primary;
}
