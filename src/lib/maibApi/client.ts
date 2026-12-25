/**
 * MAIB Business API client. Calls that exist: the OAuth token, the account
 * list, the account statement and (bookkeeping stage 4) one ordinary MDL
 * transfer + its state. A transfer created here only waits in maib business
 * for the owner's signature: nothing here can sign it. Every other transfer /
 * payment endpoint of the API (between own accounts, treasury, FX, signing) is
 * refused by the allow-list below, enforced in every POST.
 */
import type { MaibApiConfig } from "./config";
import { MaibApiError } from "./errors";
import { escapeXml, parseXml, xmlChild, xmlText, XmlParseError, type XmlNode } from "./xml";

export const MAIB_ALLOWED_API_PATHS = [
  "/api/customer-accounts-queries",
  "/api/account-statement-queries",
  /** Stage 4: one ordinary MDL transfer to a supplier (waits for a signature in maib business). */
  "/api/transfers/mdl/ordinary",
  /** Stage 4: state of transfers created above (read only). */
  "/api/transfers/state-queries",
] as const;
export type MaibApiPath = (typeof MAIB_ALLOWED_API_PATHS)[number];
export const MAIB_TRANSFER_CREATE_PATH = "/api/transfers/mdl/ordinary" satisfies MaibApiPath;
export const MAIB_TRANSFER_STATE_PATH = "/api/transfers/state-queries" satisfies MaibApiPath;

/** The bank waits up to 25 s for its back end; give it some head-room. */
export const MAIB_REQUEST_TIMEOUT_MS = 45_000;
/** Bank limits for one statement request. */
export const MAIB_MAX_ACCOUNTS_PER_REQUEST = 5;
export const MAIB_MAX_DAYS_PER_REQUEST = 31;

export interface MaibClientOptions {
  config: MaibApiConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Clock for the token cache (tests). */
  now?: () => number;
}

// ── Token ───────────────────────────────────────────────────────────────────

interface CachedToken {
  token: string;
  /** Epoch ms after which a new token is fetched (expiry − 60 s). */
  refreshAt: number;
}

const tokenCache = new Map<string, CachedToken>();

/** Tests only. */
export function resetMaibTokenCache(): void {
  tokenCache.clear();
}

function cacheKey(config: MaibApiConfig): string {
  return `${config.env}|${config.clientId}`;
}

const INVALID_KEY_ERRORS = new Set([
  "invalid_client",
  "unauthorized_client",
  "invalid_grant",
  "invalid_scope",
]);

function shortBody(body: string): string {
  return body.replace(/\s+/g, " ").trim().slice(0, 500);
}

async function doFetch(
  opts: MaibClientOptions,
  url: string,
  init: RequestInit,
  label: string,
): Promise<{ status: number; body: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? MAIB_REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal, cache: "no-store" });
    const body = await res.text();
    return { status: res.status, body };
  } catch (error) {
    const aborted =
      controller.signal.aborted ||
      (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError"));
    console.error(`[maib-api] ${label}: ${aborted ? "timeout" : "network error"}`, aborted ? "" : error);
    throw new MaibApiError("unavailable", aborted ? `${label}: timeout` : `${label}: network error`);
  } finally {
    clearTimeout(timer);
  }
}

/** Maps a non-OK HTTP answer to a MaibApiError (logs status + body, never secrets). */
function httpFailure(label: string, status: number, body: string, oauthCode: string | null = null): MaibApiError {
  console.error(`[maib-api] ${label} HTTP ${status}: ${shortBody(body) || "(empty body)"}`);
  if (oauthCode && INVALID_KEY_ERRORS.has(oauthCode)) {
    return new MaibApiError("invalid_keys", `${label}: ${oauthCode}`, { status, code: oauthCode });
  }
  if (status === 401) return new MaibApiError("invalid_keys", `${label}: HTTP 401`, { status });
  if (status === 403) return new MaibApiError("forbidden", `${label}: HTTP 403`, { status });
  if (status === 429 || status >= 500) {
    return new MaibApiError("unavailable", `${label}: HTTP ${status}`, { status });
  }
  return new MaibApiError("bank_error", `${label}: HTTP ${status}`, {
    status,
    code: oauthCode,
    bankMessage: `HTTP ${status}`,
  });
}

