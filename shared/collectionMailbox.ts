export const financeMailbox = "finance@digital-nudge.com";
export const collectionCallback = "https://finance.thatcanadian.dev/api/collections/gmail/callback";
export const metadataPermission = "https://www.googleapis.com/auth/gmail.metadata";

export type MailHeader = { messageId: string; sender: string; subject: string };
export function gmailHistory(json: Record<string, unknown>) {
  if (typeof json.historyId !== "string" || !/^\d+$/.test(json.historyId) ||
      (json.nextPageToken !== undefined && (typeof json.nextPageToken !== "string" || !json.nextPageToken)) ||
      (json.history !== undefined && !Array.isArray(json.history))) throw new Error("Invalid history page");
  const ids = new Set<string>();
  for (const entry of json.history ?? []) {
    if (!Array.isArray(entry?.messagesAdded)) throw new Error("Incomplete Gmail page");
    for (const added of entry.messagesAdded) {
      const id = added?.message?.id;
      if (typeof id !== "string" || !/^[a-z0-9_-]+$/i.test(id)) throw new Error("Missing message ID");
      ids.add(id);
    }
  }
  if (ids.size > 40) throw new Error("Gmail page too large");
  return { ids: [...ids], cursor: json.historyId, page: json.nextPageToken ?? "" };
}

export function incomingHeader(messageId: string, json: Record<string, unknown>): MailHeader | null {
  if (json.id !== messageId || !Array.isArray(json.labelIds)) throw new Error("Missing Gmail metadata");
  if (json.labelIds.some(label => ["DRAFT", "SENT", "TRASH", "SPAM"].includes(label))) return null;
  const payload = json.payload as { headers?: { name: string; value: string }[] } | undefined;
  if (!Array.isArray(payload?.headers)) throw new Error("Missing message headers");
  const field = (name: string) => {
    const matches = payload.headers!.filter(h => h.name.toLowerCase() === name);
    return matches.length === 1 ? matches[0].value.trim() : "";
  };
  const from = field("from");
  const sender = (from.match(/^[^<>]*<([^<>]+)>$/)?.[1] ?? from).toLowerCase();
  const subject = field("subject");
  if (!subject || subject.length > 500 || sender.length > 254 || sender === financeMailbox ||
    !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(sender)) return null;
  return { sender, subject, messageId };
}
