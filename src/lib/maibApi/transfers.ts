/**
 * maib ordinary MDL transfers (bookkeeping stage 4): build + check the XML,
 * create ONE transfer (never retried), query states. A created transfer only
 * waits in maib business for the owner's signature.
 *
 * Bank rules (maib Business API PDF v1.1):
 *  - POST /api/transfers/mdl/ordinary, `<root>` without namespace; 200 =
 *    RECEIVED only (`<INSTRUCTION_ID>`), the bank validates afterwards.
 *  - The bank does NOT reject a second transfer with the same DOCUMENT_NUMBER:
 *    every call is a new payment. After a timeout / 5xx / 409 / unreadable 200
 *    nothing is re-sent: the outcome is «unknown» until a person checks.
 *  - POST /api/transfers/state-queries with 1–100 `<INSTRUCTION_ID>`; one
 *    unknown id makes the whole request 404 → ask one by one.
 */
import { MAIB_TRANSFER_CREATE_PATH, MAIB_TRANSFER_STATE_PATH, MaibTokenError, postMaibXmlOnce, type MaibClientOptions } from "./client";
import { MaibApiError, maibErrorTextRu } from "./errors";
import { isValidBic, isValidIbanChecksum, isValidMdIban, compactIban } from "./iban";
import { ADDRESS_MAX, BENEFICIARY_NAME_MAX, PURPOSE_MAX, checkTransferText, type TransferTextProblem } from "./transferText";
import { escapeXml, type XmlNode } from "./xml";

export type TransferPaymentType = "NORMAL" | "URGENT";

export interface OrdinaryTransfer {
  documentNumber: string;
  /** YYYY-MM-DD (Chișinău day). */
  paymentDate: string;
  sourceAccount: string;
  beneficiaryName: string;
  fiscalCode: string;
  residence: "R" | "N";
  address?: string | null;
  paymentType: TransferPaymentType;
  /** Integer cents (> 0). */
  amountCents: number;
  purpose: string;
  iban: string;
  bic: string;
}

/** Cents → «1234.50»: dot, two decimals, no thousands separator. */
export function formatTransferAmount(amountCents: number): string {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error(`Bad amount: ${amountCents}`);
  const whole = Math.floor(amountCents / 100);
  const frac = String(amountCents % 100).padStart(2, "0");
  return `${whole}.${frac}`;
}

export type TransferField =
  | "documentNumber"
  | "paymentDate"
  | "sourceAccount"
  | "beneficiaryName"
  | "fiscalCode"
  | "address"
  | "amount"
  | "purpose"
  | "iban"
  | "bic";

export interface TransferProblem {
  field: TransferField;
  code: "required" | "format" | "past_date" | "checksum" | "too_long" | "bad_chars" | "not_positive";
}

const textProblems = (field: TransferField, p: TransferTextProblem[]): TransferProblem[] =>
  p.map((c) => ({ field, code: c === "empty" ? "required" : c === "too_long" ? "too_long" : "bad_chars" }));

/** Everything the bank would refuse, checked before anything is sent. `today`: YYYY-MM-DD (Chișinău). */
export function validateTransfer(t: OrdinaryTransfer, today: string): TransferProblem[] {
  const out: TransferProblem[] = [];
  if (!/^\d{1,12}$/.test(t.documentNumber)) out.push({ field: "documentNumber", code: "format" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.paymentDate)) out.push({ field: "paymentDate", code: "format" });
  else if (t.paymentDate < today) out.push({ field: "paymentDate", code: "past_date" });
  const src = compactIban(t.sourceAccount);
  const srcOk = src ? isValidIbanChecksum(src) : /^\d{8,20}$/.test(t.sourceAccount);
  if (!srcOk) out.push({ field: "sourceAccount", code: "format" });
  out.push(...textProblems("beneficiaryName", checkTransferText(t.beneficiaryName, BENEFICIARY_NAME_MAX)));
  if (!/^\d{1,13}$/.test(t.fiscalCode)) out.push({ field: "fiscalCode", code: "format" });
  if (t.address) {
    const p = checkTransferText(t.address, ADDRESS_MAX).filter((x) => x !== "empty");
    out.push(...textProblems("address", p));
  }
  if (!Number.isInteger(t.amountCents) || t.amountCents <= 0) out.push({ field: "amount", code: "not_positive" });
  out.push(...textProblems("purpose", checkTransferText(t.purpose, PURPOSE_MAX)));
  if (!compactIban(t.iban)) out.push({ field: "iban", code: "required" });
  else if (!isValidIbanChecksum(t.iban) || (t.iban.startsWith("MD") && !isValidMdIban(t.iban))) {
    out.push({ field: "iban", code: "checksum" });
  }
  if (!isValidBic(t.bic)) out.push({ field: "bic", code: "format" });
  return out;
}

