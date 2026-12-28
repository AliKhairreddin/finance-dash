/* eslint-disable */
// Worker bindings mirror wrangler.jsonc and .env.example. Runtime declarations stay
// local because global Cloudflare DOM types conflict with the browser application.
interface Fetcher {
	fetch(request: Request): Promise<Response>;
}

interface BrowserRun {
	fetch: typeof fetch;
	quickAction(
		name: "screenshot",
		options: {
			url?: string;
			html?: string;
			addScriptTag?: Array<{ content: string }>;
			waitForSelector?: { selector: string; timeout?: number };
			selector?: string;
			cacheTTL?: number;
			cookies?: Array<{
				name: string;
				value: string;
				domain: string;
				path?: string;
				httpOnly?: boolean;
				secure?: boolean;
				sameSite?: "Strict" | "Lax" | "None";
			}>;
			viewport?: { width: number; height: number };
			gotoOptions?: { waitUntil?: string; timeout?: number };
			screenshotOptions?: { type?: "png" | "jpeg" | "webp"; fullPage?: boolean };
		}
	): Promise<Response>;
}

interface DurableObjectTransaction {
	get<T>(key: string): Promise<T | undefined>;
	list<T>(options?: { prefix?: string; limit?: number; startAfter?: string }): Promise<Map<string, T>>;
	put<T>(key: string, value: T): Promise<void>;
	delete(key: string): Promise<boolean>;
	setAlarm(scheduledTime: number | Date): Promise<void>;
	deleteAlarm(): Promise<void>;
}
interface DurableObjectStorage extends DurableObjectTransaction {
	transaction<T>(closure: (storage: DurableObjectTransaction) => Promise<T>): Promise<T>;
}
interface SqliteObjectStorage extends DurableObjectStorage {
	readonly kv: {
		get<T>(key: string): T | undefined;
		put<T>(key: string, value: T): void;
		delete(key: string): boolean;
	};
}

interface DurableObjectState {
	readonly storage: DurableObjectStorage;
}

interface DurableObjectNamespace<T> {
	getByName(name: string): T;
}
interface DurableObjectId { toString(): string }
interface LoginCodeNamespace extends DurableObjectNamespace<import("./worker/index").StatementsTestCode> {
	newUniqueId(): DurableObjectId;
	idFromString(id: string): DurableObjectId;
	get(id: DurableObjectId): import("./worker/index").StatementsTestCode;
}

declare module "cloudflare:workers" {
	export class DurableObject<Env = WorkerEnv> {
		protected readonly ctx: DurableObjectState;
		protected readonly env: Env;
		constructor(ctx: DurableObjectState, env: Env);
	}
}

interface ExecutionContext {
	waitUntil(promise: Promise<unknown>): void;
}

interface ScheduledController {
	readonly scheduledTime: number;
	readonly cron: string;
	noRetry(): void;
}