export async function getMaibAccessToken(opts: MaibClientOptions, forceRefresh = false): Promise<string> {
  const now = opts.now ?? Date.now;
  const key = cacheKey(opts.config);
  const cached = tokenCache.get(key);
  if (!forceRefresh && cached && now() < cached.refreshAt) return cached.token;

  const form = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: opts.config.clientId,
    client_secret: opts.config.clientSecret,
    scope: "payments_gateway",
  });
  const label = "token";
  const { status, body } = await doFetch(
    opts,
    `${opts.config.ssoBase}/connect/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: form.toString(),
    },
    label,
  );

  let json: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object") json = parsed as Record<string, unknown>;
  } catch {
    json = null;
  }
  const oauthCode = typeof json?.error === "string" ? json.error : null;

  if (status < 200 || status >= 300 || oauthCode) {
    throw httpFailure(label, status, body, oauthCode);
  }
  const token = typeof json?.access_token === "string" ? json.access_token : "";
  if (!token) {
    console.error(`[maib-api] token: answer without access_token (HTTP ${status})`);
    throw new MaibApiError("bad_response", "token: no access_token", { status });
  }
  const expiresIn = Number(json?.expires_in);
  const lifetimeS = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 300;
  tokenCache.set(key, { token, refreshAt: now() + Math.max(0, lifetimeS - 60) * 1000 });
  return token;
}

// ── XML calls ───────────────────────────────────────────────────────────────

function readXmlError(root: XmlNode): { code: string | null; message: string | null } | null {
  const err = xmlChild(root, "Error");
  if (!err) return null;
  return { code: xmlText(err, "ErrorCode"), message: xmlText(err, "ErrorMessage") };
}

/**
 * POSTs an XML body to an allow-listed API path. Retries once with a fresh
 * token on 401 (token revoked/expired early). Returns the raw XML and its root.
 */
export async function postMaibXml(
  opts: MaibClientOptions,
  path: MaibApiPath,
  xmlBody: string,
): Promise<{ raw: string; root: XmlNode }> {
  if (!(MAIB_ALLOWED_API_PATHS as readonly string[]).includes(path)) {
    throw new Error(`MAIB API path not allowed: ${path}`);
  }
  // Creating a transfer must never be retried (401 retry below): see postMaibXmlOnce.
  if (path === MAIB_TRANSFER_CREATE_PATH) throw new Error(`MAIB API path needs postMaibXmlOnce: ${path}`);
  const label = path;
  let attempt = 0;
  for (;;) {
    const token = await getMaibAccessToken(opts, attempt > 0);
    const { status, body } = await doFetch(
      opts,
      `${opts.config.apiBase}${path}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/xml",
          Accept: "application/xml",
          Authorization: `Bearer ${token}`,
        },
        body: xmlBody,
      },
      label,
    );
    if (status === 401 && attempt === 0) {
      attempt += 1;
      continue;
    }

    let root: XmlNode | null = null;
    if (body.trim().startsWith("<")) {
      try {
        root = parseXml(body);
      } catch (e) {
        if (!(e instanceof XmlParseError)) throw e;
        root = null;
      }
    }
    // A bank-side <Error> wins over the HTTP status (it can come with 200 or 4xx).
    const bankErr = root && root.name === "root" ? readXmlError(root) : null;
    if (bankErr) {
      console.error(
        `[maib-api] ${label} HTTP ${status}: bank error ${bankErr.code ?? "?"} ${bankErr.message ?? ""}`,
      );
      if (status === 401) {
        throw new MaibApiError("invalid_keys", `${label}: HTTP 401`, { status, code: bankErr.code });
      }
      if (status === 403) {
        throw new MaibApiError("forbidden", `${label}: HTTP 403`, { status, code: bankErr.code });
      }
      throw new MaibApiError("bank_error", `${label}: ${bankErr.code ?? ""} ${bankErr.message ?? ""}`.trim(), {
        status,
        code: bankErr.code,
        bankMessage: bankErr.message ?? bankErr.code,
      });
    }
    if (status < 200 || status >= 300) throw httpFailure(label, status, body);
    if (!root || root.name !== "root") {
      console.error(`[maib-api] ${label} HTTP ${status}: unreadable answer: ${shortBody(body)}`);
      throw new MaibApiError("bad_response", `${label}: unreadable answer`, { status });
    }
    return { raw: body, root };
  }
}

