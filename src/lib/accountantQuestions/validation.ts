/**
 * «Вопросы бухгалтеру»: request validation + the PATCH permission matrix (pure, unit-tested).
 *
 * Who may do what:
 * | action                                   | admin / superadmin | accountant | others |
 * |------------------------------------------|--------------------|------------|--------|
 * | list / read                              | yes                | yes        | no     |
 * | create (single or bulk array)            | yes                | no         | no     |
 * | edit fields, status done / cancelled / open | yes             | no         | no     |
 * | answer (answerOption [+ message])        | no                 | yes        | no     |
 * | post a message to the thread             | yes                | yes        | no     |
 */
import { z } from "zod";
import { canManageAccountantQuestions, isAccountant } from "@/lib/roles";
import { IDNO_PATTERN, parseAmountValue } from "@/lib/settlements/http";
import { OTHER_OPTION, type QuestionStatus } from "./types";

export const MAX_OPTIONS = 12;
export const MAX_BULK = 200;
export const MAX_MESSAGE = 5000;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const linkId = z
  .string()
  .trim()
  .max(64)
  .nullish()
  .transform((v) => (v ? v : null));

/** Options: trimmed, non-empty, distinct, ≤ 12; `"other"` is reserved. */
const optionsSchema = z
  .array(z.string().trim().max(300))
  .max(MAX_OPTIONS * 2)
  .default([])
  .transform((list) => [...new Set(list.filter((o) => o.length > 0))])
  .refine((list) => list.length <= MAX_OPTIONS, { message: `At most ${MAX_OPTIONS} options` })
  .refine((list) => !list.some((o) => o.toLowerCase() === OTHER_OPTION), {
    message: `"${OTHER_OPTION}" is reserved`,
  });

/** Amount as a number or numeric string («-1 234,50»); stored as a 2-decimal string. */
const amountSchema = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === null || v === "") return null;
    const n = parseAmountValue(v);
    if (n === null || Math.abs(n) >= 1e12) {
      ctx.addIssue({ code: "custom", message: "Invalid amount" });
      return z.NEVER;
    }
    return n.toFixed(2);
  });

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/)
  .optional();

const idnoSchema = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || IDNO_PATTERN.test(v), { message: "Invalid IDNO" });

export const createQuestionSchema = z
  .object({
    title: text(200),
    situation: text(5000),
    question: text(5000),
    options: optionsSchema,
    counterpartyIdno: idnoSchema,
    counterpartyName: optionalText(300),
    amount: amountSchema,
    currency: currencySchema,
    bankTransactionId: linkId,
    fiscalInvoiceId: linkId,
    purchaseInvoiceId: linkId,
  })
  .strict();

export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;

/** POST body: one question object, or an array of them (bulk seeding, ≤ 200, all-or-nothing). */
export function parseCreateBody(
  body: unknown,
): { ok: true; items: CreateQuestionInput[]; bulk: boolean } | { ok: false; error: string; details?: unknown } {
  const bulk = Array.isArray(body);
  const raw = bulk ? (body as unknown[]) : [body];
  if (raw.length === 0) return { ok: false, error: "Empty array" };
  if (raw.length > MAX_BULK) return { ok: false, error: `At most ${MAX_BULK} questions per request` };
  const items: CreateQuestionInput[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = createQuestionSchema.safeParse(raw[i]);
    if (!r.success) {
      return { ok: false, error: bulk ? `Validation failed at index ${i}` : "Validation failed", details: z.flattenError(r.error) };
    }
    items.push(r.data);
  }
  return { ok: true, items, bulk };
}

/** Staff PATCH: any subset of the question fields + status / resolution note. */
export const staffPatchSchema = z
  .object({
    title: text(200).optional(),
    situation: text(5000).optional(),
    question: text(5000).optional(),
    options: optionsSchema.optional(),
    counterpartyIdno: idnoSchema.optional(),
    counterpartyName: optionalText(300).optional(),
    amount: amountSchema,
    currency: currencySchema,
    bankTransactionId: linkId.optional(),
    fiscalInvoiceId: linkId.optional(),
    purchaseInvoiceId: linkId.optional(),
    status: z.enum(["open", "done", "cancelled"]).optional(),
    resolutionNote: optionalText(5000).optional(),
  })
  .strict();

/** Accountant PATCH: the chosen option (+ an optional comment that goes to the thread). */
export const accountantPatchSchema = z
  .object({
    answerOption: z.string().trim().min(1).max(300),
    message: optionalText(MAX_MESSAGE).optional(),
  })
  .strict();

