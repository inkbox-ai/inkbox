/**
 * inkbox-mail/_http.ts
 *
 * Async HTTP transport (internal). Zero runtime dependencies — uses native fetch.
 */

import { parseAgentSupport } from "./error-guidance.js";
import { observeResponse, notifyResponseObservers, type ResponseObserver } from "./response_metadata.js";

export class InkboxError extends Error {
  /** Original message request key, when this error came from a send. */
  idempotencyKey?: string;
  constructor(message: string) {
    super(message);
    this.name = "InkboxError";
  }
}

export class InkboxVaultKeyError extends InkboxError {
  constructor(message: string) {
    super(message);
    this.name = "InkboxVaultKeyError";
  }
}

/** @internal Validate the API's 1–255 character idempotency-key contract. */
export function validateIdempotencyKey(key: string): void {
  const length = Array.from(key).length;
  if (length < 1 || length > 255) {
    throw new RangeError("idempotencyKey must contain between 1 and 255 characters");
  }
}

/**
 * Thrown when connecting fails or a response body is interrupted.
 * `cause` carries the underlying fetch error.
 */
export class InkboxConnectionError extends InkboxError {
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "InkboxConnectionError";
    this.cause = cause;
  }
}

/** Thrown when a direct mailbox import upload returns an error response. */
export class MailImportUploadError extends InkboxError {
  readonly statusCode: number | null;
  readonly detail: string;

  constructor(statusCode: number | null, detail: string) {
    const prefix = statusCode === null ? "transport error" : `HTTP ${statusCode}`;
    super(`Import upload failed (${prefix}): ${detail}`);
    this.name = "MailImportUploadError";
    this.statusCode = statusCode;
    this.detail = detail;
  }
}

export type InkboxAPIErrorDetail = string | Record<string, unknown>;

export class InkboxAPIError extends InkboxError {
  readonly statusCode: number;
  readonly detail: InkboxAPIErrorDetail;
  /** Parsed delta-seconds value from `Retry-After`, when supplied. */
  readonly retryAfterSeconds: number | null;
  /** Support Agent escalation instructions supplied by the API. */
  agentSupport: string | null;

