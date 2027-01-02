/**
 * Sending an order form (`POST /api/orders` and the order wizard's routes) and
 * telling apart why it failed, for a message in plain words:
 *
 * - `lost`: the request went out and no answer of ours came back, so the order
 *   may exist. The same form sent again gives that very order (`submitIds.ts`);
 * - `offline`: no connection before the order was sent (a file upload);
 * - `signedOut`: the cabinet or staff session is over;
 * - `conflict`: the order was made by another account (a session that ended
 *   between two tries) — trying again cannot help;
 * - `rejected`: the server answered why it refused.
 */
export type OrderSendFailure = "lost" | "offline" | "signedOut" | "conflict" | "rejected";

export interface OrderErrorBody {
  error?: string;
  detail?: string;
  code?: string;
  /** Sizes of a refused thermos file (`thermosArtwork.ts`). */
  artwork?: unknown;
}

export class OrderSendError extends Error {
  constructor(
    readonly kind: OrderSendFailure,
    readonly status = 0,
    readonly body: OrderErrorBody = {},
  ) {
    super(body.code ?? body.error ?? kind);
    this.name = "OrderSendError";
  }
}

/** The platform's answer, not ours: the route may have finished its work. */
const GATEWAY = new Set([502, 503, 504]);

/**
 * How long the walk-in form waits for the answer. An order of 300 files is some
 * 100 KB and a few seconds of the server: even at 2 KB/s the answer is there by
 * then. Later is a lost answer, and the same form sent again is the same order.
 */
export const ORDER_ANSWER_MS = 90_000;

export async function sendOrder<T>(url: string, body: unknown, answerMs?: number): Promise<T> {
  const late = new AbortController();
  const timer = answerMs ? setTimeout(() => late.abort(), answerMs) : undefined;
  let res: Response;
  let json: (T & OrderErrorBody) | null;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...(answerMs ? { signal: late.signal } : {}) });
    // Null: cut on the way, or a page of the platform instead of our JSON.
    json = (await res.json().catch(() => null)) as (T & OrderErrorBody) | null;
  } catch {
    throw new OrderSendError("lost");
  } finally {
    clearTimeout(timer);
  }
  if (late.signal.aborted && json == null) throw new OrderSendError("lost", res.status);
  if (GATEWAY.has(res.status) || (res.ok && json == null)) throw new OrderSendError("lost", res.status);
  if (res.ok) return json!;
  const answer: OrderErrorBody = json ?? {};
  if (answer.error || answer.detail) console.error("[%s] %s — %s", url, answer.error ?? `HTTP ${res.status}`, answer.detail ?? "(no detail)");
  throw new OrderSendError(res.status === 401 ? "signedOut" : answer.code === "submit_conflict" ? "conflict" : "rejected", res.status, answer);
}

/** What went wrong with any step of the submission; null for an error of another kind. */
export function orderSendFailure(error: unknown): OrderSendFailure | null {
  if (error instanceof OrderSendError) return error.kind;
  // `fetch` without a connection: «Failed to fetch», «Load failed», «NetworkError when…».
  if (error instanceof TypeError && /fetch|load failed|network|connection/i.test(error.message)) return "offline";
  return null;
}

export interface OrderSendTexts {
  lost: string;
  offline: string;
  signedOut: string;
  conflict: string;
  staffConflict: string;
}

/** The message for it; null = the form's own text (the server's reason, a wrong field…). */
export function orderSendText(failure: OrderSendFailure | null, t: OrderSendTexts, staff = false): string | null {
  if (failure == null || failure === "rejected") return null;
  return failure === "conflict" && staff ? t.staffConflict : t[failure];
}
