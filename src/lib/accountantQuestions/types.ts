/** «Вопросы бухгалтеру»: shared types (server + client). */

export const QUESTION_STATUSES = ["open", "answered", "done", "cancelled"] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/** `answerOption` value when none of the suggested options fits (details go to the thread). */
export const OTHER_OPTION = "other";

export function isQuestionStatus(v: unknown): v is QuestionStatus {
  return typeof v === "string" && (QUESTION_STATUSES as readonly string[]).includes(v);
}

export type QuestionCounts = Record<QuestionStatus, number>;

export interface QuestionPersonDto {
  name: string;
  role: string;
}

export interface QuestionMessageDto {
  id: string;
  text: string;
  createdAt: string;
  author: QuestionPersonDto | null;
}

export interface QuestionBankTxDto {
  id: string;
  bookingDate: string;
  direction: string;
  amount: number;
  currency: string;
  counterpartyName: string | null;
  counterpartyIdno: string | null;
  purpose: string | null;
}

export interface QuestionInvoiceDto {
  id: string;
  seria: string;
  number: string;
  issueDate: string | null;
  partyName: string | null;
  partyIdno: string | null;
  total: number | null;
}

export interface AccountantQuestionDto {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: QuestionStatus;
  counterpartyIdno: string | null;
  counterpartyName: string | null;
  amount: number | null;
  currency: string;
  title: string;
  situation: string;
  question: string;
  options: string[];
  bankTransactionId: string | null;
  fiscalInvoiceId: string | null;
  purchaseInvoiceId: string | null;
  bankTransaction: QuestionBankTxDto | null;
  fiscalInvoice: QuestionInvoiceDto | null;
  purchaseInvoice: QuestionInvoiceDto | null;
  answerOption: string | null;
  answeredAt: string | null;
  answeredBy: QuestionPersonDto | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  resolvedBy: QuestionPersonDto | null;
  createdBy: QuestionPersonDto | null;
  messages: QuestionMessageDto[];
}

export interface AccountantQuestionsListResponse {
  questions: AccountantQuestionDto[];
  counts: QuestionCounts;
}
