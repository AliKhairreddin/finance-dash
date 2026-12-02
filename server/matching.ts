import type {
  Provider,
  ProviderType,
  Team,
  Transaction,
  TransactionCategory,
  TransactionCategoryRule,
  WiseCardHolderTeamAssignment
} from "../shared/types";
import {
  atlanticOceanTeamId,
  atlanticOceanTeamName,
  canonicalCreatedAt,
  canonicalTeamId,
  canonicalTeamName,
  sanjinTeamId,
  benTeamId,
  cognitiveTeamId,
  ishanTeamId,
  aminTeamId,
  wagnerTeamId,
  wagnerTeamName
} from "../shared/business";
import {
  initialTransactionCategories,
  isGenericTransactionCategoryAlias,
  isRequiredTransactionCategory,
  transactionBusinessCategory
} from "../shared/categories";
import { isSlashDailyCardPayment } from "../shared/transactionPresentation";
import { wiseMovementClassification } from "../shared/wiseCategorization";

export const semanticMatchThreshold = 0.86;
const maximumProviderAliasCount = 128;
const canonicalMerchantTokens = new Map([
  ["facebk", "facebook"],
  ["facebookad", "facebook"]
]);

type ProviderDraft = Omit<Provider, "source" | "createdAt">;
type PersistedProviderShape = Omit<Provider, "type" | "tags"> & {
  type: ProviderType | "partner" | "provider" | "platform" | "internal" | string;
  tags?: string[];
  category?: string;
};

const canonicalProviderDrafts: ProviderDraft[] = [
  {
    id: "provider-ad-account-p2w",
    name: "P2W",
    type: "supplier",
    tags: ["Ad account provider"],
    aliases: ["p2w", "point to web", "point2web", "point 2 web"]
  },
  {
    id: "provider-ad-account-rezono",
    name: "Rezono",
    type: "supplier",
    tags: ["Ad account provider"],
    aliases: ["rezono", "rezono ads", "rezono account"]
  },
  {
    id: "provider-ad-account-position2",
    name: "Position2",
    type: "supplier",
    tags: ["Ad account provider"],
    aliases: ["position2", "position 2", "position two"]
  },
  {
    id: "platform-meta-facebook-ads",
    name: "Meta / Facebook Ads",
    type: "supplier",
    tags: ["Ad platform"],
    aliases: ["facebook", "facebook ads", "facebk", "meta ads", "meta platforms", "fb ads", "fb me ads", "facebook direct"]
  },
  {
    id: "platform-tiktok-ads",
    name: "TikTok Ads",
    type: "supplier",
    tags: ["Ad platform"],
    aliases: ["tiktok", "tik tok", "tiktok ads", "bytedance", "tt ads"]
  },
  {
    id: "platform-bigo-ads",
    name: "Bigo Ads",
    type: "supplier",
    tags: ["Ad platform"],
    aliases: ["bigo", "bigo ads", "bigo live"]
  },
  {
    id: "platform-snapchat-ads",
    name: "Snapchat Ads",
    type: "supplier",
    tags: ["Ad platform"],
    aliases: ["snapchat", "snap ads", "snap inc", "snap ads manager"]
  },
  {
    id: "platform-google-youtube-ads",
    name: "Google / YouTube Ads",
    type: "supplier",
    tags: ["Ad platform"],
    aliases: ["google ads", "youtube ads", "adwords", "google payment center", "google mojo", "google ads manager"]
  },
  {
    id: "subscription-cursor",
    name: "Cursor",
    type: "supplier",
    tags: ["Subscription"],
    aliases: ["cursor", "cursor ai", "anysphere"]
  },
  {
    id: "subscription-namecheap",
    name: "Namecheap",
    type: "supplier",
    tags: ["Subscription"],
    aliases: ["namecheap", "name cheap"]
  },
  {
    id: "subscription-cloudflare",
    name: "Cloudflare",
    type: "supplier",
    tags: ["Subscription", "Cloud and hosting"],
    aliases: ["cloudflare"]
  },
  {
    id: "subscription-openai",
    name: "OpenAI",
    type: "supplier",
    tags: ["Subscription", "AI tools"],
    aliases: ["openai", "chatgpt", "chat gpt"]
  },
  {
    id: "subscription-github",
    name: "GitHub",
    type: "supplier",
    tags: ["Subscription", "Developer tools"],
    aliases: ["github", "git hub"]
  },
  {
    id: "subscription-vercel",
    name: "Vercel",
    type: "supplier",
    tags: ["Subscription", "Cloud and hosting"],
    aliases: ["vercel"]
  },
  {
    id: "internal-wise-fees",
    name: "Wise Fees",
    type: "supplier",
    tags: ["Bank fees", "Internal"],
    aliases: ["wise fee", "wise fees", "transfer fee"]
  },
];