  constructor(
    statusCode: number,
    detail: InkboxAPIErrorDetail,
    retryAfter: string | number | null = null,
    agentSupport: string | null = null,
  ) {
    super(`HTTP ${statusCode}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
    this.name = "InkboxAPIError";
    this.statusCode = statusCode;
    this.detail = detail;
    this.agentSupport = agentSupport;
    const parsed = retryAfter === null ? Number.NaN : Number(retryAfter);
    this.retryAfterSeconds = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
}

export class DuplicateContactRuleError extends InkboxAPIError {
  readonly existingRuleId: string;

  constructor(statusCode: number, detail: Record<string, unknown>) {
    super(statusCode, detail);
    this.name = "DuplicateContactRuleError";
    this.existingRuleId = String(detail["existing_rule_id"]);
  }
}

export class RedundantContactAccessGrantError extends InkboxAPIError {
  readonly error: string;
  readonly detailMessage: string;

  constructor(statusCode: number, detail: Record<string, unknown>) {
    super(statusCode, detail);
    this.name = "RedundantContactAccessGrantError";
    this.error = String(detail["error"] ?? "redundant_grant");
    this.detailMessage = String(detail["detail"] ?? "");
  }
}

export class RecipientBlockedError extends InkboxAPIError {
  /** UUID of the matched rule, or `null` if blocked by `filter_mode` default. */
  readonly matchedRuleId: string | null;
  readonly address: string;
  readonly reason: string;

  constructor(statusCode: number, detail: Record<string, unknown>) {
    super(statusCode, detail);
    this.name = "RecipientBlockedError";
    const raw = detail["matched_rule_id"];
    this.matchedRuleId = raw === null || raw === undefined ? null : String(raw);
    this.address = String(detail["address"] ?? "");
    this.reason = String(detail["reason"] ?? "");
  }
}

/**
 * Thrown on 402 when an outbound send would push a mailbox past its plan's
 * storage cap. Raised by `messages.send`, `messages.replyAll`, and
 * `messages.forward`.
 *
 * Free space by deleting messages (`messages.delete`) or whole threads
 * (`threads.delete`) — reclaim is immediate — or upgrade the plan.
 */
export class StorageLimitExceededError extends InkboxAPIError {
  /** Console billing page to raise the cap. */
  readonly upgradeUrl: string;
  /** The cap that was hit, in bytes. Binary units — divide by 1024, label GiB/MiB. */
  readonly limitBytes: number | null;
  /** Alias of `message`, for symmetry with the sibling structured errors. */
  readonly detailMessage: string;

  constructor(statusCode: number, detail: Record<string, unknown>) {
    super(statusCode, detail);
    this.name = "StorageLimitExceededError";
    // The server's sentence is the useful one here; the base class's
    // "HTTP 402: {json}" is not worth printing.
    const serverMessage = String(detail["message"] ?? "");
    if (serverMessage) this.message = serverMessage;
    this.detailMessage = serverMessage;
    this.upgradeUrl = String(detail["upgrade_url"] ?? "");
    const raw = detail["limit_bytes"];
    this.limitBytes = raw === null || raw === undefined ? null : Number(raw);
  }
}

/** Thrown when an organization has reached its dedicated iMessage number quota. */
export class DedicatedIMessageNumberQuotaExceededError extends InkboxAPIError {
  readonly numberType: string;
  readonly limit: number;
  readonly current: number;
  readonly upgradeUrl: string;
  readonly contactEmail: string;
  readonly detailMessage: string;

  constructor(statusCode: number, detail: Record<string, unknown>) {
    super(statusCode, detail);
    this.name = "DedicatedIMessageNumberQuotaExceededError";
    this.numberType = String(detail["number_type"] ?? "");
    this.limit = Number(detail["limit"] ?? 0);
    this.current = Number(detail["current"] ?? 0);
    this.upgradeUrl = String(detail["upgrade_url"] ?? "");
    this.contactEmail = String(detail["contact_email"] ?? "");
    this.detailMessage = String(detail["message"] ?? "");
    if (this.detailMessage) this.message = this.detailMessage;
  }
}

/** Thrown when a requested dedicated iMessage number is not yet available. */
export class DedicatedIMessageNumberInventoryPendingError extends InkboxAPIError {
  readonly numberType: string;
  readonly retryAfterSeconds: number;
  readonly detailMessage: string;

  constructor(
    statusCode: number,
    detail: Record<string, unknown>,
    retryAfterHeader: string | null,
  ) {
    super(statusCode, detail);
    this.name = "DedicatedIMessageNumberInventoryPendingError";
    this.numberType = String(detail["number_type"] ?? "");
    const headerSeconds = retryAfterHeader === null ? Number.NaN : Number(retryAfterHeader);
    const detailSeconds = Number(detail["retry_after_seconds"] ?? 0);
    this.retryAfterSeconds = Number.isFinite(headerSeconds) && headerSeconds >= 0
      ? headerSeconds
      : detailSeconds;
    this.detailMessage = String(detail["message"] ?? "");
    if (this.detailMessage) this.message = this.detailMessage;
  }
}

/** Thrown when the organization's daily mailbox-import job quota is spent. */
export class MailImportQuotaExceededError extends InkboxAPIError {
  /** Seconds to wait before creating another import job, or null when unknown. */
  readonly retryAfterSeconds: number | null;
  readonly detailMessage: string;

  constructor(
    statusCode: number,
    detail: Record<string, unknown>,
    retryAfterHeader: string | null,
  ) {
    super(statusCode, detail);
    this.name = "MailImportQuotaExceededError";
    const headerSeconds = retryAfterHeader === null ? Number.NaN : Number(retryAfterHeader);
    this.retryAfterSeconds = Number.isFinite(headerSeconds) && headerSeconds >= 0
      ? headerSeconds
      : null;
    this.detailMessage = String(detail["message"] ?? "");
    if (this.detailMessage) this.message = this.detailMessage;
  }
}

/** Thrown when an idempotency key is reused with a different request. */
export class IdempotencyKeyReusedError extends InkboxAPIError {
  readonly detailMessage: string;

  constructor(statusCode: number, detail: Record<string, unknown>) {
    super(statusCode, detail);
    this.name = "IdempotencyKeyReusedError";
    this.detailMessage = String(detail["message"] ?? "");
    if (this.detailMessage) this.message = this.detailMessage;
  }
}

/**
 * Thrown on 409 when a WhatsApp recipient has not messaged the agent's number yet.
 * WhatsApp never starts a conversation by default: wait for the recipient's
 * message, then reply. Do not retry with a new idempotency key.
 */
export class WhatsAppAwaitingInboundError extends InkboxAPIError {
  readonly detailMessage: string;
  /** When a retry can succeed (`"recipient_message"`). */
  readonly retryCondition: string;

  constructor(statusCode: number, detail: Record<string, unknown>) {
    super(statusCode, detail);
    this.name = "WhatsAppAwaitingInboundError";
    this.detailMessage = String(detail["message"] ?? "");
    this.retryCondition = String(detail["retry_condition"] ?? "recipient_message");
    if (this.detailMessage) this.message = this.detailMessage;
  }
}

/**
 * Thrown on 403 when an agent key changes a public or inbound URL on an identity
 * whose `urlManagement` is `"owner_only"`. Only an admin API key or a console
 * user can make that change.
 */
export class UrlManagementOwnerOnlyError extends InkboxAPIError {
  constructor(statusCode: number, detail: InkboxAPIErrorDetail, agentSupport: string | null = null) {
    super(statusCode, detail, null, agentSupport);
    this.name = "UrlManagementOwnerOnlyError";
  }
}

function errorCode(detail: InkboxAPIErrorDetail): string | undefined {
  if (typeof detail === "string") return detail;
  const code = detail?.["error"] ?? detail?.["code"];
  return typeof code === "string" ? code : undefined;
}

function raiseForErrorResponse(
  status: number,
  rawDetail: InkboxAPIErrorDetail,
  headers?: Headers,
  agentSupport: string | null = null,
): never {
  const guided = <T extends InkboxAPIError>(error: T): T => {
    error.agentSupport = agentSupport;
    return error;
  };
  if (status === 409 && typeof rawDetail === "object" && rawDetail !== null) {
    if (rawDetail["error"] === "idempotency_key_reused") {
      throw guided(new IdempotencyKeyReusedError(status, rawDetail));
    }
    if (rawDetail["error"] === "whatsapp_awaiting_inbound") {
      throw guided(new WhatsAppAwaitingInboundError(status, rawDetail));
    }
    if ("existing_rule_id" in rawDetail) {
      throw guided(new DuplicateContactRuleError(status, rawDetail));
    }
    if (rawDetail["error"] === "redundant_grant") {
      throw guided(new RedundantContactAccessGrantError(status, rawDetail));
    }
  }
  if (status === 403 && errorCode(rawDetail) === "url_management_owner_only") {
    throw new UrlManagementOwnerOnlyError(status, rawDetail, agentSupport);
  }
  if (
    status === 403
    && typeof rawDetail === "object"
    && rawDetail !== null
    && rawDetail["error"] === "recipient_blocked"
  ) {
    throw guided(new RecipientBlockedError(status, rawDetail));
  }
  // Older servers send a plain-string 402 detail; those fall through to the
  // generic error rather than being mistyped.
  if (
    status === 402
    && typeof rawDetail === "object"
    && rawDetail !== null
    && rawDetail["error"] === "storage_limit_exceeded"
  ) {
    throw guided(new StorageLimitExceededError(status, rawDetail));
  }
  if (
    status === 402
    && typeof rawDetail === "object"
    && rawDetail !== null
    && rawDetail["error"] === "dedicated_imessage_number_quota_exceeded"
  ) {
    throw guided(new DedicatedIMessageNumberQuotaExceededError(status, rawDetail));
  }
  if (
    status === 503
    && typeof rawDetail === "object"
    && rawDetail !== null
    && rawDetail["error"] === "dedicated_imessage_number_inventory_pending"
  ) {
    throw guided(new DedicatedIMessageNumberInventoryPendingError(
      status,
      rawDetail,
      headers?.get("Retry-After") ?? null,
    ));
  }
  if (
    status === 429
    && typeof rawDetail === "object"
    && rawDetail !== null
    && rawDetail["error"] === "mail_import_quota_exceeded"
  ) {
    throw guided(new MailImportQuotaExceededError(
      status,
      rawDetail,
      headers?.get("Retry-After") ?? null,
    ));
  }
  throw new InkboxAPIError(
    status,
    rawDetail,
    headers?.get("Retry-After") ?? null,
    agentSupport,
  );
}

/** NODE_USE_ENV_PROXY exists on Node 22.21+ within the 22.x line, and 24+. */
export function nodeSupportsEnvProxy(version: string): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major >= 24 || (major === 22 && minor >= 21);
}

// Node's fetch ignores HTTP(S)_PROXY/NO_PROXY unless NODE_USE_ENV_PROXY is
// set, so behind a mandatory proxy every request dies with a bare
// "fetch failed". Point the user at the fix — unless env-proxying is
// plausibly active: a proxy dispatcher was installed for this process
// (INKBOX_ENV_PROXY_ACTIVE, set by the Inkbox CLI), or the flag is set on a
// Node new enough to honor it. A flag pre-baked into the environment of an
// older Node does nothing, so it must not silence the hint.
function proxyHint(): string {
  const env = typeof process === "undefined" ? undefined : process.env;
  if (!env || env.INKBOX_ENV_PROXY_ACTIVE) return "";
  const vars = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"];
  if (!vars.some((name) => env[name])) return "";
  const flag = env.NODE_USE_ENV_PROXY;
  if (flag === "0") return ""; // explicit opt-out — the user knows the mechanism
  const nodeVersion = process.versions?.node ?? "";
  if (flag) {
    if (nodeSupportsEnvProxy(nodeVersion)) return "";
    return (
      " NODE_USE_ENV_PROXY is set, but this Node version ignores it"
      + ` (supported on Node 22.21+ / 24+; running ${nodeVersion}) — upgrade`
      + " Node or configure a proxy-aware fetch dispatcher (e.g. undici's"
      + " EnvHttpProxyAgent)."
    );
  }
  return (
    " Proxy environment variables are set, but Node's fetch ignores them by"
    + " default — run with NODE_USE_ENV_PROXY=1 (Node 22.21+ / 24+) or"
    + " configure a proxy-aware fetch dispatcher (e.g. undici's"
    + " EnvHttpProxyAgent) on older versions."
  );
}

/** @internal Read the `detail` of an error response. */
export async function readErrorEnvelope(resp: Response): Promise<{
  detail: InkboxAPIErrorDetail;
  agentSupport: string | null;
}> {
  try {
    const parsed = (await resp.json()) as { detail?: unknown; error?: unknown; agent_support?: unknown };
    // Computer endpoints wrap their error as {"error": {"code": ...}}.
    const d = parsed?.detail ?? (typeof parsed?.error === "object" ? parsed.error : undefined);
    const agentSupport = parseAgentSupport(parsed?.agent_support);
    if (d === undefined || d === null) return { detail: resp.statusText, agentSupport };
    if (typeof d === "string") return { detail: d, agentSupport };
    if (typeof d === "object") return { detail: d as Record<string, unknown>, agentSupport };
    return { detail: String(d), agentSupport };
  } catch {
    return { detail: resp.statusText, agentSupport: null };
  }
}

type ParamValue = string | number | boolean;
type Params = Record<string, ParamValue | readonly ParamValue[] | undefined | null>;

export interface RawHttpResponse<T> {
  data: T;
  headers: Headers;
}

type StoredCookie = {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  expiresAt: number | null;
};

export class CookieJar {
  private readonly cookies = new Map<string, StoredCookie>();

  getHeaderValue(url: string): string | undefined {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname || "/";
    const now = Date.now();
    const matches: string[] = [];

    for (const [key, cookie] of this.cookies.entries()) {
      if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
        this.cookies.delete(key);
        continue;
      }
      if (cookie.secure && parsed.protocol !== "https:") {
        continue;
      }
      if (cookie.hostOnly) {
        if (host !== cookie.domain) continue;
      } else if (!hostMatches(host, cookie.domain)) {
        continue;
      }
      if (!pathMatches(path, cookie.path)) {
        continue;
      }
      matches.push(`${cookie.name}=${cookie.value}`);
    }

    return matches.length > 0 ? matches.join("; ") : undefined;
  }

  storeFromResponse(url: string, resp: Response): void {
    for (const header of getSetCookieHeaders(resp)) {
      const cookie = parseSetCookie(url, header);
      if (!cookie) continue;
      const key = cookieKey(cookie);
      if (cookie.expiresAt !== null && cookie.expiresAt <= Date.now()) {
        this.cookies.delete(key);
        continue;
      }
      this.cookies.set(key, cookie);
    }
  }
}

function cookieKey(cookie: StoredCookie): string {
  return `${cookie.domain}|${cookie.path}|${cookie.name}`;
}

function getSetCookieHeaders(resp: Response): string[] {
  if (!resp.headers) return [];

  const headers = resp.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }

  const single = resp.headers.get("set-cookie");
  return single ? [single] : [];
}

function parseSetCookie(url: string, header: string): StoredCookie | null {
  const parts = header.split(";").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const eq = parts[0].indexOf("=");
  if (eq <= 0) return null;

  const requestUrl = new URL(url);
  const cookie: StoredCookie = {
    name: parts[0].slice(0, eq).trim(),
    value: parts[0].slice(eq + 1).trim(),
    domain: requestUrl.hostname.toLowerCase(),
    hostOnly: true,
    path: defaultPath(requestUrl.pathname),
    secure: false,
    expiresAt: null,
  };

  for (const attr of parts.slice(1)) {
    const attrEq = attr.indexOf("=");
    const key = (attrEq === -1 ? attr : attr.slice(0, attrEq)).trim().toLowerCase();
    const value = attrEq === -1 ? "" : attr.slice(attrEq + 1).trim();

    if (key === "domain" && value) {
      cookie.domain = value.replace(/^\./, "").toLowerCase();
      cookie.hostOnly = false;
    } else if (key === "path" && value.startsWith("/")) {
      cookie.path = value;
    } else if (key === "secure") {
      cookie.secure = true;
    } else if (key === "max-age") {
      const seconds = Number.parseInt(value, 10);
      if (!Number.isNaN(seconds)) cookie.expiresAt = Date.now() + (seconds * 1000);
    } else if (key === "expires") {
      const timestamp = Date.parse(value);
      if (!Number.isNaN(timestamp)) cookie.expiresAt = timestamp;
    }
  }

  return cookie;
}

function defaultPath(pathname: string): string {
  if (!pathname || pathname === "/" || !pathname.startsWith("/")) return "/";
  const idx = pathname.lastIndexOf("/");
  return idx <= 0 ? "/" : pathname.slice(0, idx);
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  return cookiePath.endsWith("/") || requestPath.charAt(cookiePath.length) === "/";
}

export class HttpTransport {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly cookieJar: CookieJar;
  private readonly userAgent?: string;

  constructor(
    apiKey: string,
    baseUrl: string,
    timeoutMs: number = 30_000,
    cookieJar?: CookieJar,
    userAgent?: string,
    private readonly onResponse?: ResponseObserver,
    private readonly collectMetadata?: ResponseObserver,
  ) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.timeoutMs = timeoutMs;
    this.cookieJar = cookieJar ?? new CookieJar();
    this.userAgent = userAgent;
  }

  /** @internal Share authentication and cookies, but isolate metadata collection. */
  scoped(collector: ResponseObserver): HttpTransport {
    return new HttpTransport(this.apiKey, this.baseUrl, this.timeoutMs, this.cookieJar, this.userAgent, this.onResponse, collector);
  }

  /** @internal Forward metadata from protocol-specific HTTP requests. */
  get responseObserver(): ResponseObserver {
    return (metadata) => notifyResponseObservers(metadata, this.collectMetadata, this.onResponse);
  }

  async *streamEvents<T>(path:string,after?:string,signal?:AbortSignal):AsyncGenerator<T> {
    const url=`${this.baseUrl}${path}${after ? `?after=${encodeURIComponent(after)}` : ""}`;
    const headers:Record<string,string>={"X-API-Key":this.apiKey,Accept:"text/event-stream"};
    if(this.userAgent)headers["User-Agent"]=this.userAgent;
    const cookie=this.cookieJar.getHeaderValue(url);if(cookie)headers.Cookie=cookie;
    const response=await fetch(url,{headers,signal,redirect:"error"});
    this.cookieJar.storeFromResponse(url,response);
    await observeResponse(response,url,"GET",this.collectMetadata,this.onResponse);
    if(!response.ok){const error=await readErrorEnvelope(response);raiseForErrorResponse(response.status,error.detail,response.headers,error.agentSupport);}
    if(!response.body)throw new Error("Event stream unavailable");
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let buffer="",data:string[]=[],size=0,eventType="";
    try {
      while(true){
        const {done,value}=await reader.read();if(done)return;
        buffer+=decoder.decode(value,{stream:true});
        if(buffer.length+size>1048576)throw new Error("Event frame exceeds limit");
        let newline:number;
        while((newline=buffer.indexOf("\n"))>=0){
          const line=buffer.slice(0,newline).replace(/\r$/,"");buffer=buffer.slice(newline+1);
          if(!line){
            if(data.length){
              const payload=JSON.parse(data.join("\n"));
              if(eventType==="stream.reset")raiseForErrorResponse(payload.status ?? 410,payload);
              yield payload as T;
            }
            data=[];size=0;eventType="";
          }
          else if(line.startsWith("event:"))eventType=line.slice(6).trim();
          else if(line.startsWith("data:")){const part=line.slice(5).replace(/^ /,"");data.push(part);size+=part.length;}
        }
      }
    } finally {await reader.cancel();reader.releaseLock();}
  }

  async get<T>(path: string, params?: Params, opts?: { timeoutMs?: number; headers?: Record<string, string> }): Promise<T> {
    return this.request<T>("GET", path, { params, timeoutMs: opts?.timeoutMs, headers: opts?.headers });
  }

  async post<T>(
    path: string,
    body?: unknown,
    opts?: { timeoutMs?: number; params?: Params; headers?: Record<string, string> },
  ): Promise<T> {
    return this.request<T>("POST", path, {
      body,
      params: opts?.params,
      timeoutMs: opts?.timeoutMs,
      headers: opts?.headers,
    });
  }

  /**
   * POST one file as multipart/form-data. JSON response.
   *
   * Used for media uploads.
   */
  async postMultipart<T>(
    path: string,
    file: {
      fieldName: string;
      filename: string;
      content: Uint8Array | Blob;
      contentType: string;
    },
    opts?: { params?: Params },
  ): Promise<T> {
    const form = new FormData();
    const blob = file.content instanceof Blob
      ? file.content
      : new Blob([file.content as BlobPart], { type: file.contentType });
    form.append(file.fieldName, blob, file.filename);
    return this.request<T>("POST", path, { formBody: form, params: opts?.params });
  }

  async put<T>(path: string, body: unknown, opts?: { timeoutMs?: number; headers?: Record<string,string> }): Promise<T> {
    return this.request<T>("PUT", path, { body, timeoutMs: opts?.timeoutMs, headers: opts?.headers });
  }

  async patch<T>(
    path: string,
    body: unknown,
    opts?: { timeoutMs?: number; headers?: Record<string, string> },
  ): Promise<T> {
    return this.request<T>("PATCH", path, {
      body,
      timeoutMs: opts?.timeoutMs,
      headers: opts?.headers,
    });
  }

  async delete(
    path: string,
    opts?: { timeoutMs?: number; params?: Params; headers?: Record<string, string> },
  ): Promise<void> {
    await this.request<void>("DELETE", path, {
      params: opts?.params,
      timeoutMs: opts?.timeoutMs,
      headers: opts?.headers,
    });
  }

  /**
   * `DELETE` that returns a parsed JSON body.
   *
   * Used by endpoints (e.g. tunnels) that respond with a representation
   * of the deleted resource rather than 204 No Content.
   */
  async deleteWithResponse<T>(
    path: string,
    opts?: { body?: unknown; timeoutMs?: number; params?: Params; headers?: Record<string, string> },
  ): Promise<T> {
    return this.request<T>("DELETE", path, {
      body: opts?.body,
      params: opts?.params,
      timeoutMs: opts?.timeoutMs,
      headers: opts?.headers,
    });
  }

  /**
   * POST a raw body with a caller-supplied Content-Type. JSON response.
   *
   * Used for non-JSON payloads like vCard imports.
   */
  async postRaw<T>(
    path: string,
    body: string | Uint8Array,
    contentType: string,
    opts?: { headers?: Record<string, string> },
  ): Promise<T> {
    return this.request<T>("POST", path, {
      rawBody: body,
      contentType,
      headers: opts?.headers,
    });
  }

  /** PUT a raw body with a caller-supplied Content-Type. JSON response. */
  async putRaw<T>(
    path: string,
    body: string | Uint8Array,
    contentType: string,
    opts?: { params?: Params; headers?: Record<string, string> },
  ): Promise<T> {
    return this.request<T>("PUT", path, {
      rawBody: body,
      contentType,
      params: opts?.params,
      headers: opts?.headers,
    });
  }

  /**
   * GET a non-JSON response as text.
   *
   * Used for vCard export and similar text endpoints.
   */
  async getText(path: string, accept: string, params?: Params): Promise<string> {
    return this.request<string>("GET", path, { params, accept, rawResponse: "text" });
  }

  /** GET a binary response together with its response headers. */
  async getBytes(path: string, params?: Params): Promise<RawHttpResponse<Uint8Array>> {
    return this.request<RawHttpResponse<Uint8Array>>("GET", path, {
      params,
      accept: "*/*",
      rawResponse: "bytes",
    });
  }

  private async request<T>(
    method: string,
    path: string,
    opts: {
      params?: Params;
      body?: unknown;
      rawBody?: string | Uint8Array;
      formBody?: FormData;
      contentType?: string;
      accept?: string;
      rawResponse?: "text" | "bytes";
      timeoutMs?: number;
      headers?: Record<string, string>;
    } = {},
  ): Promise<T> {
    let url = `${this.baseUrl}${path}`;

    if (opts.params) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.params)) {
        if (Array.isArray(v)) {
          for (const item of v) qs.append(k, String(item));
        } else if (v !== undefined && v !== null) {
          qs.set(k, String(v));
        }
      }
      const s = qs.toString();
      if (s) url += `?${s}`;
    }

    const headers: Record<string, string> = {
      "X-API-Key": this.apiKey,
      Accept: opts.accept ?? "application/json",
    };
    if (this.userAgent) {
      headers["User-Agent"] = this.userAgent;
    }
    if (opts.headers) {
      Object.assign(headers, opts.headers);
    }
    const cookieHeader = this.cookieJar.getHeaderValue(url);
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }

    let bodyPayload: string | Uint8Array | FormData | undefined;
    if (opts.formBody !== undefined) {
      // No explicit Content-Type — fetch sets the multipart boundary.
      bodyPayload = opts.formBody;
    } else if (opts.rawBody !== undefined) {
      headers["Content-Type"] = opts.contentType ?? "application/octet-stream";
      bodyPayload = opts.rawBody;
    } else if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyPayload = JSON.stringify(opts.body);
    }

    const controller = new AbortController();
    const effectiveTimeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);

    let resp: Response;
    try {
      resp = await fetch(url, {
        method,
        headers,
        body: bodyPayload as BodyInit | undefined,
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) throw err;
      // Node wraps the real error (ECONNREFUSED, ENOTFOUND, …) in a bare
      // TypeError("fetch failed") whose cause holds the useful message.
      const cause = err instanceof Error ? err.cause : undefined;
      const reason =
        cause instanceof Error && cause.message
          ? cause.message
          : err instanceof Error
            ? err.message
            : String(err);
      throw new InkboxConnectionError(
        `Request to ${url} failed: ${reason}.${proxyHint()}`,
        err,
      );
    } finally {
      clearTimeout(timer);
    }

    this.cookieJar.storeFromResponse(url, resp);
    await observeResponse(resp, url, method, this.collectMetadata, this.onResponse);

    if (!resp.ok) {
      const envelope = await readErrorEnvelope(resp);
      raiseForErrorResponse(resp.status, envelope.detail, resp.headers, envelope.agentSupport);
    }

    if (resp.status === 204) {
      return undefined as T;
    }

    try {
      if (opts.rawResponse === "text") {
        return (await resp.text()) as unknown as T;
      }

      if (opts.rawResponse === "bytes") {
        const data = new Uint8Array(await resp.arrayBuffer());
        return { data, headers: resp.headers } as T;
      }

      return await resp.json() as T;
    } catch (err) {
      // Native Node fetch uses this error for an interrupted response stream.
      if (err instanceof TypeError && err.message === "terminated") {
        throw new InkboxConnectionError(`Response from ${url} was interrupted.`, err);
      }
      throw err;
    }
  }
}
