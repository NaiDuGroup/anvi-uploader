import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  QUESTION_STATUSES,
  isQuestionStatus,
  type AccountantQuestionDto,
  type QuestionCounts,
  type QuestionPersonDto,
} from "./types";
import type { CreateQuestionInput } from "./validation";

const person = { select: { name: true, displayName: true, role: true } } as const;

export const QUESTION_INCLUDE = {
  createdBy: person,
  answeredBy: person,
  resolvedBy: person,
  bankTransaction: {
    select: {
      id: true,
      bookingDate: true,
      direction: true,
      amount: true,
      currency: true,
      counterpartyName: true,
      counterpartyIdno: true,
      purpose: true,
    },
  },
  fiscalInvoice: {
    select: { id: true, seria: true, number: true, issueDate: true, buyerName: true, buyerIdno: true, totalAmount: true },
  },
  purchaseInvoice: {
    select: { id: true, seria: true, number: true, issueDate: true, supplierName: true, supplierIdno: true, totalAmount: true },
  },
  messages: { orderBy: { createdAt: "asc" }, include: { author: person } },
} satisfies Prisma.AccountantQuestionInclude;

type QuestionRow = Prisma.AccountantQuestionGetPayload<{ include: typeof QUESTION_INCLUDE }>;

function toPerson(u: { name: string; displayName: string | null; role: string } | null): QuestionPersonDto | null {
  return u ? { name: u.displayName || u.name, role: u.role } : null;
}

const num = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export function parseOptions(raw: Prisma.JsonValue): string[] {
  return Array.isArray(raw) ? raw.filter((o): o is string => typeof o === "string") : [];
}

export function toQuestionDto(q: QuestionRow): AccountantQuestionDto {
  return {
    id: q.id,
    createdAt: q.createdAt.toISOString(),
    updatedAt: q.updatedAt.toISOString(),
    status: isQuestionStatus(q.status) ? q.status : "open",
    counterpartyIdno: q.counterpartyIdno,
    counterpartyName: q.counterpartyName,
    amount: num(q.amount),
    currency: q.currency,
    title: q.title,
    situation: q.situation,
    question: q.question,
    options: parseOptions(q.options),
    bankTransactionId: q.bankTransactionId,
    fiscalInvoiceId: q.fiscalInvoiceId,
    purchaseInvoiceId: q.purchaseInvoiceId,
    bankTransaction: q.bankTransaction
      ? {
          id: q.bankTransaction.id,
          bookingDate: q.bankTransaction.bookingDate.toISOString(),
          direction: q.bankTransaction.direction,
          amount: Number(q.bankTransaction.amount),
          currency: q.bankTransaction.currency,
          counterpartyName: q.bankTransaction.counterpartyName,
          counterpartyIdno: q.bankTransaction.counterpartyIdno,
          purpose: q.bankTransaction.purpose,
        }
      : null,
    fiscalInvoice: q.fiscalInvoice
      ? {
          id: q.fiscalInvoice.id,
          seria: q.fiscalInvoice.seria,
          number: q.fiscalInvoice.number,
          issueDate: iso(q.fiscalInvoice.issueDate),
          partyName: q.fiscalInvoice.buyerName,
          partyIdno: q.fiscalInvoice.buyerIdno,
          total: num(q.fiscalInvoice.totalAmount),
        }
      : null,
    purchaseInvoice: q.purchaseInvoice
      ? {
          id: q.purchaseInvoice.id,
          seria: q.purchaseInvoice.seria,
          number: q.purchaseInvoice.number,
          issueDate: iso(q.purchaseInvoice.issueDate),
          partyName: q.purchaseInvoice.supplierName,
          partyIdno: q.purchaseInvoice.supplierIdno,
          total: num(q.purchaseInvoice.totalAmount),
        }
      : null,
    answerOption: q.answerOption,
    answeredAt: iso(q.answeredAt),
    answeredBy: toPerson(q.answeredBy),
    resolutionNote: q.resolutionNote,
    resolvedAt: iso(q.resolvedAt),
    resolvedBy: toPerson(q.resolvedBy),
    createdBy: toPerson(q.createdBy),
    messages: q.messages.map((m) => ({
      id: m.id,
      text: m.text,
      createdAt: m.createdAt.toISOString(),
      author: toPerson(m.author),
    })),
  };
}

export async function loadQuestion(id: string): Promise<AccountantQuestionDto | null> {
  const row = await prisma.accountantQuestion.findUnique({ where: { id }, include: QUESTION_INCLUDE });
  return row ? toQuestionDto(row) : null;
}

export async function countQuestions(where: Prisma.AccountantQuestionWhereInput = {}): Promise<QuestionCounts> {
  const groups = await prisma.accountantQuestion.groupBy({ by: ["status"], where, _count: { _all: true } });
  const counts = Object.fromEntries(QUESTION_STATUSES.map((s) => [s, 0])) as QuestionCounts;
  for (const g of groups) if (isQuestionStatus(g.status)) counts[g.status] = g._count._all;
  return counts;
}

/**
 * Links that point nowhere → the first missing one (`bankTransactionId` …), else null.
 * Checked before writing so the API answers 400 instead of a foreign-key 500.
 */
export async function findMissingLink(items: ReadonlyArray<{
  bankTransactionId?: string | null;
  fiscalInvoiceId?: string | null;
  purchaseInvoiceId?: string | null;
}>): Promise<string | null> {
  const ids = (k: "bankTransactionId" | "fiscalInvoiceId" | "purchaseInvoiceId") => [
    ...new Set(items.map((i) => i[k]).filter((v): v is string => typeof v === "string" && v.length > 0)),
  ];
  const bank = ids("bankTransactionId");
  const fiscal = ids("fiscalInvoiceId");
  const purchase = ids("purchaseInvoiceId");
  const [b, f, p] = await Promise.all([
    bank.length ? prisma.bankTransaction.count({ where: { id: { in: bank } } }) : 0,
    fiscal.length ? prisma.fiscalInvoice.count({ where: { id: { in: fiscal } } }) : 0,
    purchase.length ? prisma.purchaseInvoice.count({ where: { id: { in: purchase } } }) : 0,
  ]);
  if (b !== bank.length) return "bankTransactionId";
  if (f !== fiscal.length) return "fiscalInvoiceId";
  if (p !== purchase.length) return "purchaseInvoiceId";
  return null;
}

export function createData(input: CreateQuestionInput, userId: string): Prisma.AccountantQuestionUncheckedCreateInput {
  return {
    createdById: userId,
    status: "open",
    title: input.title,
    situation: input.situation,
    question: input.question,
    options: input.options,
    counterpartyIdno: input.counterpartyIdno,
    counterpartyName: input.counterpartyName,
    amount: input.amount,
    currency: input.currency ?? "MDL",
    bankTransactionId: input.bankTransactionId,
    fiscalInvoiceId: input.fiscalInvoiceId,
    purchaseInvoiceId: input.purchaseInvoiceId,
  };
}
