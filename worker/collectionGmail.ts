import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { canManageCollections } from "../shared/collections";
import { collectionCallback, financeMailbox, metadataPermission } from "../shared/collectionMailbox";
import { boundedBytes } from "./documentIntake";

const callback = new URL(collectionCallback);
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
const cookieName = "__Host-collection-google";
const cookie = (state: string) => cookieName + "=" + state + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + (state ? 600 : 0);
const stateMatches = (request: Request, state: string | null): state is string =>
  !!state && /^[a-f0-9]{64}$/.test(state) && !!request.headers.get("Cookie")?.split(";").some(c => c.trim() === cookieName + "=" + state);
const noStore = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const result = (success: boolean) => new Response(null, { status: 303, headers: {
  ...noStore, "Set-Cookie": cookie(""), Location: "/?page=settings&settingsSection=collections&gmail=" + (success ? "connected" : "failed")
} });

// Lax state cookie binds the cross-site GET. The Strict Finance session must
// independently authorize the same-origin POST before any code exchange.
export function collectionLanding(request: Request) {
  const url = new URL(request.url);
  if (url.pathname !== callback.pathname || url.origin !== callback.origin || request.method !== "GET") return null;
  const state = url.searchParams.get("state"), code = url.searchParams.get("code");
  if (!stateMatches(request, state) || !code || code.length > 10000 || url.searchParams.has("error")) return result(false);
  const escaped = code.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const nonce = random();
  return new Response(`<!doctype html><meta charset="utf-8"><title>Finance Gmail</title><form method="post" action="${callback.pathname}"><input type="hidden" name="state" value="${state}"><input type="hidden" name="code" value="${escaped}"><button>Continue to Finance</button></form><script nonce="${nonce}">history.replaceState(null,"",location.pathname);document.forms[0].submit()</script>`, {
    headers: { ...noStore, "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "strict-origin",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'` }
  });
}
export async function handleCollectionGmail(request: Request, env: Pick<WorkerEnv, "CONVEX_URL" | "CONVEX_SERVICE_TOKEN">, session: { username: string; role: string }) {
  const url = new URL(request.url);
  if (!canManageCollections(session.username, session.role) || url.origin !== callback.origin ||
      (request.method !== "GET" && request.headers.get("Origin") !== url.origin)) return new Response(null, { status: 403 });
  const db = new ConvexHttpClient(env.CONVEX_URL, { logger: false });
  const auth = { actor: session.username.trim().toLowerCase().replace(/\s+/g, " "), serviceToken: env.CONVEX_SERVICE_TOKEN };
  const route = url.pathname.slice("/api/collections/gmail/".length);
  try {
    if (request.method === "GET" && route === "status") return Response.json(await db.query(api.collectionMailbox.status, auth), { headers: noStore });
    if (request.method !== "POST") return new Response(null, { status: 405 });
    if (route === "disconnect") {
      await db.mutation(api.collectionMailbox.disconnect, auth);
      return Response.json({ disconnected: true }, { headers: noStore });
    }
    const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
    const attempt = async (s: string) => Array.from(await digest(s), b => b.toString(16).padStart(2, "0")).join("");
    if (route === "connect") {
      const state = random(), verifier = random();
      const clientId = await db.mutation(api.collectionMailbox.begin, { ...auth, verifier, attempt: await attempt(state) });
      const challenge = btoa(String.fromCharCode(...await digest(verifier))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
      const params = new URLSearchParams({ client_id: clientId, response_type: "code", redirect_uri: collectionCallback, scope: metadataPermission,
        state, access_type: "offline", prompt: "consent select_account", login_hint: financeMailbox, code_challenge: challenge, code_challenge_method: "S256" });
      return Response.json({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + params }, { headers: { ...noStore, "Set-Cookie": cookie(state) } });
    }
    if (route === "callback") {
      const form = new URLSearchParams(new TextDecoder().decode(await boundedBytes(request.body, 16000)));
      const state = form.get("state"), code = form.get("code");
      if (!stateMatches(request, state) || !code || code.length > 10000) return result(false);
      await db.action(api.collectionMailbox.finish, { ...auth, attempt: await attempt(state), code });
      return result(true);
    }
    return new Response(null, { status: 404 });
  } catch {
    if (route === "callback") return result(false);
    return Response.json({ message: "Unable to access the Gmail connection." }, { headers: noStore, status: 400 });
  }
}
