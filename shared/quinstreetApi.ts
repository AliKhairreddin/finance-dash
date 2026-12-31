import { readBoundedResponseJson } from "./boundedHttp";
import { quinStreetReportingBaseUrl } from "./quinstreet";

export class QuinStreetRequestError extends Error {
  constructor(message: string, readonly retryAt = 0) {
    super(message);
  }
}

async function request(stage: "authorization" | "report", path: string, authorization: string, send: typeof fetch) {
  const label = `QuinStreet QMP ${stage}`;
  // Report generation can exceed ten seconds. Both calls together must fit the one-minute lease.
  const timeoutMs = stage === "authorization" ? 10_000 : 35_000;
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await send(quinStreetReportingBaseUrl + path, {
      method: stage === "authorization" ? "POST" : "GET",
      headers: { Accept: "application/json", Authorization: authorization },
      redirect: "error",
      signal
    });
  } catch {
    if (signal.aborted) throw new QuinStreetRequestError(`${label} timed out after ${timeoutMs / 1000} seconds`);
    throw new QuinStreetRequestError(`${label} could not connect`);
  }
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => undefined);
    const retry = response.headers.get("Retry-After");
    const retryAt = retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry ?? "");
    throw new QuinStreetRequestError(`${label} failed (HTTP ${response.status})`,
      Number.isFinite(new Date(retryAt).getTime()) ? retryAt : 0);
  }
  try {
    return await readBoundedResponseJson<unknown>(response, label, stage === "authorization" ? 64 * 1024 : 4 * 1024 * 1024);
  } catch {
    throw new QuinStreetRequestError(`${label} returned an invalid or incomplete response`);
  }
}

export async function downloadQuinStreetReport(input: {
  clientId: string; clientSecret: string; reportKey: string; periodStart: string; periodEnd: string;
}, send: typeof fetch = fetch) {
  const token = await request("authorization", "/oauth/generatetoken?grant_type=client_credentials",
    `Basic ${btoa(`${input.clientId}:${input.clientSecret}`)}`, send);
  if (!token || typeof token !== "object" || !("access_token" in token)
    || typeof token.access_token !== "string" || !token.access_token.trim()) {
    throw new QuinStreetRequestError("QuinStreet QMP did not return an access token");
  }
  const params = new URLSearchParams({ startDate: input.periodStart, endDate: input.periodEnd });
  return request("report", `/api/pub/download/${encodeURIComponent(input.reportKey)}?${params}`,
    `Bearer ${token.access_token.trim()}`, send);
}