const ymd = (iso: string) => iso.replace(/-/g, "");

export function buildOrdinaryTransferXml(t: OrdinaryTransfer): string {
  const el = (name: string, value: string) => `<${name}>${escapeXml(value)}</${name}>`;
  return [
    "<root>",
    el("DOCUMENT_NUMBER", t.documentNumber.replace(/\s+/g, "")),
    el("PAYMENT_DATE", ymd(t.paymentDate)),
    el("SOURCE_ACCOUNT_NUMBER", compactIban(t.sourceAccount) ?? t.sourceAccount.trim()),
    el("BENEFICIARY_NAME", t.beneficiaryName),
    el("BENEFICIARY_FISCAL_CODE", t.fiscalCode),
    el("BENEFICIARY_RESIDENCE_INDICATOR", t.residence),
    t.address ? el("BENEFICIARY_ADDRESS_STREET", t.address) : "",
    el("PAYMENT_TYPE", t.paymentType),
    el("TRANSACTION_AMOUNT", formatTransferAmount(t.amountCents)),
    el("INSTRUCTION_TO_BANK", t.purpose),
    el("DESTINATION_ACCOUNT_NUMBER", compactIban(t.iban) ?? t.iban),
    el("DESTINATION_BANK_SWIFT_BIC", t.bic.trim().toUpperCase()),
    "</root>",
  ].join("");
}

// ── Create ──────────────────────────────────────────────────────────────────

export type CreateTransferOutcome =
  /** 200 with an INSTRUCTION_ID: received by the bank (validated afterwards). */
  | { kind: "sent"; instructionId: string }
  /** Certainly NOT created (400 validation, 401/403, other 4xx, no token): safe to fix and create again. */
  | { kind: "rejected"; status: number | null; code: string | null; message: string; hintRu: string }
  /** No answer / 5xx / 408 / 409 / 429 / unreadable 200: may or may not exist — never re-sent automatically. */
  | { kind: "unknown"; status: number | null; message: string };

const FIELD_RU: Record<string, string> = {
  DOCUMENT_NUMBER: "номер документа",
  PAYMENT_DATE: "дата платежа",
  SOURCE_ACCOUNT_NUMBER: "наш счёт",
  BENEFICIARY_NAME: "имя получателя",
  BENEFICIARY_FISCAL_CODE: "IDNO получателя",
  BENEFICIARY_RESIDENCE_INDICATOR: "резидент / нерезидент",
  BENEFICIARY_ADDRESS_STREET: "адрес получателя",
  PAYMENT_TYPE: "тип платежа",
  TRANSACTION_AMOUNT: "сумма",
  INSTRUCTION_TO_BANK: "назначение платежа",
  DESTINATION_ACCOUNT_NUMBER: "IBAN получателя",
  DESTINATION_BANK_SWIFT_BIC: "BIC банка получателя",
};