export const messageSchema = z.object({ text: text(MAX_MESSAGE) }).strict();

/** Fields a PATCH may write (Prisma column names; `amount` as a decimal string). */
export interface QuestionUpdate {
  title?: string;
  situation?: string;
  question?: string;
  options?: string[];
  counterpartyIdno?: string | null;
  counterpartyName?: string | null;
  amount?: string | null;
  currency?: string;
  bankTransactionId?: string | null;
  fiscalInvoiceId?: string | null;
  purchaseInvoiceId?: string | null;
  status?: QuestionStatus;
  resolutionNote?: string | null;
  resolvedById?: string | null;
  resolvedAt?: Date | null;
  answerOption?: string;
  answeredById?: string;
  answeredAt?: Date;
}

export type PatchDecision =
  | { ok: true; update: QuestionUpdate; message: string | null }
  | { ok: false; status: 400 | 403 | 409; error: string; details?: unknown };

const ACCOUNTANT_KEYS = new Set(["answerOption", "message"]);

/**
 * PATCH /api/admin/accountant-questions/[id] — who may change what (see the table above).
 * `question` = the stored row (status + options). Returns the Prisma update or an HTTP error.
 */
export function decideQuestionPatch(input: {
  role: string;
  userId: string;
  question: { status: string; options: string[]; answerOption?: string | null };
  body: unknown;
  now?: Date;
}): PatchDecision {
  const { role, userId, question, body } = input;
  const now = input.now ?? new Date();
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, status: 400, error: "Body must be an object" };
  }
  const keys = Object.keys(body);
  if (keys.length === 0) return { ok: false, status: 400, error: "Nothing to change" };

  if (isAccountant(role)) {
    if (keys.some((k) => !ACCOUNTANT_KEYS.has(k))) {
      return { ok: false, status: 403, error: "Accountant may only choose an answer" };
    }
    const r = accountantPatchSchema.safeParse(body);
    if (!r.success) return { ok: false, status: 400, error: "Validation failed", details: z.flattenError(r.error) };
    if (question.status !== "open" && question.status !== "answered") {
      return { ok: false, status: 409, error: "Question is closed" };
    }
    const { answerOption } = r.data;
    const message = r.data.message ?? null;
    if (answerOption !== OTHER_OPTION && !question.options.includes(answerOption)) {
      return { ok: false, status: 400, error: "Unknown option" };
    }
    if (answerOption === OTHER_OPTION && !message) {
      return { ok: false, status: 400, error: "«Other» needs a comment" };
    }
    return {
      ok: true,
      update: { answerOption, answeredById: userId, answeredAt: now, status: "answered" },
      message,
    };
  }

  if (!canManageAccountantQuestions(role)) return { ok: false, status: 403, error: "Forbidden" };

  if (keys.includes("answerOption") || keys.includes("message")) {
    return { ok: false, status: 403, error: "Only the accountant answers" };
  }
  const r = staffPatchSchema.safeParse(body);
  if (!r.success) return { ok: false, status: 400, error: "Validation failed", details: z.flattenError(r.error) };
  const d = r.data;
  const update: QuestionUpdate = {};
  for (const k of [
    "title",
    "situation",
    "question",
    "options",
    "counterpartyIdno",
    "counterpartyName",
    "currency",
    "bankTransactionId",
    "fiscalInvoiceId",
    "purchaseInvoiceId",
  ] as const) {
    // Only keys the client sent: optional fields parse a missing key to null, which must not wipe them.
    if (k in body && d[k] !== undefined) (update as Record<string, unknown>)[k] = d[k];
  }
  if ("amount" in body) update.amount = d.amount ?? null;
  if ("resolutionNote" in body) update.resolutionNote = d.resolutionNote ?? null;

  if (d.status !== undefined && d.status !== question.status) {
    if (d.status === "done") {
      const note = "resolutionNote" in body ? (d.resolutionNote ?? null) : null;
      if (!note) return { ok: false, status: 400, error: "«Done» needs a resolution note" };
      update.status = "done";
      update.resolvedById = userId;
      update.resolvedAt = now;
    } else if (d.status === "cancelled") {
      update.status = "cancelled";
      update.resolvedById = userId;
      update.resolvedAt = now;
    } else {
      // Reopen: back to «answered» when the accountant already answered, else «open».
      update.status = question.answerOption ? "answered" : "open";
      update.resolvedById = null;
      update.resolvedAt = null;
    }
  }
  if (Object.keys(update).length === 0) return { ok: false, status: 400, error: "Nothing to change" };
  return { ok: true, update, message: null };
}
