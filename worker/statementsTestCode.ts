import { DurableObject } from "cloudflare:workers";

type Grant = { username: string; challenge: string; expires: number };

// Each authorization gets its own unguessable object ID. Never store a live session.
export class StatementsTestCode extends DurableObject {
  declare protected readonly ctx: DurableObjectState & { storage: SqliteObjectStorage };

  async issue(username: string, challenge: string) {
    const expires = Date.now() + 60_000;
    this.ctx.storage.kv.put<Grant>("grant", { username, challenge, expires });
    await this.ctx.storage.setAlarm(expires);
  }

  async consume(challenge: string) {
    const grant = this.ctx.storage.kv.get<Grant>("grant");
    if (!grant || grant.expires <= Date.now() || grant.challenge !== challenge) return null;
    // No await between reading and deleting, even with simultaneous exchanges.
    this.ctx.storage.kv.delete("grant");
    await this.ctx.storage.deleteAlarm();
    return grant.username;
  }

  async alarm() {
    this.ctx.storage.kv.delete("grant");
  }
}