/** Bank's English validation text → short Russian hint naming the field when it is mentioned. */
export function transferErrorHintRu(message: string | null | undefined): string {
  const text = (message ?? "").trim();
  const fields = Object.keys(FIELD_RU).filter((f) => new RegExp(`\\b${f}\\b`, "i").test(text));
  // Longer names first: SOURCE_ACCOUNT_NUMBER must not also report …ACCOUNT_NUMBER twice.
  const named = fields.filter((f) => !fields.some((g) => g !== f && g.includes(f)));
  if (named.length > 0) return `Банк не принял поле: ${named.map((f) => FIELD_RU[f]).join(", ")}${text ? ` (${text})` : ""}`;
  return text ? `Банк не принял платёжку: ${text}` : "Банк не принял платёжку";
}

function findText(node: XmlNode, name: string): string | null {
  if (node.name === name) return node.text.trim() || null;
  for (const c of node.children) {
    const v = findText(c, name);
    if (v) return v;
  }
  return null;
}

/**
 * Sends ONE transfer. Never retries and never throws for bank-side outcomes:
 * the caller records the outcome. `fetch` happens at most once per call.
 */
export async function createOrdinaryTransfer(opts: MaibClientOptions, t: OrdinaryTransfer): Promise<CreateTransferOutcome> {
  let answer: Awaited<ReturnType<typeof postMaibXmlOnce>>;
  try {
    answer = await postMaibXmlOnce(opts, MAIB_TRANSFER_CREATE_PATH, buildOrdinaryTransferXml(t));
  } catch (error) {
    if (error instanceof MaibTokenError) {
      // No token → the transfer was never posted.
      return { kind: "rejected", status: error.reason.status, code: error.reason.code, message: error.reason.message, hintRu: `Платёжка не создана: ${maibErrorTextRu(error.reason)}` };
    }
    const e = error instanceof MaibApiError ? error : null;
    return { kind: "unknown", status: null, message: e?.message ?? "no answer" };
  }
  const { status, root, bankError } = answer;
  if (status >= 200 && status < 300 && !bankError) {
    const id = root ? findText(root, "INSTRUCTION_ID") : null;
    if (id && /^[0-9A-Za-z-]{6,64}$/.test(id)) return { kind: "sent", instructionId: id };
    return { kind: "unknown", status, message: "answer without INSTRUCTION_ID" };
  }
  const message = bankError?.message ?? bankError?.code ?? `HTTP ${status}`;
  if (status === 400 || (status >= 200 && status < 300 && bankError)) {
    return { kind: "rejected", status, code: bankError?.code ?? null, message, hintRu: transferErrorHintRu(bankError?.message ?? bankError?.code) };
  }
  if (status === 401) {
    return { kind: "rejected", status, code: bankError?.code ?? null, message, hintRu: "Платёжка не создана: банк не принял ключи API" };
  }
  if (status === 403) {
    return { kind: "rejected", status, code: bankError?.code ?? null, message, hintRu: "Платёжка не создана: банк отказал в доступе (права ключа на платежи?)" };
  }
  if (status === 408 || status === 409 || status === 429 || status >= 500) return { kind: "unknown", status, message };
  return { kind: "rejected", status, code: bankError?.code ?? null, message, hintRu: `Платёжка не создана (ответ банка: ${message})` };
}

// ── States ──────────────────────────────────────────────────────────────────

export const MAIB_TRANSFER_STATUSES = [
  "Initiated",
  "Validated",
  "RequiresAction",
  "RequiresConfirmation",
  "Processing",
  "ComplianceOnHold",
  "Succeeded",
  "Rejected",
  "Failed",
  "Canceled",
  "Expired",
] as const;
export type MaibTransferStatus = (typeof MAIB_TRANSFER_STATUSES)[number];

export interface TransferState {
  instructionId: string;
  status: string;
  /** ISO when completed (INSTRUCTION_UPDATE_DATE + TIME), else null. */
  updatedAt: string | null;
}