export const canonicalProviders: Provider[] = canonicalProviderDrafts.map((provider) => ({
  ...provider,
  source: "manual",
  createdAt: canonicalCreatedAt
}));

export const canonicalTeams: Team[] = [
  {
    id: cognitiveTeamId,
    name: "Cognitive Pixel",
    createdAt: canonicalCreatedAt
  },
  {
    id: sanjinTeamId,
    name: "Sanjin",
    createdAt: canonicalCreatedAt
  },
  {
    id: benTeamId,
    name: "Ben",
    createdAt: canonicalCreatedAt
  },
  {
    id: ishanTeamId,
    name: "Ishan",
    createdAt: canonicalCreatedAt
  },
  {
    id: aminTeamId,
    name: "Amin",
    createdAt: canonicalCreatedAt
  },
  {
    id: wagnerTeamId,
    name: wagnerTeamName,
    createdAt: canonicalCreatedAt
  },
  {
    id: atlanticOceanTeamId,
    name: atlanticOceanTeamName,
    createdAt: canonicalCreatedAt
  }
];

const categoryRules: Array<{ category: string; phrases: string[]; direction?: Transaction["direction"] }> = [
  {
    category: "Media buying direct",
    direction: "in",
    phrases: ["invoice payment", "customer payment", "client payment", "media buying direct", "direct media buying"]
  },
  {
    category: "Partner network revenue",
    direction: "in",
    phrases: ["payout", "settlement", "hasoffers", "tune revenue", "partner revenue", "kissterra", "lead economy"]
  },
  {
    category: "Affiliate team revenue",
    direction: "in",
    phrases: ["affiliate revenue", "affiliate payout", "affiliate earnings", "wagner revenue", "wgnr revenue"]
  },
  {
    category: "Refunds and chargebacks",
    phrases: ["refund", "chargeback", "reversal", "returned payment", "dispute"]
  },
  {
    category: "Capital movement",
    phrases: ["capital injection", "shareholder", "owner contribution", "investment", "loan proceeds", "loan repayment"]
  },
  {
    category: "Ad account funding",
    direction: "out",
    phrases: ["top up", "topup", "balance funding", "ad account funding", "account funding", "prepay", "prepaid media"]
  },
  {
    category: "Ad spend",
    direction: "out",
    phrases: ["ads", "advertising", "campaign", "media buying", "ad manager", "business manager"]
  },
  {
    category: "Affiliate payout",
    direction: "out",
    phrases: ["affiliate payout", "affiliate payment", "wagner payout", "wagner payment", "wgnr payout", "wgnr payment"]
  },
  {
    category: "Creative production",
    direction: "out",
    phrases: ["creative", "creative production", "video editor", "designer", "ugc"]
  },
  {
    category: "Software",
    direction: "out",
    phrases: ["subscription", "software", "saas", "cursor", "namecheap", "openai", "github", "cloudflare", "vercel", "notion", "slack", "zoom"]
  },
  {
    category: "Cloud and hosting",
    direction: "out",
    phrases: ["aws", "amazon web services", "google cloud", "digitalocean", "netlify", "hosting", "server", "domain", "dns"]
  },
  {
    category: "Tracking and analytics",
    direction: "out",
    phrases: ["voluum", "redtrack", "keitaro", "tracking", "analytics", "attribution", "postback"]
  },
  {
    category: "Food and meals",
    direction: "out",
    phrases: ["restaurant", "cafe", "coffee", "lunch", "dinner", "meal", "deliveroo", "uber eats", "doordash", "talabat", "careem food"]
  },
  {
    category: "Travel",
    direction: "out",
    phrases: ["flight", "airline", "hotel", "airbnb", "booking com", "uber", "lyft", "careem", "taxi", "train", "parking", "fuel", "emirates", "etihad"]
  },
  {
    category: "Salary and payroll",
    direction: "out",
    phrases: ["salary", "payroll", "wages", "deel", "remote com", "gusto", "papaya", "employee payment"]
  },
  {
    category: "Contractors and freelancers",
    direction: "out",
    phrases: ["contractor", "freelancer", "upwork", "fiverr", "consultant", "consulting"]
  },
  {
    category: "Taxes and government",
    direction: "out",
    phrases: ["tax", "vat", "hmrc", "irs", "government", "customs", "ministry"]
  },
  {
    category: "Office and rent",
    direction: "out",
    phrases: ["rent", "office", "coworking", "wework", "workspace"]
  },
  {
    category: "Payment processing",
    phrases: ["stripe", "paypal", "payoneer", "payment processor", "processing fee"]
  },
  {
    category: "Bank fees",
    direction: "out",
    phrases: ["fee", "fees", "charge", "commission", "swift", "wire fee", "transfer fee"]
  },
  {
    category: "Legal and accounting",
    direction: "out",
    phrases: ["legal", "lawyer", "accountant", "accounting", "bookkeeping", "quickbooks", "xero"]
  },
  {
    category: "Recruiting",
    direction: "out",
    phrases: ["recruiting", "recruitment", "linkedin jobs", "indeed", "job post"]
  },
  {
    category: "Education and training",
    direction: "out",
    phrases: ["course", "training", "workshop", "conference", "webinar", "certification"]
  },
  {
    category: "Marketing tools",
    direction: "out",
    phrases: ["semrush", "ahrefs", "hubspot", "mailchimp", "apollo", "outreach", "crm"]
  },
  {
    category: "Telecom and internet",
    direction: "out",
    phrases: ["phone", "mobile", "internet", "telecom", "du telecom", "etisalat"]
  },
  {
    category: "Equipment",
    direction: "out",
    phrases: ["apple", "dell", "lenovo", "hardware", "laptop", "monitor", "equipment"]
  },
  {
    category: "Insurance",
    direction: "out",
    phrases: ["insurance", "policy premium"]
  },
  {
    category: "Utilities",
    direction: "out",
    phrases: ["electric", "electricity", "water bill", "utility", "utilities"]
  },
  {
    category: "Security and compliance",
    direction: "out",
    phrases: ["security", "compliance", "kyc", "soc 2", "password manager", "1password"]
  },
  {
    category: "Shipping and postage",
    direction: "out",
    phrases: ["shipping", "postage", "courier", "dhl", "fedex", "ups"]
  },
  {
    category: "Internal transfer",
    phrases: ["own account", "internal transfer", "balance transfer", "between accounts"]
  }
];

