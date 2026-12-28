import { readBoundedResponseJson } from "./boundedHttp";
import { quinStreetReportingBaseUrl } from "./quinstreet";

export class QuinStreetRequestError extends Error {
  constructor(message: string, readonly retryAt = 0) {
    super(message);
  }
}

async function request(stage: "authorization" | "report", path: string, authorization: string) {
  const label = `QuinStreet QMP ${stage}`;
  let response: Response;
  try {
    response = await fetch(quinStreetReportingBaseUrl + path, {
      method: stage === "authorization" ? "POST" : "GET",
      headers: { Accept: "application/json", Authorization: authorization },
      redirect: "error",
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    throw new QuinStreetRequestError(`${label} could not connect or timed out`);
  }
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => undefined);
    const retry = response.headers.get("Retry-After");
    const retryAt = retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry ?? "");
    throw new QuinStreetRequestError(`${label} failed (HTTP ${response.status})`,
      Number.isFinite(retryAt) ? retryAt : 0);
  }
  try {
    return await readBoundedResponseJson<unknown>(response, label, stage === "authorization" ? 64 * 1024 : 4 * 1024 * 1024);
  } catch {
    throw new QuinStreetRequestError(`${label} returned an invalid or incomplete response`);
  }
}

export async function downloadQuinStreetReport(input: {
  clientId: string; clientSecret: string; reportKey: string; periodStart: string; periodEnd: string;
}) {
  const token = await request("authorization", "/oauth/generatetoken?grant_type=client_credentials",
    `Basic ${btoa(`${input.clientId}:${input.clientSecret}`)}`);
  if (!token || typeof token !== "object" || !("access_token" in token)
    || typeof token.access_token !== "string" || !token.access_token.trim()) {
    throw new QuinStreetRequestError("QuinStreet QMP did not return an access token");
  }
  const params = new URLSearchParams({ startDate: input.periodStart, endDate: input.periodEnd });
  return request("report", `/api/pub/download/${encodeURIComponent(input.reportKey)}?${params}`,
    `Bearer ${token.access_token.trim()}`);
}
