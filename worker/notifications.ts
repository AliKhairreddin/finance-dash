import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { DashboardSession } from "../shared/types";
import { boundedBytes } from "./documentIntake";

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

export async function handleNotifications(request: Request, env: Pick<WorkerEnv, "CONVEX_URL" | "CONVEX_SERVICE_TOKEN">, session: DashboardSession) {
  const url = new URL(request.url);
  const auth = { serviceToken: env.CONVEX_SERVICE_TOKEN, username: session.username, role: session.role };
  try {
    const db = new ConvexHttpClient(env.CONVEX_URL, { logger: false });
    if (request.method === "GET") {
      const cursor = url.searchParams.get("cursor") ?? "";
      const history = url.searchParams.get("view") === "history";
      if (cursor.length > 2048 || (history && !Number.isFinite(Number(cursor)))) return json({ message: "Invalid cursor" }, 400);
      const section=url.searchParams.get("section");
      return json(await db.query(api.notifications.list, { ...auth, history, cursor,...(section==="review"||section==="top-ups"?{section}:{}) }));
    }
    if (request.method !== "POST") return json({ message: "Method not allowed" }, 405);
    if (request.headers.get("Origin") !== url.origin) return json({ message: "Origin mismatch" }, 403);
    let id: unknown, requests=false;
    try { const body=JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 4096))); id=body.ids??body.id; requests=body.requests===true; }
    catch { return json({ message: "Invalid notification" }, 400); }
    if(Array.isArray(id)&&id.length<=25&&id.every(s=>typeof s==="string"&&s.length<=128)){
      await db.mutation(api.notifications.markBatch,{...auth,ids:id,requests});return json({read:true});
    }
    if (typeof id !== "string" || !id || id.length > 128) return json({ message: "Invalid notification" }, 400);
    await db.mutation(api.notifications.markRead, { ...auth, id });
    return json({ read: true });
  } catch (error) {
    if (error instanceof ConvexError) return json({ message: "Notification unavailable" }, 403);
    return json({ message: "Notifications unavailable" }, 503);
  }
}