function categoryRuleId(category: string, direction: Transaction["direction"]): string {
  return `category-rule-${direction}-${normalizeName(category).replace(/\s+/g, "-")}`;
}

export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function canonicalTransactionText(value: string): string {
  return normalizeName(value)
    .split(" ")
    .map((token) => canonicalMerchantTokens.get(token) ?? token)
    .join(" ");
}

export function normalizeCardHolderName(value: string): string {
  return normalizeName(value);
}

export function transactionMerchantKey(transaction: Pick<Transaction, "merchantName">): string {
  return normalizeName(transaction.merchantName ?? "").replace(/\s+/g, "");
}

export function transactionsShareMerchant(
  left: Pick<Transaction, "direction" | "merchantName">,
  right: Pick<Transaction, "direction" | "merchantName">
): boolean {
  const leftKey = transactionMerchantKey(left);
  return Boolean(leftKey) && left.direction === right.direction && leftKey === transactionMerchantKey(right);
}

export function transactionAiGroupKey(
  transaction: Pick<Transaction, "direction" | "counterparty" | "description" | "rawName">
): string {
  const genericTokens = new Set(["wise", "revolut", "slash", "amex", "mercury", "flex", "ach", "bank", "card", "credit", "debit", "merchant", "payment", "pos", "purchase", "sepa", "transaction", "transfer", "unknown", "wire"]);
  const counterpartyTokens = canonicalTransactionText(transaction.counterparty)
    .split(" ")
    .filter((token) => {
      if (!token || /^\d+$/.test(token)) return false;
      return !isVolatileBankReferenceToken(token);
    });
  const meaningfulCounterparty = counterpartyTokens.some((token) => token.length >= 3 && !genericTokens.has(token));
  const basis = meaningfulCounterparty
    ? counterpartyTokens.filter((token) => !genericTokens.has(token)).join(" ")
    : normalizeName(`${transaction.counterparty} ${transaction.rawName} ${transaction.description}`);
  return `${transaction.direction}:${basis}`;
}

