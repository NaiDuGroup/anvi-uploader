/**
 * MAIB API failures, sorted into a few kinds the admin UI can explain in plain
 * words. Raw detail (status, short body) is kept for server logs only.
 */

export type MaibApiErrorKind =
  /** Keys not set on the server. */
  | "not_configured"
  /** SSO refused the client id / secret (invalid_client …) or the API kept answering 401. */
  | "invalid_keys"
  /** 403 — usually an IP allow-list at the bank. */
  | "forbidden"
  /** Timeout, network failure, 429 or 5xx. */
  | "unavailable"
  /** The bank answered with <Error><ErrorCode/><ErrorMessage/></Error>. */
  | "bank_error"
  /** Answer we could not read. */
  | "bad_response";

export class MaibApiError extends Error {
  readonly kind: MaibApiErrorKind;
  readonly status: number | null;
  /** Bank error code (XML ErrorCode or OAuth `error`). */
  readonly code: string | null;
  /** Bank-provided message (XML ErrorMessage / OAuth error_description), safe to show. */
  readonly bankMessage: string | null;

  constructor(
    kind: MaibApiErrorKind,
    message: string,
    opts: { status?: number | null; code?: string | null; bankMessage?: string | null } = {},
  ) {
    super(message);
    this.name = "MaibApiError";
    this.kind = kind;
    this.status = opts.status ?? null;
    this.code = opts.code ?? null;
    this.bankMessage = opts.bankMessage ?? null;
  }
}

export const MAIB_ERROR_TEXT_RU: Record<MaibApiErrorKind, string> = {
  not_configured: "Не подключено: нужны ключи API maib в настройках сервера",
  invalid_keys: "Банк не принял ключи API — проверьте Client ID и Secret",
  forbidden: "Банк отказал в доступе (возможно, ограничение по IP)",
  unavailable: "Банк не ответил, попробуйте позже",
  bank_error: "Банк вернул ошибку",
  bad_response: "Банк прислал ответ, который не удалось прочитать",
};

/**
 * Plain Russian text for an error. bank_error gets the bank's own message; the
 * other bank-side kinds get a short technical tail (step + bank code / HTTP
 * status, never secrets) so the owner can tell the bank exactly what failed.
 */
export function maibErrorTextRu(err: {
  kind: MaibApiErrorKind;
  bankMessage?: string | null;
  message?: string | null;
  code?: string | null;
}): string {
  const base = MAIB_ERROR_TEXT_RU[err.kind];
  if (err.kind === "bank_error") return err.bankMessage ? `${base}: ${err.bankMessage}` : base;
  if (err.kind === "not_configured") return base;
  const msg = (err.message ?? "").trim();
  const code = (err.code ?? "").trim();
  const parts = [msg, code && !msg.includes(code) ? code : ""].filter(Boolean);
  return parts.length > 0 ? `${base} (ответ банка: ${parts.join(", ")})` : base;
}

/** Any thrown value → MaibApiError (unknown errors count as "unavailable"). */
export function toMaibApiError(error: unknown): MaibApiError {
  if (error instanceof MaibApiError) return error;
  // Raw text of unknown errors stays in server logs only (it may hold internals).
  return new MaibApiError("unavailable", "internal error");
}
