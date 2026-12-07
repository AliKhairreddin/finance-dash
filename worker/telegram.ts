import {
  financeTelegramCommands,
  parseTelegramCommandUsers,
  readOnlyFinanceTelegramCommands,
  telegramCommandMenuDescription
} from "./telegramCommandCatalog";

const TELEGRAM_API_BODY_LIMIT_BYTES = 1024 * 1024;
const TELEGRAM_UPDATE_LIMIT = 100;
const TELEGRAM_DOCUMENT_LIMIT_BYTES = 10 * 1024 * 1024;
const TELEGRAM_MESSAGE_LIMIT_CHARACTERS = 4_096;

export interface TelegramAuthUser {
  username: string;
  normalizedUsername: string;
  chatId: string;
}

type TelegramEnv = Pick<
  WorkerEnv,
  | "TELEGRAM_AUTH_USERS_JSON"
  | "TELEGRAM_BOT_TOKEN"
  | "TELEGRAM_COMMAND_ADMIN_USERS"
  | "TELEGRAM_COMMAND_READ_ONLY_USERS"
  | "TELEGRAM_OTP_STATE"
> & {
  TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON?: string;
  TELEGRAM_MEDIA_SPEND_USERS_JSON?: string;
};

interface TelegramApiEnvelope {
  error_code?: number;
  retryAfterSeconds?: number;
  description?: string;
  ok: boolean;
  result?: unknown;
}

export class TelegramRequestRejected extends Error {
  constructor(method: string, readonly code: number, readonly retryAfterSeconds?: number) {
    super(`Telegram ${method} request failed`);
  }
}

export interface TelegramPrivateMessage {
  mediaGroupId?: string;
  chatId: string;
  sentAt?: number;
  firstName: string;
  telegramUsername?: string;
  text?: string;
  attachment?: { fileId: string; uniqueId: string; fileName: string; contentType: string; size?: number };
  caption?: string;
}

export interface TelegramUpdate {
  updateId: number;
  message: TelegramPrivateMessage | null;
}

interface TelegramPollingDependencies {
  getUpdates?: typeof getTelegramUpdates;
  sendMessage?: typeof sendTelegramMessage;
  sendDocument?: typeof sendTelegramDocument;
  handleCommand?: TelegramCommandHandler;
}

export type TelegramCommandRole = "administrator" | "read-only";

export interface TelegramCommandDocument {
  bytes: ArrayBuffer;
  contentType: string;
  fileName: string;
  caption?: string;
}

export interface TelegramCommandDocumentReply {
  document: TelegramCommandDocument;
  text?: string;
}

export interface TelegramCopyButton { label: string; text: string }

interface TelegramCopyMarkup {
  inline_keyboard: Array<Array<{ text: string; copy_text: { text: string } }>>;
}

export type TelegramCommandReply = string | TelegramCommandDocumentReply | { messages: string[]; copyButton?: TelegramCopyButton };

function telegramCopyMarkup(text: string, button?: TelegramCopyButton): TelegramCopyMarkup | undefined {
  if (!button && text && text.length <= 256) button = { label: "Copy text", text };
  if (!button) return undefined;
  if (!button.label.trim() || !button.text || button.text.length > 256) throw new Error("Telegram copy text was invalid");
  return { inline_keyboard: [[{ text: button.label, copy_text: { text: button.text } }]] };
}

export type TelegramCommandHandler = (
  env: WorkerEnv,
  user: TelegramAuthUser,
  role: TelegramCommandRole,
  text: string,
  context?: { updateId: number; sentAt?: number }
) => Promise<TelegramCommandReply>;

interface TelegramOtpMessagePayload {
  chat_id: string;
  text: string;
  entities: Array<{ type: "code"; offset: number; length: number }>;
  reply_markup: {
    inline_keyboard: Array<Array<{
      text: string;
      copy_text: { text: string };
    }>>;
  };
}

export interface TelegramSignInAlertDetails {
  username: string;
  occurredAt: string;
  ipAddress: string;
  device: string;
}

interface TelegramSignInAlertPayload {
  chat_id: string;
  text: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeFinanceUsername(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/gu, " ");
}