/**
 * One POST, no retry of any kind (not even on 401) and no throw on an HTTP
 * status: for calls that CREATE something at the bank, where a second request
 * would be a second payment. Throws MaibApiError("unavailable") only when no
 * answer came (timeout / network) — the caller must then treat the outcome as
 * unknown. Token problems throw before anything is posted (`tokenFailed`).
 */
export async function postMaibXmlOnce(
  opts: MaibClientOptions,
  path: MaibApiPath,
  xmlBody: string,
): Promise<{ status: number; raw: string; root: XmlNode | null; bankError: { code: string | null; message: string | null } | null }> {
  if (!(MAIB_ALLOWED_API_PATHS as readonly string[]).includes(path)) {
    throw new Error(`MAIB API path not allowed: ${path}`);
  }
  let token: string;
  try {
    token = await getMaibAccessToken(opts);
  } catch (error) {
    throw new MaibTokenError(toTokenError(error));
  }
  const { status, body } = await doFetch(
    opts,
    `${opts.config.apiBase}${path}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/xml",
        Accept: "application/xml",
        Authorization: `Bearer ${token}`,
      },
      body: xmlBody,
    },
    path,
  );
  let root: XmlNode | null = null;
  if (body.trim().startsWith("<")) {
    try {
      root = parseXml(body);
    } catch (e) {
      if (!(e instanceof XmlParseError)) throw e;
      root = null;
    }
  }
  const bankError = root ? (root.name === "Error" ? { code: xmlText(root, "ErrorCode"), message: xmlText(root, "ErrorMessage") } : readXmlError(root)) : null;
  if (status < 200 || status >= 300 || bankError) {
    console.error(`[maib-api] ${path} HTTP ${status}: ${bankError ? `bank error ${bankError.code ?? "?"} ${bankError.message ?? ""}` : shortBody(body) || "(empty body)"}`);
  }
  return { status, raw: body, root, bankError };
}

/** The token could not be had: nothing was posted. */
export class MaibTokenError extends Error {
  readonly reason: MaibApiError;
  constructor(reason: MaibApiError) {
    super(`token: ${reason.message}`);
    this.name = "MaibTokenError";
    this.reason = reason;
  }
}

function toTokenError(error: unknown): MaibApiError {
  return error instanceof MaibApiError ? error : new MaibApiError("unavailable", "token: internal error");
}

// ── Accounts ────────────────────────────────────────────────────────────────

export type MaibAccountGroup = "Operational" | "Loan" | "Deposit" | "Card";
const ACCOUNT_GROUPS: readonly MaibAccountGroup[] = ["Operational", "Loan", "Deposit", "Card"];

export interface MaibAccount {
  /** Bank account number (the `value` attribute), used in statement requests. */
  number: string;
  group: MaibAccountGroup;
  name: string | null;
  iban: string | null;
  currency: string | null;
  status: string | null;
  /** Last card digits (Card group). */
  pan: string | null;
}

/** Pure: `<root><Operational><Account value=…>…` → accounts (Message-only root → []). */
export function parseMaibAccounts(root: XmlNode): MaibAccount[] {
  const out: MaibAccount[] = [];
  for (const group of ACCOUNT_GROUPS) {
    const g = xmlChild(root, group);
    if (!g) continue;
    for (const acc of g.children) {
      if (acc.name !== "Account") continue;
      const number = (acc.attrs.value ?? "").trim();
      if (!number) continue;
      out.push({
        number,
        group,
        name: xmlText(acc, "Name"),
        iban: xmlText(acc, "IbanCode"),
        currency: xmlText(acc, "Currency")?.toUpperCase() ?? null,
        status: xmlText(acc, "Status")?.toUpperCase() ?? null,
        pan: xmlText(acc, "Pan"),
      });
    }
  }
  return out;
}

export async function listMaibAccounts(opts: MaibClientOptions): Promise<MaibAccount[]> {
  const { root } = await postMaibXml(opts, "/api/customer-accounts-queries", "<root />");
  return parseMaibAccounts(root);
}

/**
 * Accounts whose statements we import: MDL current (Operational) accounts and
 * all card accounts; closed ones skipped. Loans / deposits are not payments.
 */
export function pickStatementAccounts(accounts: readonly MaibAccount[]): MaibAccount[] {
  return accounts.filter((a) => {
    if (a.status === "CLOSED") return false;
    if (a.group === "Card") return true;
    return a.group === "Operational" && (a.currency ?? "MDL") === "MDL";
  });
}

// ── Statements ──────────────────────────────────────────────────────────────

export type StatementAccountRef = Pick<MaibAccount, "number" | "group">;

export interface StatementRequestPlan {
  accounts: StatementAccountRef[];
  /** Inclusive, YYYY-MM-DD. */
  from: string;
  to: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isoToUtc(day: string): number {
  if (!ISO_DAY.test(day)) throw new Error(`Bad date: ${day}`);
  const t = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(t)) throw new Error(`Bad date: ${day}`);
  return t;
}

function utcToIso(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

const DAY_MS = 86_400_000;

/**
 * Splits [from, to] (inclusive, YYYY-MM-DD) into windows of at most 31
 * calendar days (From..To inclusive) and the accounts into batches of at most
 * 5 — the bank's limits for one request.
 */
export function planStatementRequests(
  accounts: readonly StatementAccountRef[],
  from: string,
  to: string,
): StatementRequestPlan[] {
  const start = isoToUtc(from);
  const end = isoToUtc(to);
  if (end < start) throw new Error("Period end is before its start");
  if (accounts.length === 0) return [];

  const batches: StatementAccountRef[][] = [];
  for (let i = 0; i < accounts.length; i += MAIB_MAX_ACCOUNTS_PER_REQUEST) {
    batches.push(accounts.slice(i, i + MAIB_MAX_ACCOUNTS_PER_REQUEST));
  }
  const plans: StatementRequestPlan[] = [];
  for (let wStart = start; wStart <= end; wStart += MAIB_MAX_DAYS_PER_REQUEST * DAY_MS) {
    const wEnd = Math.min(end, wStart + (MAIB_MAX_DAYS_PER_REQUEST - 1) * DAY_MS);
    for (const batch of batches) {
      plans.push({ accounts: batch, from: utcToIso(wStart), to: utcToIso(wEnd) });
    }
  }
  return plans;
}

const ymd = (iso: string) => iso.replace(/-/g, "");

export function buildStatementRequestXml(plan: StatementRequestPlan, actualDate: "Y" | "N"): string {
  // Loans / deposits are never requested (see pickStatementAccounts).
  const operational = plan.accounts.filter((a) => a.group === "Operational");
  const card = plan.accounts.filter((a) => a.group === "Card");
  const accounts = (list: StatementAccountRef[]) =>
    list.map((a) => `<Account>${escapeXml(a.number)}</Account>`).join("");
  return [
    "<root>",
    operational.length ? `<Operational>${accounts(operational)}</Operational>` : "",
    card.length ? `<Card>${accounts(card)}</Card>` : "",
    `<Date><From>${ymd(plan.from)}</From><To>${ymd(plan.to)}</To></Date>`,
    `<UseActualTransactionDate>${actualDate}</UseActualTransactionDate>`,
    "</root>",
  ].join("");
}

export interface FetchedStatementChunk {
  plan: StatementRequestPlan;
  raw: string;
  root: XmlNode;
}

/** Fetches statements for [from, to], one bank request per window × batch. */
export async function fetchMaibStatements(
  opts: MaibClientOptions,
  accounts: readonly StatementAccountRef[],
  from: string,
  to: string,
): Promise<FetchedStatementChunk[]> {
  const chunks: FetchedStatementChunk[] = [];
  for (const plan of planStatementRequests(accounts, from, to)) {
    const { raw, root } = await postMaibXml(
      opts,
      "/api/account-statement-queries",
      buildStatementRequestXml(plan, opts.config.actualDate),
    );
    chunks.push({ plan, raw, root });
  }
  return chunks;
}
