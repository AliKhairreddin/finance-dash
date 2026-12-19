import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { canManageCollections } from "../shared/collections";
import { boundedBytes } from "./documentIntake";

type Env = Pick<WorkerEnv, "CONVEX_URL" | "CONVEX_SERVICE_TOKEN">;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function handleCollections(request: Request, env: Env, session: { role: string; username: string }) {
  if (!canManageCollections(session.username, session.role)) return json({ message: "Collections access required." }, 403);
  const url = new URL(request.url);
  const actor = session.username.trim().toLowerCase().replace(/\s+/g, " ");
  const auth = { actor, serviceToken: env.CONVEX_SERVICE_TOKEN };
  const db = new ConvexHttpClient(env.CONVEX_URL, { logger: false });
  try {
    if (request.method === "GET") {
      if (url.searchParams.has("closed")) return json(await db.query(api.collections.closed, auth));
      const invoiceId = url.searchParams.get("history");
      return json(invoiceId ? await db.query(api.collections.history, { ...auth, invoiceId }) : await db.query(api.collections.list, auth));
    }
    if (request.method !== "POST") return json({ message: "Method not allowed." }, 405);
    if (request.headers.get("Origin") !== url.origin) return json({ message: "Use the Finance dashboard." }, 403);
    const change = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 40000)));
    // Review-only. No message delivery endpoint or transport is exposed.
    await db.mutation(api.collections.save, { ...auth, change });
    return json({ saved: true });
  } catch (e) {
    const message = e instanceof Error ? e.message.match(/(?:ConvexError|Uncaught Error): ([^\n]+)/)?.[1] : "";
    return json({ message: message || "Unable to load or save collections. Check your entries and reload." }, 400);
  }
}