/** Every element that carries both INSTRUCTION_ID and INSTRUCTION_STATUS (the wrapper name is not relied on). */
export function parseTransferStates(root: XmlNode): TransferState[] {
  const out: TransferState[] = [];
  const walk = (n: XmlNode) => {
    const id = n.children.find((c) => c.name === "INSTRUCTION_ID")?.text.trim();
    const status = n.children.find((c) => c.name === "INSTRUCTION_STATUS")?.text.trim();
    if (id && status) {
      const d = n.children.find((c) => c.name === "INSTRUCTION_UPDATE_DATE")?.text.trim() ?? "";
      const t = n.children.find((c) => c.name === "INSTRUCTION_UPDATE_TIME")?.text.trim() ?? "";
      out.push({ instructionId: id, status, updatedAt: bankDateTime(d, t) });
      return;
    }
    n.children.forEach(walk);
  };
  walk(root);
  return out;
}

/** `20261118` + `153012` / `15:30:12` → ISO (Chișinău wall time kept as written, no zone shift); null when no date. */
function bankDateTime(d: string, t: string): string | null {
  const dm = d.replace(/\D/g, "").match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!dm) return null;
  const tm = t.replace(/\D/g, "").padEnd(6, "0").match(/^(\d{2})(\d{2})(\d{2})/);
  return `${dm[1]}-${dm[2]}-${dm[3]}T${tm ? `${tm[1]}:${tm[2]}:${tm[3]}` : "00:00:00"}`;
}

export type StateQueryResult =
  | { kind: "found"; state: TransferState }
  /** The bank does not know the id (a transfer that failed the bank's checks after 200). */
  | { kind: "not_found" }
  | { kind: "error"; message: string };

export const MAIB_STATE_BATCH = 100;

async function queryStates(
  opts: MaibClientOptions,
  ids: readonly string[],
): Promise<{ status: number; states: TransferState[] } | { error: string }> {
  const body = `<root>${ids.map((id) => `<INSTRUCTION_ID>${escapeXml(id)}</INSTRUCTION_ID>`).join("")}</root>`;
  try {
    // A read: postMaibXmlOnce is used so a 404 comes back as a status, not an exception.
    const r = await postMaibXmlOnce(opts, MAIB_TRANSFER_STATE_PATH, body);
    if (r.status === 404) return { status: 404, states: [] };
    if (r.status < 200 || r.status >= 300 || r.bankError || !r.root) {
      return { error: r.bankError?.message ?? r.bankError?.code ?? `HTTP ${r.status}` };
    }
    return { status: r.status, states: parseTransferStates(r.root) };
  } catch (error) {
    if (error instanceof MaibTokenError) return { error: maibErrorTextRu(error.reason) };
    return { error: error instanceof MaibApiError ? maibErrorTextRu(error) : "internal error" };
  }
}

/**
 * States for these instruction ids: batches of ≤ 100; a batch answered 404
 * (one unknown id spoils it) is asked again one id at a time.
 */
export async function queryTransferStates(
  opts: MaibClientOptions,
  instructionIds: readonly string[],
): Promise<Map<string, StateQueryResult>> {
  const out = new Map<string, StateQueryResult>();
  const ids = [...new Set(instructionIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += MAIB_STATE_BATCH) {
    const batch = ids.slice(i, i + MAIB_STATE_BATCH);
    const r = await queryStates(opts, batch);
    if ("error" in r) {
      for (const id of batch) out.set(id, { kind: "error", message: r.error });
      continue;
    }
    if (r.status === 404 && batch.length > 1) {
      for (const id of batch) {
        const one = await queryStates(opts, [id]);
        if ("error" in one) out.set(id, { kind: "error", message: one.error });
        else if (one.status === 404) out.set(id, { kind: "not_found" });
        else {
          const st = one.states.find((s) => s.instructionId === id);
          out.set(id, st ? { kind: "found", state: st } : { kind: "error", message: "no state in answer" });
        }
      }
      continue;
    }
    for (const id of batch) {
      if (r.status === 404) {
        out.set(id, { kind: "not_found" });
        continue;
      }
      const st = r.states.find((s) => s.instructionId === id);
      out.set(id, st ? { kind: "found", state: st } : { kind: "error", message: "no state in answer" });
    }
  }
  return out;
}
