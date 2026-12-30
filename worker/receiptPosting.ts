import { api } from "../convex/_generated/api";
import type { ConvexHttpClient } from "convex/browser";
import {
  bankForReceipt,
  receiptInput,
  inspectRemote,
  meritReceiptPayload,
} from "../shared/meritReceipts";

// Bind the bank shown at confirmation to the exact server-side mapping.
export async function bankVersion(bank: ReturnType<typeof bankForReceipt>) {
  const values = [
    bank.bankId,
    bank.iban,
    bank.source,
    bank.accountName,
    bank.currency,
  ];
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(values)),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function postReceipt(
  client: ConvexHttpClient,
  serviceToken: string,
  actor: string,
  request: Request,
  bankConfig: string | undefined,
  read: (id: string) => Promise<Parameters<typeof inspectRemote>[1]>,
  writeOnce: (payload: unknown) => Promise<void>,
) {
  const { ids, allocationId, action, code, mapping } =
    (await request.json()) as {
      ids?: string[];
      allocationId?: string;
      action: string;
      code?: string;
      mapping?: string;
    };
  const jobs = async (ids: string[]) =>
    client.query(api.meritHistory.receiptJobs, { serviceToken, ids });
  const state = await client.query(api.dashboard.getState, { serviceToken });
  if (!state) throw Error("Missing ledger");
  if (action === "status" && Array.isArray(ids) && ids.length <= 100) {
    const stored = await jobs(ids);
    return Promise.all(
      ids.map(async (id) => {
        const job = stored.find((j) => j.allocationId === id);
        try {
          const input = receiptInput(
            state.invoices,
            state.paymentAllocations,
            id,
          );
          if (job)
            return {
              id,
              status:
                job.code !== input.code
                  ? "Review"
                  : job.confirmed
                    ? "Verified"
                    : "Verify only",
              code: input.code,
            };
          if (input.invoice.meritStatus === "paid")
            return { id, status: "Paid in Merit" };
          const bank = bankForReceipt(input, JSON.parse(bankConfig || "[]"));
          return {
            id,
            status: "Ready",
            bank: bank.iban.slice(-4),
            mapping: await bankVersion(bank),
            code: input.code,
          };
        } catch {
          return { id, status: "Review setup" };
        }
      }),
    );
  }
  if (!allocationId || !["verify", "post"].includes(action))
    throw Error("Select a receipt");
  const input = receiptInput(
    state.invoices,
    state.paymentAllocations,
    allocationId,
  );
  if (input.code !== code) throw Error("The payment changed. Refresh first.");
  const stored = await jobs([
    ...input.preceding.map((a) => a.id),
    allocationId,
  ]);
  const old = stored.find((j) => j.allocationId === allocationId);
  if (old && old.code !== code) throw Error("Check the edited receipt.");
  if (old?.confirmed) return { verified: true };
  const prior = input.preceding.map((p) => {
    const j = stored.find((j) => j.allocationId === p.id);
    if (
      !j?.confirmed ||
      !j.remoteId ||
      j.code !==
        receiptInput(state.invoices, state.paymentAllocations, p.id).code
    )
      throw Error("Reconcile earlier payments first.");
    return j.remoteId;
  });
  const ref = crypto.randomUUID();
  const args = { serviceToken, allocationId, code: input.code, actor, ref };
  if (!old) {
    if (action !== "post" || input.invoice.meritStatus === "paid")
      throw Error("Check Merit status before posting.");
    const bank = bankForReceipt(input, JSON.parse(bankConfig || "[]"));
    if (mapping !== (await bankVersion(bank)))
      throw Error("Bank mapping changed. Confirm again.");
    inspectRemote(input, await read(input.invoice.externalId!), prior, false);
    await client.mutation(api.meritHistory.recordReceiptIntent, args);
    await writeOnce(meritReceiptPayload(input, bank, ref));
  }
  const remoteId = inspectRemote(
    input,
    await read(input.invoice.externalId!),
    prior,
    true,
  );
  if (!remoteId) throw Error("Review payment in Merit");
  await client.mutation(api.meritHistory.recordReceiptIntent, {
    ...args,
    remoteId,
  });
  return { verified: true };
}
