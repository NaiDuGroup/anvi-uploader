/**
 * MAIB Business API statement XML → the same `ParsedStatement` shape the CSV
 * parser produces, so API rows go through the same insert path and dedupe key.
 *
 * Dedupe compatibility: the MAIB CSV parser stamps every row (current account
 * AND card) with the company profile IBAN, so here `accountIban` is that same
 * profile IBAN for every account — otherwise rows already imported from CSV
 * would come back as new.
 */
import { buildBankTxDedupeKey } from "@/lib/bankStatement/dedupeKey";
import { inferTxTypeCode } from "@/lib/bankStatement/txType";
import type { NormalizedTransaction, ParsedStatement, ParseWarning } from "@/lib/bankStatement/types";
import type { MaibAccountGroup } from "./client";
import { xmlChild, xmlText, type XmlNode } from "./xml";

export interface ParsedApiAccountStatement {
  accountNumber: string;
  group: MaibAccountGroup;
  statement: ParsedStatement;
}

export interface ParseApiStatementOptions {
  /** Company profile IBAN (same value the CSV parser uses). */
  ourIban: string | null;
  /** Our IDNO (company profile): a row booked to it is not a transfer to another party. */
  ownIdno?: string | null;
  /** Requested period (YYYY-MM-DD), recorded as the statement period. */
  periodFrom?: string;
  periodTo?: string;
}

function cleanText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/** Same cleanup as the CSV parser: drop the `(R)` / `(N)` residency prefix. */
function cleanCounterpartyName(value: string | null | undefined): string {
  return cleanText(value).replace(/^\([A-Za-z]{1,2}\)\s*/, "").trim();
}

/** "584.00" / "584,00" / "1 234,50" / "1,234.50" / "-12.5" → { abs 2-dp, negative }. */
export function parseApiAmount(value: string | null | undefined): { amount: string; negative: boolean } | null {
  let raw = (value ?? "").replace(/[\s\u00a0]+/g, "");
  if (!raw) return null;
  if (raw.includes(",") && raw.includes(".")) raw = raw.replace(/,/g, "");
  else raw = raw.replace(",", ".");
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return { amount: Math.abs(n).toFixed(2), negative: n < 0 };
}

/** "20261130" (or "2026-11-30") → UTC midnight. */
export function parseApiDate(value: string | null | undefined): Date | null {
  const raw = (value ?? "").trim();
  const m = raw.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCDate() === d ? date : null;
}

function isoToDate(iso: string | undefined): Date | null {
  return iso ? parseApiDate(iso) : null;
}