export function parseTelegramAuthUsers(value: string | undefined): TelegramAuthUser[] | null {
  if (!value) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  const users: TelegramAuthUser[] = [];
  const normalizedUsernames = new Set<string>();
  const chatIds = new Set<string>();
  for (const [username, chatIdValue] of Object.entries(parsed)) {
    const displayUsername = username.trim().replace(/\s+/gu, " ");
    const normalizedUsername = normalizeFinanceUsername(displayUsername);
    const chatId = typeof chatIdValue === "string" ? chatIdValue.trim() : "";
    if (
      !/^[a-z0-9][a-z0-9._ -]{0,63}$/u.test(normalizedUsername) ||
      !/^[1-9][0-9]{0,19}$/u.test(chatId) ||
      normalizedUsernames.has(normalizedUsername) ||
      chatIds.has(chatId)
    ) {
      return null;
    }
    normalizedUsernames.add(normalizedUsername);
    chatIds.add(chatId);
    users.push({ username: displayUsername, normalizedUsername, chatId });
  }
  return users.length > 0 ? users : null;
}

function telegramApiEnvelope(value: unknown): TelegramApiEnvelope | null {
  if (!isRecord(value) || typeof value.ok !== "boolean") return null;
  const delay = isRecord(value.parameters) ? value.parameters.retry_after : undefined;
  return {
    ok: value.ok,
    error_code: typeof value.error_code === "number" ? value.error_code : undefined,
    retryAfterSeconds: typeof delay === "number" && Number.isSafeInteger(delay) && delay > 0 ? delay : undefined,
    description: typeof value.description === "string" ? value.description : undefined,
    result: value.result
  };
}

async function readBoundedResponseJson(response: Response): Promise<unknown> {
  const contentLengthHeader = response.headers.get("Content-Length");
  const contentLength = contentLengthHeader === null ? null : Number(contentLengthHeader);
  if (
    contentLength !== null &&
    (!Number.isSafeInteger(contentLength) || contentLength < 0 || contentLength > TELEGRAM_API_BODY_LIMIT_BYTES)
  ) {
    throw new Error("Telegram API response was invalid");
  }
  if (!response.body) throw new Error("Telegram API response was invalid");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > TELEGRAM_API_BODY_LIMIT_BYTES) {
        await reader.cancel();
        throw new Error("Telegram API response was invalid");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(body));
}

export async function telegramApi(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">,
  method: string,
  payload: Record<string, unknown>
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000)
    });
  } catch {
    throw new Error(`Telegram ${method} request failed`);
  }

  let envelope: TelegramApiEnvelope | null = null;
  try {
    envelope = telegramApiEnvelope(await readBoundedResponseJson(response));
  } catch {
    // Every Bot API response is expected to use Telegram's bounded JSON envelope.
  }
  if (!response.ok || !envelope?.ok) {
    if (method.startsWith("editMessage") && envelope?.error_code === 400 && envelope.description?.startsWith("Bad Request: message is not modified")) return true;
    if (envelope?.ok === false && envelope.error_code) throw new TelegramRequestRejected(method, envelope.error_code, envelope.retryAfterSeconds);
    throw new Error(`Telegram ${method} request failed`);
  }
  return envelope.result;
}

export async function sendPrivateTelegramNotice(env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">, chatId: string, text: string) {
  if (!/^[1-9]\d*$/.test(chatId)) throw new Error("Expected a private Telegram chat");
  const message = await telegramApi(env, "sendMessage", { chat_id: chatId, text, disable_notification: false, link_preview_options: { is_disabled: true } });
  if (!isRecord(message) || !isRecord(message.chat) || message.chat.type !== "private" || String(message.chat.id) !== chatId ||
      typeof message.message_id !== "number" || !Number.isSafeInteger(message.message_id) || message.message_id <= 0) {
    throw new Error("Missing receipt for the private Telegram message");
  }
  return message.message_id;
}

export async function sendTelegramMessage(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">,
  chatId: string,
  text: string,
  copyButton?: TelegramCopyButton
): Promise<void> {
  if (!text || text.length > TELEGRAM_MESSAGE_LIMIT_CHARACTERS) {
    throw new Error("Telegram message was invalid");
  }
  await telegramApi(env, "sendMessage", {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    reply_markup: telegramCopyMarkup(text, copyButton)
  });
}

