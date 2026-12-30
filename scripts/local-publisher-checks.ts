import {
  closedWeek,
  publisherName,
  publishers,
  readPortalReport,
  type Publisher,
  type PublisherWeek,
  type PublisherState,
} from "../shared/publisherWeek";
import {
  fetchPublisherWeek,
  parsePublisherAuth,
  type PublisherAuth,
} from "../server/publisherApi";

// Read-only development checks. No demo ledger, production database or invoice dependencies.
export class LocalPublisherChecks {
  private access = new Map<
    string,
    { source: Publisher; account: string; auth: PublisherAuth; expires: number }
  >();
  private reports = new Map<string, PublisherWeek>();
  private attempted = new Map<string, number>();
  private busy = new Set<string>();
  constructor(
    private readonly request: typeof fetch = fetch,
    private readonly clock = Date.now,
  ) {}
  expire() {
    for (const [id, c] of this.access)
      if (c.expires <= this.clock()) this.access.delete(id);
    for (const [key, last] of this.attempted)
      if (last + 60000 < this.clock()) this.attempted.delete(key);
  }
  info(start: string): PublisherState {
    closedWeek(start);
    this.expire();
    return {
      weeks: [...this.reports.values()].filter((r) => r.start === start),
      connected: [...this.access.values()].map(
        ({ source, account, expires }) => ({
          source,
          account,
          expiresAt: new Date(expires).toISOString(),
        }),
      ),
    };
  }
  async handle(payload: Record<string, unknown>) {
    const { start, source, action } = payload;
    if (typeof start !== "string" || !publishers.includes(source as Publisher))
      throw Error("Check partner and week.");
    closedWeek(start);
    const account = publisherName(payload.account),
      id = source + "|" + account.toLowerCase(),
      key = id + "|" + start;
    this.expire();
    if (this.busy.has(id)) throw Error("A report is already running.");
    if (action === "clear") {
      this.access.delete(id);
      for (const [k, r] of this.reports)
        if (
          r.source === source &&
          r.account.toLowerCase() === account.toLowerCase()
        )
          this.reports.delete(k);
      return this.info(start);
    }
    if (this.reports.size >= 150 && !this.reports.has(key))
      throw Error("Clear old checks first.");
    if (
      action === "review" &&
      (source === "LeadPier" || source === "SmartFinancial")
    ) {
      if (
        typeof payload.rows !== "string" ||
        typeof payload.total !== "string" ||
        typeof payload.through !== "string"
      )
        throw Error("Incomplete weekly report.");
      this.reports.set(
        key,
        readPortalReport(
          source,
          account,
          start,
          payload.through,
          payload.rows,
          payload.total,
        ),
      );
      return this.info(start);
    }
    if (action !== "test" || (source !== "BuyGoods" && source !== "Madrivo"))
      throw Error("No verified reporting API for this partner.");
    const saved = this.access.get(id);
    if (payload.credential && saved)
      throw Error("Clear the existing account before changing its key.");
    const auth =
      typeof payload.credential === "string" && payload.credential
        ? parsePublisherAuth(source, payload.credential)
        : saved?.auth;
    if (!auth) throw Error("Connect this account first.");
    for (const [other, c] of this.access)
      if (
        id !== other &&
        c.source === source &&
        (auth.token === c.auth.token ||
          (auth.source === "BuyGoods" &&
            c.auth.source === "BuyGoods" &&
            auth.affiliate === c.auth.affiliate))
      )
        throw Error("Already connected under another account.");
    if (this.busy.size || (this.access.size >= 20 && !saved))
      throw Error("Finish the current check or remove unused accounts.");
    const now = this.clock();
    if ((this.attempted.get(source) ?? -Infinity) + 30000 > now)
      throw Error("Wait 30 seconds between partner checks.");
    this.attempted.set(source, now);
    this.busy.add(id);
    try {
      const data = await fetchPublisherWeek(auth, start, account, this.request);
      this.access.set(id, {
        source,
        account,
        auth,
        expires: saved?.expires ?? now + 3600000,
      });
      this.reports.set(key, data);
    } finally {
      this.busy.delete(id);
    }
    return this.info(start);
  }
}