export function mergeWiseCardHolderTeamAssignments(assignments: WiseCardHolderTeamAssignment[]): WiseCardHolderTeamAssignment[] {
  const byName = new Map<string, WiseCardHolderTeamAssignment>();
  for (const assignment of assignments) {
    const cardHolderName = assignment.cardHolderName.trim().replace(/\s+/g, " ");
    const normalizedName = normalizeCardHolderName(cardHolderName);
    if (!normalizedName) continue;
    byName.set(normalizedName, {
      cardHolderName,
      teamId: canonicalTeamId(assignment.teamId),
      updatedAt: assignment.updatedAt
    });
  }
  return [...byName.values()].sort((left, right) => left.cardHolderName.localeCompare(right.cardHolderName));
}

function compactSignature(value: string): string {
  return normalizeName(value)
    .replace(/\b(?:usd|eur|gbp|aed|cad|aud|sgd|sek|nok|dkk|chf|jpy)\b/g, " ")
    .replace(/\b\d+(?:\s+\d+)*\b/g, " ")
    .replace(/\b(?:card|transaction|payment|transfer|reference|ref|id|invoice|issued|by|from|to|the|a|an)\b/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function uniqueAliases(values: string[]): string[] {
  const seen = new Set<string>();
  const aliases: string[] = [];
  for (const value of values) {
    const alias = value.trim().replace(/\s+/g, " ");
    const normalized = normalizeName(alias);
    if (!alias || !normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    aliases.push(alias);
  }
  return aliases;
}

function isVolatileBankReferenceToken(token: string): boolean {
  const digitCount = [...token].filter((character) => /\d/.test(character)).length;
  return token.length >= 8 && digitCount >= 2 && /[a-z]/.test(token);
}

function stableProviderAliases(values: string[]): string[] {
  return uniqueAliases(values)
    .filter((alias) => !normalizeName(alias).split(" ").some(isVolatileBankReferenceToken))
    .slice(0, maximumProviderAliasCount);
}

export function uniqueProviderTags(values: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const value of values) {
    const tag = value.trim().replace(/\s+/g, " ");
    const normalized = normalizeName(tag);
    if (!tag || !normalized || normalized === "uncategorized" || seen.has(normalized)) continue;
    seen.add(normalized);
    tags.push(tag);
  }
  return tags;
}

function legacyRelationshipTag(type: string): string | undefined {
  if (type === "partner") return "Partner";
  if (type === "platform") return "Platform";
  if (type === "internal") return "Internal";
  return undefined;
}

function inferProviderType(provider: PersistedProviderShape): ProviderType {
  if (provider.type === "client" || provider.type === "supplier") return provider.type;
  if (provider.type === "partner") return "client";
  if (provider.meritCustomerId && !provider.meritSupplierId) return "client";

  const text = normalizeName([provider.name, provider.category ?? "", ...(provider.tags ?? [])].join(" "));
  if (/\b(client|customer|revenue|affiliate|partner)\b/.test(text)) return "client";
  return "supplier";
}

function normalizeProvider(provider: Provider): Provider {
  const persisted = provider as PersistedProviderShape;
  const legacyTag = legacyRelationshipTag(String(persisted.type));
  return {
    ...provider,
    type: inferProviderType(persisted),
    tags: uniqueProviderTags([...(persisted.tags ?? []), persisted.category ?? "", legacyTag ?? ""]),
    aliases: stableProviderAliases(provider.aliases)
  };
}

export function mergeProviderDirectory(providers: Provider[]): Provider[] {
  const next = providers.map(normalizeProvider);

  return next.sort((left, right) => {
    const categoryOrder = providerCategoryOrder(left) - providerCategoryOrder(right);
    return categoryOrder || left.name.localeCompare(right.name);
  });
}

export function mergeTeamDirectory(teams: Team[]): Team[] {
  const byId = new Map<string, Team>();
  for (const team of teams) {
    const normalizedTeam = {
      ...team,
      id: canonicalTeamId(team.id),
      name: canonicalTeamName(team.name)
    };
    const normalizedName = normalizeName(normalizedTeam.name);
    if (
      normalizedTeam.id === "team-distribution" ||
      normalizedName === "distribution" ||
      normalizedTeam.id === "team-amin-sanjin" ||
      normalizedName === "amin sanjin" ||
      normalizedTeam.id === "team-acp" ||
      normalizedName === "acp"
    ) continue;
    if (!byId.has(normalizedTeam.id)) {
      byId.set(normalizedTeam.id, normalizedTeam);
    }
  }
  const next = [...byId.values()];
  for (const canonical of canonicalTeams) {
    if (next.some((team) => team.id === canonical.id || normalizeName(team.name) === normalizeName(canonical.name))) continue;
    next.push(canonical);
  }
  return next.sort((left, right) => {
    if (left.id === cognitiveTeamId) return -1;
    if (right.id === cognitiveTeamId) return 1;
    return left.name.localeCompare(right.name);
  });
}

function providerCategoryOrder(provider: Provider): number {
  const tags = new Set(provider.tags.map(normalizeName));
  if (tags.has("ad account provider")) return 0;
  if (tags.has("ad platform")) return 1;
  if (tags.has("subscription")) return 2;
  if (provider.type === "client") return 3;
  if (tags.has("internal")) return 5;
  return 4;
}

export function providerTypeForTransactionDirection(direction: Transaction["direction"]): ProviderType {
  return direction === "in" ? "client" : "supplier";
}

export function providerMatchesTransactionDirection(transaction: Pick<Transaction, "direction">, provider: Pick<Provider, "type">): boolean {
  return provider.type === providerTypeForTransactionDirection(transaction.direction);
}

function transactionHaystack(transaction: Transaction): string {
  return canonicalTransactionText([transaction.rawName, transaction.counterparty, transaction.description].join(" "));
}

function hasPhrase(haystack: string, phrase: string): boolean {
  const normalized = normalizeName(phrase);
  return Boolean(normalized) && new RegExp(`(^| )${normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($| )`).test(haystack);
}

function hardTypedReason(transaction: Transaction, provider: Provider): string | undefined {
  const haystack = transactionHaystack(transaction);
  const providerName = normalizeName(provider.name);

  if (providerName === "p2w" && ["p2w", "point to web", "point2web", "point 2 web"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Ad account provider: P2W";
  }
  if (providerName === "rezono" && ["rezono", "rezono ads"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Ad account provider: Rezono";
  }
  if (providerName === "position2" && ["position2", "position 2", "position two"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Ad account provider: Position2";
  }
  if (
    providerName === "meta facebook ads" &&
    ["facebook", "facebook ads", "facebk", "fb me ads", "fb ads", "meta ads", "meta platforms"].some((phrase) => hasPhrase(haystack, phrase))
  ) {
    return "Ad platform: Meta / Facebook";
  }
  if (
    providerName === "tiktok ads" &&
    ["tiktok", "tik tok", "tiktok ads", "bytedance", "tt ads"].some((phrase) => hasPhrase(haystack, phrase))
  ) {
    return "Ad platform: TikTok";
  }
  if (providerName === "bigo ads" && ["bigo", "bigo ads", "bigo live"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Ad platform: Bigo";
  }
  if (
    providerName === "snapchat ads" &&
    ["snapchat", "snap ads", "snap inc", "snap ads manager"].some((phrase) => hasPhrase(haystack, phrase))
  ) {
    return "Ad platform: Snapchat";
  }
  if (
    providerName === "google youtube ads" &&
    ["youtube ads", "google ads", "adwords", "google payment center", "google mojo", "google ads manager"].some((phrase) =>
      hasPhrase(haystack, phrase)
    )
  ) {
    return "Ad platform: Google / YouTube";
  }
  if (providerName === "cursor" && ["cursor", "cursor ai", "anysphere"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Subscription: Cursor";
  }
  if (providerName === "namecheap" && ["namecheap", "name cheap"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Subscription: Namecheap";
  }
  if (providerName === "cloudflare" && hasPhrase(haystack, "cloudflare")) {
    return "Subscription: Cloudflare";
  }
  if (providerName === "openai" && ["openai", "chatgpt", "chat gpt"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Subscription: OpenAI";
  }
  if (providerName === "github" && ["github", "git hub"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Subscription: GitHub";
  }
  if (providerName === "vercel" && hasPhrase(haystack, "vercel")) {
    return "Subscription: Vercel";
  }
  if (providerName === "wise fees" && ["wise fee", "wise fees", "transfer fee"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Bank fee: Wise";
  }
  if (providerName === "kissterra" && ["kissterra", "kisterra"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Revenue partner: Kissterra";
  }
  if (providerName === "lead economy" && ["lead economy", "leadeconomy"].some((phrase) => hasPhrase(haystack, phrase))) {
    return "Revenue partner: Lead Economy";
  }

  return undefined;
}

function flexAdPurchaseMerchant(transaction: Transaction): string | undefined {
  if (transaction.source !== "flex" || transaction.flex?.type !== "card-purchase"
    || transaction.direction !== "out" || transaction.status === "voided") return undefined;
  const merchant = transaction.counterparty.trim();
  if (/^tiktok(?: ads)?$/i.test(merchant)) return "TikTok Ads";
  if (/^(?:facebk|facebookad)\s*\*\s*[a-z0-9]+$/i.test(merchant)) return "Meta / Facebook Ads";
  if (/^nb ads\s*\*\s*ads cost on ne(?:wsbreak)?$/i.test(merchant)) return "NewsBreak Ads";
  return undefined;
}

function businessCategory(transaction: Transaction): { category: string; reason: string } | undefined {
  // A fee annotation describes a component, not the purpose of the payment.
  const haystack = transactionHaystack({
    ...transaction,
    description: transaction.description.replace(/\s*\(fee:[^)]*\)/gi, "")
  });
  for (const rule of categoryRules) {
    if (rule.direction && rule.direction !== transaction.direction) continue;
    if (rule.phrases.some((phrase) => hasPhrase(haystack, phrase))) {
      return { category: rule.category, reason: `Category rule: ${rule.category}` };
    }
  }
  return undefined;
}

function learnedCategory(
  transaction: Transaction,
  rules: TransactionCategoryRule[]
): { category: string; reason: string; confidence: number } | undefined {
  const haystack = transactionHaystack(transaction);
  const txTokens = new Set(haystack.split(" ").filter((token) => token.length > 1));
  const ranked = rules
    .filter((rule) => !rule.direction || rule.direction === transaction.direction)
    .flatMap((rule) =>
      rule.aliases
        .map((alias) => normalizeName(alias))
        .filter((alias) => Boolean(alias) && !isGenericTransactionCategoryAlias(alias))
        .map((alias) => {
          if (haystack === alias) return { rule, alias, confidence: 0.99 };
          if (alias.split(" ").length === 1 && txTokens.has(alias)) return { rule, alias, confidence: Math.min(0.94, 0.76 + alias.length / 80) };
          if (alias.split(" ").length > 1 && haystack.includes(alias)) return { rule, alias, confidence: Math.min(0.97, 0.7 + alias.length / 60) };
          return { rule, alias, confidence: 0 };
        })
    )
    .filter((candidate) => candidate.confidence >= 0.72)
    .sort((left, right) => right.confidence - left.confidence);

  const best = ranked[0];
  return best
    ? {
        category: best.rule.category,
        reason: `Saved category alias: ${best.alias}`,
        confidence: best.confidence
      }
    : undefined;
}

export function scoreProvider(transaction: Transaction, provider: Provider): { confidence: number; reason: string } {
  const hardReason = hardTypedReason(transaction, provider);
  if (hardReason) {
    return { confidence: 0.99, reason: hardReason };
  }

  const haystack = transactionHaystack(transaction);
  const aliases = [provider.name, ...provider.aliases].map(normalizeName).filter(Boolean);
  const txTokens = new Set(haystack.split(" ").filter((token) => token.length > 1));

  for (const alias of aliases) {
    if (!alias) continue;
    if (haystack === alias) {
      return { confidence: 0.99, reason: `Exact alias: ${alias}` };
    }
    if (alias.split(" ").length === 1 && txTokens.has(alias)) {
      return { confidence: Math.min(0.9, 0.7 + alias.length / 80), reason: `Known alias: ${alias}` };
    }
    if (alias.split(" ").length > 1 && haystack.includes(alias)) {
      return { confidence: Math.min(0.95, 0.62 + alias.length / 60), reason: `Contains alias: ${alias}` };
    }
  }

  const providerTokens = new Set(normalizeName(provider.name).split(" ").filter((token) => token.length > 2));
  const overlap = [...providerTokens].filter((token) => txTokens.has(token));
  if (providerTokens.size > 0 && overlap.length > 0) {
    return {
      confidence: Math.min(0.78, overlap.length / providerTokens.size),
      reason: `Name token overlap: ${overlap.join(", ")}`
    };
  }

  return { confidence: 0, reason: "No alias match" };
}

export function aiProviderDirectoryForTransactions(
  transactions: Transaction[],
  providers: Provider[]
): Provider[] {
  const selected = new Map<string, Provider>();
  const providersById = new Map(providers.map((provider) => [provider.id, provider]));
  for (const transaction of transactions) {
    if (transaction.matchedProviderId) {
      const matched = providersById.get(transaction.matchedProviderId);
      if (matched) selected.set(matched.id, matched);
    }
    providers
      .filter((provider) => providerMatchesTransactionDirection(transaction, provider))
      .map((provider) => ({ provider, confidence: scoreProvider(transaction, provider).confidence }))
      .filter((candidate) => candidate.confidence > 0)
      .sort((left, right) => right.confidence - left.confidence)
      .slice(0, 3)
      .forEach(({ provider }) => selected.set(provider.id, provider));
  }
  return [...selected.values()];
}

export function enrichTransactions(
  transactions: Transaction[],
  providers: Provider[],
  categoryMemory: TransactionCategoryRule[] = []
): Transaction[] {
  return transactions.map((transaction) => {
    if (transaction.source === "mercury" && transaction.categorySource === "rule"
      && transaction.classificationComplete && ["Internal transfer", "Intercompany transfer"].includes(transaction.category)) return transaction;
    const wiseClassification = wiseMovementClassification(transaction);
    if (wiseClassification) return { ...transaction, ...wiseClassification };
    if (isSlashDailyCardPayment(transaction)) {
      const merchantName = "Slash card payment";
      return {
        ...transaction,
        category: "Internal transfer",
        merchantName,
        merchantKey: transactionMerchantKey({ merchantName }),
        classificationComplete: true,
        categorySource: "rule",
        categoryConfidence: 1,
        categoryReason: "Slash daily card payment",
        matchedProviderId: undefined,
        companyMatchSource: undefined,
        companyConfidence: undefined,
        companyMatchReason: undefined,
        confidence: 1,
        matchReason: "Slash daily card payment"
      };
    }

    const learned = learnedCategory(transaction, categoryMemory);
    const ruleCategory = transaction.categorySource === "manual"
      ? undefined
      : learned ?? businessCategory(transaction);
    const existingCategory = transactionBusinessCategory(transaction.category);
    const categoryConfidence = learned ? learned.confidence : 0.74;

    if (transaction.matchedProviderId) {
      return {
        ...transaction,
        category: ruleCategory?.category ?? existingCategory,
        ...(ruleCategory
          ? {
              categorySource: "rule" as const,
              categoryConfidence,
              categoryReason: ruleCategory.reason
            }
          : {}),
        companyConfidence: transaction.companyConfidence ?? transaction.confidence ?? 1,
        companyMatchReason: transaction.companyMatchReason ?? transaction.matchReason ?? "Manual company match",
        confidence: transaction.companyConfidence ?? transaction.confidence ?? 1,
        matchReason: transaction.companyMatchReason ?? transaction.matchReason ?? "Manual company match"
      };
    }

    const ranked = providers
      .filter((provider) => providerMatchesTransactionDirection(transaction, provider))
      .map((provider) => ({ provider, ...scoreProvider(transaction, provider) }))
      .filter((candidate) => candidate.confidence >= 0.45)
      .sort((a, b) => b.confidence - a.confidence);

    const best = ranked[0];
    if (!best) {
      if (ruleCategory) {
        return {
          ...transaction,
          category: ruleCategory.category,
          categorySource: "rule",
          categoryConfidence,
          categoryReason: ruleCategory.reason,
          confidence: categoryConfidence,
          matchReason: ruleCategory.reason
        };
      }
      return { ...transaction, category: existingCategory, confidence: 0, matchReason: "Needs review" };
    }

    return {
      ...transaction,
      matchedProviderId: best.confidence >= semanticMatchThreshold ? best.provider.id : undefined,
      category: ruleCategory?.category ?? existingCategory,
      ...(ruleCategory
        ? {
            categorySource: "rule" as const,
            categoryConfidence,
            categoryReason: ruleCategory.reason
          }
        : {}),
      ...(best.confidence >= semanticMatchThreshold
        ? {
            companyMatchSource: "rule" as const,
            companyConfidence: best.confidence,
            companyMatchReason: best.reason
          }
        : {}),
      confidence: best.confidence >= semanticMatchThreshold ? best.confidence : ruleCategory ? Math.max(0.74, best.confidence) : best.confidence,
      matchReason: best.confidence >= semanticMatchThreshold ? best.reason : ruleCategory?.reason ?? best.reason
    };
  });
}

export function semanticCategorizeTransaction(
  transaction: Transaction,
  providers: Provider[],
  categoryMemory: TransactionCategoryRule[] = []
): Transaction {
  const enriched = enrichTransactions([transaction], providers, categoryMemory)[0];
  return enriched.classificationComplete || enriched.matchedProviderId || enriched.category !== transaction.category ? enriched : transaction;
}

export function finalizeDeterministicCategorization(
  transaction: Transaction,
  providers: Provider[],
  categoryMemory: TransactionCategoryRule[] = [],
  categories: readonly Pick<TransactionCategory, "name" | "direction">[] = initialTransactionCategories
): Transaction {
  const categorized = semanticCategorizeTransaction(transaction, providers, categoryMemory);
  if (categorized.status === "voided") return categorized;

  const flexMerchant = flexAdPurchaseMerchant(categorized);
  if (flexMerchant && categorized.categorySource !== "manual"
    && (transactionBusinessCategory(categorized.category) === "Uncategorized" || categorized.category === "Ad spend")) {
    return {
      ...categorized,
      category: "Ad spend",
      categorySource: "rule",
      categoryConfidence: 1,
      categoryReason: `Flex card purchase from ${flexMerchant}`,
      merchantName: flexMerchant,
      merchantKey: transactionMerchantKey({ merchantName: flexMerchant }),
      classificationComplete: true
    };
  }

  const provider = categorized.matchedProviderId
    ? providers.find((item) => item.id === categorized.matchedProviderId)
    : undefined;
  const categoryIsEstablished = categorized.categorySource === "manual"
    || (categorized.categorySource === "rule" && (categorized.categoryConfidence ?? 0) >= 0.86);
  const companyConfidence = categorized.companyConfidence ?? categorized.confidence ?? 0;
  if (
    !provider
    || !categoryIsEstablished
    || companyConfidence < semanticMatchThreshold
    || !isRequiredTransactionCategory(categorized.category, categorized.direction, categories)
  ) {
    return categorized;
  }

  const merchantName = categorized.merchantName?.trim() || provider.name;
  return {
    ...categorized,
    merchantName,
    merchantKey: transactionMerchantKey({ merchantName }),
    classificationComplete: true
  };
}

export function transactionAliasCandidates(transaction: Transaction): string[] {
  const fullSignature = compactSignature([transaction.counterparty, transaction.description].join(" "));
  const rawSignature = compactSignature(transaction.rawName);
  return uniqueAliases([transaction.rawName, transaction.counterparty, transaction.description, fullSignature, rawSignature]).filter(
    (alias) => normalizeName(alias).length >= 3 && !isGenericTransactionCategoryAlias(alias)
  );
}

export function learnAliases(provider: Provider, bankNames: string[]): Provider {
  const nextAliases = stableProviderAliases([...provider.aliases, ...bankNames]);

  return JSON.stringify(nextAliases) === JSON.stringify(provider.aliases)
    ? provider
    : {
        ...provider,
        aliases: nextAliases
      };
}

export function learnCategoryAliases(
  rules: TransactionCategoryRule[],
  transaction: Transaction,
  category: string,
  now = new Date().toISOString()
): TransactionCategoryRule[] {
  const normalizedCategory = category.trim() || "Uncategorized";
  const aliases = transactionAliasCandidates(transaction);
  if (aliases.length === 0) return rules;
  const learnedAliasNames = new Set(aliases.map(normalizeName));
  const id = categoryRuleId(normalizedCategory, transaction.direction);
  const withoutMovedAliases = rules.map((rule) =>
    rule.id === id
      ? rule
      : {
          ...rule,
          aliases: rule.aliases.filter((alias) => !learnedAliasNames.has(normalizeName(alias)))
        }
  );
  const existing = withoutMovedAliases.find((rule) => rule.id === id);

  if (!existing) {
    return [
      ...withoutMovedAliases,
      {
        id,
        category: normalizedCategory,
        direction: transaction.direction,
        aliases,
        createdAt: now,
        updatedAt: now
      }
    ];
  }

  const mergedAliases = uniqueAliases([...existing.aliases, ...aliases]);
  return withoutMovedAliases.map((rule) =>
    rule.id === id
      ? {
          ...rule,
          category: normalizedCategory,
          aliases: mergedAliases,
          updatedAt: now
        }
      : rule
  );
}