export async function sendTelegramDocument(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">,
  chatId: string,
  document: TelegramCommandDocument
): Promise<void> {
  const fileName = document.fileName.trim();
  const contentType = document.contentType.trim().toLowerCase();
  if (
    !fileName
    || fileName.length > 255
    || /[\\/\u0000-\u001f]/u.test(fileName)
    || !contentType
    || contentType.length > 128
    || document.bytes.byteLength <= 0
    || document.bytes.byteLength > TELEGRAM_DOCUMENT_LIMIT_BYTES
    || (document.caption?.length ?? 0) > 1_024
  ) {
    throw new Error("Telegram document was invalid");
  }

  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("document", new Blob([document.bytes], { type: contentType }), fileName);
  if (document.caption) form.set("caption", document.caption);
  const copyMarkup = telegramCopyMarkup(document.caption ?? "");
  if (copyMarkup) form.set("reply_markup", JSON.stringify(copyMarkup));

  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendDocument`, {
      method: "POST",
      body: form
    });
  } catch {
    throw new Error("Telegram sendDocument request failed");
  }
  let envelope: TelegramApiEnvelope | null = null;
  try {
    envelope = telegramApiEnvelope(await readBoundedResponseJson(response));
  } catch {
    // Every Bot API response is expected to use Telegram's bounded JSON envelope.
  }
  if (!response.ok || !envelope?.ok) throw new Error("Telegram sendDocument request failed");
}

export class TelegramDeliveryError extends Error {
  constructor(message: string, readonly unconfirmed: boolean) { super(message); }
}

export async function sendTelegramReportImages(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">,
  chatId: string,
  documents: TelegramCommandDocument[]
): Promise<void> {
  if (![1, 2].includes(documents.length) || documents.some(document => document.contentType !== "image/png"
    || !document.bytes.byteLength || document.bytes.byteLength > TELEGRAM_DOCUMENT_LIMIT_BYTES
    || (document.caption?.length ?? 0) > 1024)) throw new TelegramDeliveryError("Report images are invalid or exceed 10 MB.", false);
  const form = new FormData();
  form.set("chat_id", chatId);
  const single = documents.length === 1;
  if (single) {
    const [document] = documents;
    form.set("document", new Blob([document.bytes], { type: "image/png" }), document.fileName);
    if (document.caption) form.set("caption", document.caption);
  } else {
    form.set("media", JSON.stringify(documents.map((document, index) => ({
      type: "document", media: `attach://report${index}`, caption: document.caption, disable_content_type_detection: true
    }))));
    documents.forEach((document, index) => form.set(`report${index}`, new Blob([document.bytes], { type: "image/png" }), document.fileName));
  }
  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${single ? "sendDocument" : "sendMediaGroup"}`, {
      method: "POST", body: form, signal: AbortSignal.timeout(30_000)
    });
  } catch { throw new TelegramDeliveryError("Telegram did not confirm delivery. Check the chat before resending.", true); }
  let envelope: TelegramApiEnvelope | null = null;
  try { envelope = telegramApiEnvelope(await readBoundedResponseJson(response)); } catch { /* An unreadable result may already have delivered. */ }
  if (envelope?.ok === false) throw new TelegramDeliveryError("Telegram rejected the images. Check that this recipient has started the bot.", false);
  const receipts = single ? [envelope?.result] : envelope?.result;
  if (!response.ok || !envelope?.ok || !Array.isArray(receipts) || receipts.length !== documents.length ||
      !receipts.every(receipt => isRecord(receipt) && Number.isSafeInteger(receipt.message_id))) {
    throw new TelegramDeliveryError("Telegram did not confirm delivery. Check the chat before resending.", true);
  }
}

export function buildTelegramOtpMessage(chatId: string, code: string): TelegramOtpMessagePayload {
  if (!/^[0-9]{6}$/u.test(code)) throw new Error("Telegram OTP was invalid");
  const text = `${code} — your Finance Dash sign-in code.\nExpires in 5 minutes. If you didn’t request it, ignore this message.`;
  return {
    chat_id: chatId,
    text,
    entities: [{ type: "code", offset: 0, length: code.length }],
    reply_markup: {
      inline_keyboard: [[{
        text: "Copy code",
        copy_text: { text: code }
      }]]
    }
  };
}

export function formatTelegramTimestamp(value: string | number): string {
  const normalizedValue = typeof value === "string"
    ? value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC$/u, "$1T$2Z")
    : value;
  const date = new Date(normalizedValue);
  if (!Number.isFinite(date.getTime())) throw new Error("Telegram timestamp was invalid");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short"
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return `${part("month")} ${part("day")}, ${part("year")} · ${part("hour")}:${part("minute")} ${part("dayPeriod").toUpperCase()} ${part("timeZoneName")}`;
}

export async function sendTelegramOtp(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">,
  chatId: string,
  code: string
): Promise<void> {
  await telegramApi(env, "sendMessage", { ...buildTelegramOtpMessage(chatId, code) });
}

export function buildTelegramSignInAlertMessage(
  chatId: string,
  details: TelegramSignInAlertDetails
): TelegramSignInAlertPayload {
  return {
    chat_id: chatId,
    text: [
      "🔐 Finance Dash sign-in detected",
      "",
      `Account: ${details.username}`,
      `Time: ${formatTelegramTimestamp(details.occurredAt)}`,
      `IP address: ${details.ipAddress}`,
      `Device: ${details.device}`,
      "",
      "⚠️ Not you? Contact your dashboard administrator immediately to revoke this session and re-enable OTP."
    ].join("\n")
  };
}

export async function sendTelegramSignInAlert(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">,
  chatId: string,
  details: TelegramSignInAlertDetails
): Promise<void> {
  await sendTelegramMessage(env, chatId, buildTelegramSignInAlertMessage(chatId, details).text);
}

export async function deleteTelegramWebhook(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">
): Promise<void> {
  await telegramApi(env, "deleteWebhook", { drop_pending_updates: false });
}

export async function configureTelegramBotCommands(
  env: Pick<
    TelegramEnv,
    | "TELEGRAM_AUTH_USERS_JSON"
    | "TELEGRAM_BOT_TOKEN"
    | "TELEGRAM_COMMAND_ADMIN_USERS"
    | "TELEGRAM_COMMAND_READ_ONLY_USERS"
  > & { TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON?: string; TELEGRAM_MEDIA_SPEND_USERS_JSON?: string }
): Promise<void> {
  const administratorUsers = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON);
  const reviewerUsers = env.TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON?.trim()
    ? parseTelegramAuthUsers(env.TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON)
    : [];
  const mediaSpendUsers = env.TELEGRAM_MEDIA_SPEND_USERS_JSON?.trim()
    ? parseTelegramAuthUsers(env.TELEGRAM_MEDIA_SPEND_USERS_JSON)
    : [];
  if (!administratorUsers || !reviewerUsers || !mediaSpendUsers) throw new Error("Telegram user mapping was invalid");
  const users = [...administratorUsers, ...reviewerUsers, ...mediaSpendUsers];
  if (
    new Set(users.map((user) => user.normalizedUsername)).size !== users.length
    || new Set(users.map((user) => user.chatId)).size !== users.length
  ) {
    throw new Error("Telegram user mapping was invalid");
  }
  const administratorNames = new Set(
    parseTelegramCommandUsers(env.TELEGRAM_COMMAND_ADMIN_USERS, "TELEGRAM_COMMAND_ADMIN_USERS")
      .map(normalizeFinanceUsername)
  );
  const readOnlyNames = new Set(
    parseTelegramCommandUsers(env.TELEGRAM_COMMAND_READ_ONLY_USERS, "TELEGRAM_COMMAND_READ_ONLY_USERS")
      .map(normalizeFinanceUsername)
  );
  if ([...administratorNames].some((name) => readOnlyNames.has(name))) {
    throw new Error("Telegram command administrator and read-only users overlap");
  }

  await Promise.all(users.map(async (user) => {
    const commands = mediaSpendUsers.some((mediaUser) => mediaUser.normalizedUsername === user.normalizedUsername)
      ? []
      : administratorNames.has(user.normalizedUsername)
      ? financeTelegramCommands
      : readOnlyNames.has(user.normalizedUsername)
        ? readOnlyFinanceTelegramCommands
        : [];
    if (commands.length === 0) {
      await telegramApi(env, "deleteMyCommands", {
        scope: { type: "chat", chat_id: user.chatId }
      });
      return;
    }
    await telegramApi(env, "setMyCommands", {
      commands: commands.map((command) => ({
        command: command.command,
        description: telegramCommandMenuDescription(command)
      })),
      scope: { type: "chat", chat_id: user.chatId }
    });
  }));
}

async function getTelegramUpdates(
  env: Pick<TelegramEnv, "TELEGRAM_BOT_TOKEN">,
  offset: number
): Promise<unknown[]> {
  const result = await telegramApi(env, "getUpdates", {
    offset,
    limit: TELEGRAM_UPDATE_LIMIT,
    timeout: 0,
    allowed_updates: ["message", "callback_query"]
  });
  if (!Array.isArray(result) || result.length > TELEGRAM_UPDATE_LIMIT) {
    throw new Error("Telegram getUpdates response was invalid");
  }
  return result;
}

function telegramPrivateMessage(value: unknown): TelegramPrivateMessage | null {
  if (!isRecord(value) || !isRecord(value.message)) return null;
  const message = value.message;
  if (!isRecord(message.chat) || message.chat.type !== "private" || !isRecord(message.from)) return null;
  if (message.from.is_bot === true || typeof message.from.first_name !== "string") return null;
  const chatIdValue = message.chat.id;
  if (typeof chatIdValue !== "number" || !Number.isSafeInteger(chatIdValue) || chatIdValue <= 0) return null;
  const photo = Array.isArray(message.photo) ? message.photo.filter(isRecord).at(-1) : null;
  const file = isRecord(message.document) ? message.document : photo;
  const attachment = file && typeof file.file_id === "string" && typeof file.file_unique_id === "string"
    ? { fileId: file.file_id, uniqueId: file.file_unique_id, fileName: typeof file.file_name === "string" ? file.file_name : `telegram-${file.file_unique_id}.jpg`, contentType: typeof file.mime_type === "string" ? file.mime_type : isRecord(message.document) ? "application/octet-stream" : "image/jpeg", ...(typeof file.file_size === "number" ? { size: file.file_size } : {}) }
    : undefined;
  return {
    chatId: String(chatIdValue),
    ...(typeof message.media_group_id === "string" ? { mediaGroupId: message.media_group_id.slice(0, 120) } : {}),
    ...(typeof message.date === "number" && Number.isSafeInteger(message.date) && message.date > 0 ? { sentAt: message.date } : {}),
    firstName: message.from.first_name.slice(0, 128),
    ...(attachment ? { attachment } : {}),
    ...(typeof message.caption === "string" ? { caption: message.caption.slice(0, 1024) } : {}),
    ...(typeof message.text === "string" && message.text.length <= 4_096
      ? { text: message.text }
      : {}),
    ...(typeof message.from.username === "string"
      ? { telegramUsername: message.from.username.slice(0, 64) }
      : {})
  };
}

function telegramCommandRole(
  user: TelegramAuthUser,
  administratorNames: ReadonlySet<string>,
  readOnlyNames: ReadonlySet<string>
): TelegramCommandRole | null {
  if (administratorNames.has(user.normalizedUsername)) return "administrator";
  if (readOnlyNames.has(user.normalizedUsername)) return "read-only";
  return null;
}

export function telegramUpdate(value: unknown): TelegramUpdate {
  if (!isRecord(value) || typeof value.update_id !== "number" || !Number.isSafeInteger(value.update_id)) {
    throw new Error("Telegram update was invalid");
  }
  if (value.update_id < 0 || value.update_id >= Number.MAX_SAFE_INTEGER) {
    throw new Error("Telegram update ID was invalid");
  }
  return { updateId: value.update_id, message: telegramPrivateMessage(value) };
}

function onboardingReply(message: TelegramPrivateMessage, users: TelegramAuthUser[]): string {
  const configuredUser = users.find((user) => user.chatId === message.chatId);
  const telegramLabel = message.telegramUsername ? ` (@${message.telegramUsername})` : "";
  return configuredUser
    ? [
        "✅ Finance Dash connected",
        "",
        `Hi ${message.firstName}. You’re connected as ${configuredUser.username}.`,
        "Sign-in codes will arrive in this private chat."
      ].join("\n")
    : [
        "👋 Connect Finance Dash",
        "",
        `Hi ${message.firstName}${telegramLabel}.`,
        `Chat ID: ${message.chatId}`,
        "",
        "Send this chat ID and your requested Finance Dash username to a dashboard administrator."
      ].join("\n");
}

export async function pollTelegramUpdates(
  env: WorkerEnv & { TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON?: string; TELEGRAM_MEDIA_SPEND_USERS_JSON?: string },
  offset: number,
  dependencies: TelegramPollingDependencies = {}
): Promise<{ nextOffset: number; processed: number }> {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Telegram update offset was invalid");
  const administratorUsers = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON);
  const transactionReviewerUsers = env.TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON?.trim()
    ? parseTelegramAuthUsers(env.TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON)
    : [];
  const mediaSpendUsers = env.TELEGRAM_MEDIA_SPEND_USERS_JSON?.trim()
    ? parseTelegramAuthUsers(env.TELEGRAM_MEDIA_SPEND_USERS_JSON)
    : [];
  if (!administratorUsers || !transactionReviewerUsers || !mediaSpendUsers) throw new Error("Telegram user mapping was invalid");
  const users = [...administratorUsers, ...transactionReviewerUsers, ...mediaSpendUsers];
  if (
    new Set(users.map((user) => user.normalizedUsername)).size !== users.length
    || new Set(users.map((user) => user.chatId)).size !== users.length
  ) {
    throw new Error("Telegram user mapping was invalid");
  }
  const commandAdministratorNames = new Set(
    parseTelegramCommandUsers(env.TELEGRAM_COMMAND_ADMIN_USERS, "TELEGRAM_COMMAND_ADMIN_USERS")
      .map(normalizeFinanceUsername)
  );
  const commandReadOnlyNames = new Set(
    parseTelegramCommandUsers(env.TELEGRAM_COMMAND_READ_ONLY_USERS, "TELEGRAM_COMMAND_READ_ONLY_USERS")
      .map(normalizeFinanceUsername)
  );
  if ([...commandAdministratorNames].some((name) => commandReadOnlyNames.has(name))) {
    throw new Error("Telegram command administrator and read-only users overlap");
  }
  const values = await (dependencies.getUpdates ?? getTelegramUpdates)(env, offset);
  let nextOffset = offset;
  let processed = 0;

  for (const value of values) {
    const update = telegramUpdate(value);
    if (update.updateId < nextOffset) continue;
    if (update.message) {
      const configuredUser = administratorUsers.find((user) => user.chatId === update.message?.chatId);
      const role = configuredUser
        ? telegramCommandRole(configuredUser, commandAdministratorNames, commandReadOnlyNames)
        : null;
      const text = update.message.text?.trim() ?? "";
      const reply: TelegramCommandReply = configuredUser && role && /^[\\/]/u.test(text) && dependencies.handleCommand
        ? await dependencies.handleCommand(env, configuredUser, role, text, { updateId: update.updateId, sentAt: update.message.sentAt })
        : configuredUser && !role && text.startsWith("/")
          ? "You do not have Telegram command access for Finance Dash."
          : onboardingReply(update.message, users);
      if (typeof reply === "string") {
        await (dependencies.sendMessage ?? sendTelegramMessage)(env, update.message.chatId, reply);
      } else if ("messages" in reply) {
        for (const [index, message] of reply.messages.entries()) {
          await (dependencies.sendMessage ?? sendTelegramMessage)(env, update.message.chatId, message, index === 0 ? reply.copyButton : undefined);
        }
      } else {
        if (reply.text) {
          await (dependencies.sendMessage ?? sendTelegramMessage)(
            env,
            update.message.chatId,
            reply.text
          );
        }
        await (dependencies.sendDocument ?? sendTelegramDocument)(
          env,
          update.message.chatId,
          reply.document
        );
      }
    }
    nextOffset = update.updateId + 1;
    processed += 1;
  }
  return { nextOffset, processed };
}

export async function pollTelegramOnboarding(env: TelegramEnv): Promise<number> {
  if (!env.TELEGRAM_OTP_STATE) throw new Error("Telegram polling state is unavailable");
  return env.TELEGRAM_OTP_STATE.getByName("telegram-onboarding").pollOnboarding();
}

export async function telegramWebhookSecret(env: Pick<WorkerEnv, "TELEGRAM_BOT_TOKEN">): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.TELEGRAM_BOT_TOKEN), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("finance-dash-telegram-webhook-v1")))].map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function configureTelegramWebhook(env: WorkerEnv): Promise<void> {
  await telegramApi(env, "setWebhook", { url: new URL("/api/telegram/webhook", env.PUBLIC_APP_URL).toString(), secret_token: await telegramWebhookSecret(env), allowed_updates: ["message", "callback_query"], max_connections: 20, drop_pending_updates: false });
}

export async function getTelegramWebhookInfo(env: WorkerEnv): Promise<unknown> {
  return telegramApi(env, "getWebhookInfo", {});
}

export async function downloadTelegramAttachment(env: WorkerEnv, attachment: NonNullable<TelegramPrivateMessage["attachment"]>): Promise<ArrayBuffer> {
  if (attachment.size && attachment.size > TELEGRAM_DOCUMENT_LIMIT_BYTES) throw new Error("Send a document up to 10 MB");
  const result = await telegramApi(env, "getFile", { file_id: attachment.fileId });
  if (!isRecord(result) || typeof result.file_path !== "string" || !/^[a-zA-Z0-9_./-]+$/.test(result.file_path) || result.file_path.includes("..")) throw new Error("Telegram file is unavailable");
  const response = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${result.file_path}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error("Telegram file could not be downloaded");
  const { boundedBytes } = await import("./documentIntake");
  return (await boundedBytes(response.body, TELEGRAM_DOCUMENT_LIMIT_BYTES)).buffer;
}

export function configuredTelegramUser(env: WorkerEnv, message: TelegramPrivateMessage): { user: TelegramAuthUser; role: TelegramCommandRole } | null {
  const user = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON)?.find(user => user.chatId === message.chatId);
  if (!user) return null;
  const role = telegramCommandRole(user, new Set(parseTelegramCommandUsers(env.TELEGRAM_COMMAND_ADMIN_USERS, "TELEGRAM_COMMAND_ADMIN_USERS").map(normalizeFinanceUsername)), new Set(parseTelegramCommandUsers(env.TELEGRAM_COMMAND_READ_ONLY_USERS, "TELEGRAM_COMMAND_READ_ONLY_USERS").map(normalizeFinanceUsername)));
  return role ? { user, role } : null;
}

export async function prepareTelegramReply(env: WorkerEnv, update: TelegramUpdate, dependencies: {
  handleCommand: TelegramCommandHandler;
  handleAttachment: (env: WorkerEnv, user: TelegramAuthUser, message: TelegramPrivateMessage) => Promise<TelegramCommandReply>;
  handleReceivables?: (env: WorkerEnv, user: TelegramAuthUser, role: TelegramCommandRole, message: TelegramPrivateMessage) => Promise<string | null>;
}): Promise<{ chatId: string; reply: TelegramCommandReply } | null> {
  const message = update.message; if (!message) return null;
  const account = configuredTelegramUser(env, message);
  const text = message.text?.trim() ?? "";
  let reply: TelegramCommandReply;
  if (!account) reply = onboardingReply(message, parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON) ?? []);
  else if (dependencies.handleReceivables && (reply = await dependencies.handleReceivables(env, account.user, account.role, message) ?? "")) { }
  else if (message.attachment) {
    reply = account.role === "administrator" && ["ali", "ali m"].includes(account.user.normalizedUsername)
      ? await dependencies.handleAttachment(env, account.user, message)
      : "Document uploads are available to Ali and Ali M only.";
  } else if (text) {
    await telegramApi(env, "sendChatAction", { chat_id: message.chatId, action: "typing" }).catch(() => undefined);
    reply = await dependencies.handleCommand(env, account.user, account.role, /^[\\/]/u.test(text) ? text : `/ask ${text}`, { updateId: update.updateId, sentAt: message.sentAt });
  } else reply = "Send a question, or attach a receipt or invoice as a PDF or image.";
  return { chatId: message.chatId, reply };
}