interface ForwardableEmailMessage {
  readonly from: string;
  readonly to: string;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
  readonly headers: Headers;
  setReject(reason: string): void;
}
interface ExportedHandler<Env> {
  email?(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): void | Promise<void>;
	fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response>;
	scheduled?(controller: ScheduledController, env: Env, ctx: ExecutionContext): void | Promise<void>;
}
interface __BaseEnv_WorkerEnv {
  CF_VERSION_METADATA?: { id: string; tag: string; timestamp: string };
  TOPUP_TELEGRAM_CHAT_ID: string;
  TOPUP_WAGNER_CHAT_ID: string;
  TELEGRAM_TOPUP_USERS_JSON?: string;
  TOPUP_REVOLUT_DN_ACCOUNT_ID?: string;
  TOPUP_REVOLUT_LMD_ACCOUNT_ID?: string;
  SLASH_CARD_ALERTS: DurableObjectNamespace<import("./worker/index").SlashCardAlerts>;
  PARTNER_UPDATES: DurableObjectNamespace<import("./worker/index").PartnerUpdates>;
  DOCUMENT_AI_MODEL: string;
  TELEGRAM_INBOX: DurableObjectNamespace<import("./worker/index").TelegramInbox>;
	ASSETS: Fetcher;
	BROWSER: BrowserRun;
	PUBLIC_APP_URL: "https://finance.thatcanadian.dev";
	PORT: string;
	VITE_API_BASE: string;
	VITE_CONVEX_URL: string;
	CONVEX_URL: string;
	CONVEX_DEPLOYMENT: string;
	CONVEX_SERVICE_TOKEN: string;
	BANK_LEDGER_LEGACY_DISPOSITION: string;
	BANK_LEDGER_ORPHAN_ASSIGNMENT_DISPOSITION: string;
	MANAGEMENT_REPORT_IMPORT_TOKEN: string;
	AUTH_SESSION_SECRET: string;
	TELEGRAM_BOT_TOKEN: string;
	TELEGRAM_AUTH_USERS_JSON: string;
	TELEGRAM_PASSWORDLESS_USERS_JSON: string;
  DASHBOARD_FINANCE_OPERATOR_USERS?: string;
	OPENROUTER_API_KEY: string;
	ZOHO_CLIENT_ID: string;
	ZOHO_CLIENT_SECRET: string;
	ZOHO_REFRESH_TOKEN: string;
	WISE_API_TOKEN: string;
	WISE_CONNECTION_ID: string;
	WISE_PROFILE_IDS: string;
	WISE_ENVIRONMENT: string;
	MERCURY_API_TOKEN: string;
	MERCURY_COVERAGEBIRD_API_TOKEN: string;
	MERCURY_COVERAGEPRO_API_TOKEN: string;
	MERCURY_CONNECTION_ID: string;
	REVOLUT_ENVIRONMENT: string;
	REVOLUT_CONNECTION_ID: string;
	REVOLUT_CLIENT_ID: string;
	REVOLUT_ISSUER: string;
	REVOLUT_PRIVATE_KEY_PEM: string;
	REVOLUT_REFRESH_TOKEN: string;
	REVOLUT_LMD_CLIENT_ID?: string;
	REVOLUT_LMD_PRIVATE_KEY_PEM?: string;
	REVOLUT_LMD_REFRESH_TOKEN?: string;
	SLASH_API_KEY: string;
	SLASH_CONNECTION_ID: string;
	SLASH_LEGAL_ENTITY_ID: string;
	SLASH_BASE_URL: string;
	SLASH_SPEND_NOTIFICATIONS_ENABLED: string;
	SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD: string;
	SLASH_VIRTUAL_ACCOUNT_ALERT_NAMES: string;
	SLASH_VIRTUAL_ACCOUNT_ALERT_RECIPIENTS: string;
	TELEGRAM_COMMAND_ADMIN_USERS: string;
	TELEGRAM_CASH_REPORT_RECIPIENTS: string;
	TELEGRAM_SLASH_REPORT_RECIPIENTS: string;
	TELEGRAM_SLASH_CASHBACK_REPORT_RECIPIENTS: string;
	TELEGRAM_SLASH_REJECTED_CARDS_REPORT_RECIPIENTS: string;
	TELEGRAM_COMMAND_READ_ONLY_USERS: string;
	AMEX_TOKEN_URL: string;
	AMEX_CONNECTION_ID: string;
	AMEX_API_BASE_URL: string;
	AMEX_CLIENT_ID: string;
	AMEX_CLIENT_SECRET: string;
	AMEX_REFRESH_TOKEN: string;
	AMEX_ACCOUNT_IDS: string;
	AMEX_ACCOUNT_PATH_TEMPLATE: string;
	AMEX_TRANSACTIONS_PATH_TEMPLATE: string;
	AMEX_TRANSACTIONS_ITEMS_PATH: string;
	AMEX_TRANSACTIONS_NEXT_CURSOR_PATH: string;
	AMEX_TRANSACTIONS_CURSOR_PARAM: string;
	AMEX_TRANSACTIONS_PAGE_SIZE_PARAM: string;
	AMEX_TRANSACTIONS_PAGE_SIZE: string;
	MERIT_API_BASE_URL: string;
	MERIT_GET_INVOICES_PATH: string;
	MERIT_CREATE_INVOICE_PATH: string;
	MERIT_DELIVER_INVOICE_PATH: string;
	MERIT_API_ID: string;
	MERIT_API_KEY: string;
	MERIT_WRITES_ENABLED: string;
	MERIT_DEFAULT_ITEM_CODE: string;
	MERIT_DEFAULT_COUNTRY_CODE: string;
	REVENUE_TIMEZONE: string;
	KISSTERRA_TUNE_NETWORK_ID: string;
	KISSTERRA_TUNE_API_KEY: string;
	KISSTERRA_TUNE_API_BASE_URL: string;
	COINBASE_SPOT_PRICES_URL: string;
	LEMONMAX_AUTH_TOKEN: string;
	WAGNER_API_KEY: string;
	LEMONMAX_BEARER_TOKEN: string;
	LEMONMAX_SPEND_CURRENCY: string;
	LEMONMAX_SYNC_START_DATE: string;
	TELEGRAM_OTP_STATE: DurableObjectNamespace<import("./worker/index").TelegramOtpState>;
	STATEMENTS_TEST_CODES: LoginCodeNamespace;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./worker/index");
		durableNamespaces: "PartnerUpdates" | "TelegramInbox" | "TelegramOtpState" | "SlashCardAlerts" | "StatementsTestCode";
	}
	interface Env extends __BaseEnv_WorkerEnv {}
}
interface WorkerEnv extends __BaseEnv_WorkerEnv {
  OWNER_REVIEW_EMAIL?: { send(message: { to: string; cc?: string[]; from: string; subject: string; text: string; html: string }): Promise<{ messageId: string }> };
  FLEX_API_KEY?: string;
  FLEX_ORGANIZATION_ID?: string;
  FLEX_NOTIFICATIONS_ENABLED?: string;
  FLEX_BALANCE_ALERT_THRESHOLD_USD?: string;
  FLEX_CARD_ALERT_RECIPIENTS?: string;
  FLEX_BALANCE_ALERT_RECIPIENTS?: string;
}