function parseAccount(
  acc: XmlNode,
  group: MaibAccountGroup,
  opts: ParseApiStatementOptions,
): ParsedApiAccountStatement {
  const accountNumber = (acc.attrs.value ?? "").trim();
  const currency = xmlText(acc, "Currency")?.toUpperCase() ?? "MDL";
  const initial = xmlChild(xmlChild(acc, "Balance"), "Initial");
  const opening = parseApiAmount(xmlText(initial, "Value"));
  const warnings: ParseWarning[] = [];
  const transactions: NormalizedTransaction[] = [];
  const seen = new Set<string>();
  let minDate: Date | null = null;
  let maxDate: Date | null = null;

  for (const day of acc.children) {
    if (day.name !== "Date") continue;
    const bookingDate = parseApiDate(day.attrs.value);
    if (!bookingDate) {
      warnings.push({ line: 0, message: `${accountNumber}: unrecognized date "${day.attrs.value ?? ""}"; day skipped` });
      continue;
    }
    for (const tx of day.children) {
      if (tx.name !== "Transaction") continue;
      const parsedAmount = parseApiAmount(xmlText(tx, "TransactionAmount"));
      if (!parsedAmount) {
        warnings.push({ line: 0, message: `${accountNumber}: missing/invalid amount; row skipped` });
        continue;
      }
      const cd = (xmlText(tx, "CreditOrDebit") ?? "").toUpperCase();
      let direction: "CREDIT" | "DEBIT";
      if (cd === "C") direction = "CREDIT";
      else if (cd === "D") direction = "DEBIT";
      else if (parsedAmount.negative) direction = "DEBIT";
      else {
        warnings.push({ line: 0, message: `${accountNumber}: unknown CreditOrDebit "${cd}"; row skipped` });
        continue;
      }

      const contra = xmlChild(tx, "ContraParty");
      const counterpartyName = cleanCounterpartyName(contra?.attrs.value) || null;
      const counterpartyIdno = cleanText(xmlText(contra, "FiscalCode")) || null;
      const purpose = cleanText(xmlText(tx, "PaymentDestination")) || null;
      const documentNumber = cleanText(xmlText(tx, "DocumentNumber")) || null;
      const transactionId = cleanText(xmlText(tx, "TransactionId")) || null;
      const amount = parsedAmount.amount;

      const dedupeKey = buildBankTxDedupeKey({
        accountIban: opts.ourIban,
        bookingDate,
        direction,
        amount,
        documentNumber,
        counterpartyIban: null,
        counterpartyIdno,
        purpose,
      });
      if (seen.has(dedupeKey)) {
        warnings.push({ line: 0, message: `${accountNumber}: duplicate row within statement; skipped` });
        continue;
      }
      seen.add(dedupeKey);
      if (!minDate || bookingDate < minDate) minDate = bookingDate;
      if (!maxDate || bookingDate > maxDate) maxDate = bookingDate;

      transactions.push({
        bookingDate,
        valueDate: null,
        direction,
        amount,
        currency,
        counterpartyName,
        counterpartyIdno,
        counterpartyIban: null,
        purpose,
        documentNumber,
        bankRef: transactionId ?? documentNumber,
        // The XML has no maib TD; the CSV would say "1" for a transfer to another party.
        txTypeCode: inferTxTypeCode({ counterpartyIdno }, opts.ownIdno),
        dedupeKey,
      });
    }
  }

  return {
    accountNumber,
    group,
    statement: {
      accountIban: opts.ourIban,
      openingBalance: opening ? (opening.negative ? `-${opening.amount}` : opening.amount) : null,
      periodFrom: isoToDate(opts.periodFrom) ?? minDate,
      periodTo: isoToDate(opts.periodTo) ?? maxDate,
      currency,
      transactions,
      warnings,
    },
  };
}

/**
 * Parses one `/api/account-statement-queries` answer. A Message-only root
 * ("No Account Statements exist.") or empty groups give an empty list.
 */
export function parseMaibApiStatement(
  root: XmlNode,
  opts: ParseApiStatementOptions,
): ParsedApiAccountStatement[] {
  const out: ParsedApiAccountStatement[] = [];
  for (const group of ["Operational", "Card"] as const) {
    const g = xmlChild(root, group);
    if (!g) continue;
    for (const acc of g.children) {
      if (acc.name !== "Account" || !(acc.attrs.value ?? "").trim()) continue;
      out.push(parseAccount(acc, group, opts));
    }
  }
  return out;
}

/**
 * Merges several windows of the same account (periods > 31 days) into one
 * statement: rows concatenated (in-statement duplicates dropped), opening
 * balance from the earliest window, period = overall span.
 */
export function mergeAccountStatements(parts: readonly ParsedApiAccountStatement[]): ParsedApiAccountStatement[] {
  const byAccount = new Map<string, ParsedApiAccountStatement[]>();
  for (const p of parts) {
    const key = `${p.group}|${p.accountNumber}`;
    const list = byAccount.get(key) ?? [];
    list.push(p);
    byAccount.set(key, list);
  }
  const merged: ParsedApiAccountStatement[] = [];
  for (const list of byAccount.values()) {
    const sorted = [...list].sort(
      (a, b) => (a.statement.periodFrom?.getTime() ?? 0) - (b.statement.periodFrom?.getTime() ?? 0),
    );
    const first = sorted[0]!;
    const seen = new Set<string>();
    const transactions: NormalizedTransaction[] = [];
    const warnings: ParseWarning[] = [];
    let periodFrom: Date | null = null;
    let periodTo: Date | null = null;
    for (const part of sorted) {
      warnings.push(...part.statement.warnings);
      const pf = part.statement.periodFrom;
      const pt = part.statement.periodTo;
      if (pf && (!periodFrom || pf < periodFrom)) periodFrom = pf;
      if (pt && (!periodTo || pt > periodTo)) periodTo = pt;
      for (const tx of part.statement.transactions) {
        if (seen.has(tx.dedupeKey)) continue;
        seen.add(tx.dedupeKey);
        transactions.push(tx);
      }
    }
    merged.push({
      accountNumber: first.accountNumber,
      group: first.group,
      statement: {
        ...first.statement,
        periodFrom,
        periodTo,
        transactions,
        warnings,
      },
    });
  }
  return merged;
}
