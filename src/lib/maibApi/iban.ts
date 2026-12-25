/**
 * IBAN check digits (ISO 13616, mod 97) and the SWIFT BIC of a Moldovan bank
 * from its IBAN (bookkeeping stage 4: maib transfers need
 * DESTINATION_BANK_SWIFT_BIC). Pure.
 *
 * Moldovan IBAN: `MD` + 2 check digits + 2-letter bank code + 18 characters
 * (24 in all), e.g. MD82 AG 000000022515244995 — «AG» = maib.
 */

/** Compact upper-case IBAN without spaces, or null when it is not an IBAN shape. */
export function compactIban(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.toUpperCase().replace(/^IBAN/, "").replace(/[\s\-.]/g, "");
  return /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) ? s : null;
}

/** ISO 13616: move the first 4 characters to the end, letters → 10..35, remainder mod 97 must be 1. */
export function isValidIbanChecksum(raw: string | null | undefined): boolean {
  const iban = compactIban(raw);
  if (!iban) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const code = ch.charCodeAt(0);
    const digits = code >= 65 && code <= 90 ? String(code - 55) : ch;
    for (const d of digits) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

/** A valid Moldovan IBAN: MD, 24 characters, bank code of 2 letters, check digits right. */
export function isValidMdIban(raw: string | null | undefined): boolean {
  const iban = compactIban(raw);
  return Boolean(iban && /^MD\d{2}[A-Z]{2}[A-Z0-9]{18}$/.test(iban) && isValidIbanChecksum(iban));
}

/** Letters 5–6 of a Moldovan IBAN (the bank code), or null. */
export function mdIbanBankCode(raw: string | null | undefined): string | null {
  const iban = compactIban(raw);
  return iban && /^MD\d{2}[A-Z]{2}/.test(iban) ? iban.slice(4, 6) : null;
}

/** SWIFT BIC shape: 4 letters (bank) + 2 letters (country) + 2 letters/digits + optional 3 letters/digits. */
export function isValidBic(raw: string | null | undefined): boolean {
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test((raw ?? "").trim().toUpperCase());
}

export interface MdBank {
  bic: string;
  name: string;
  /**
   * Checked against the `BranchCode` of real purchase invoice XMLs (supplier
   * IBAN bank code ↔ BIC, local copy of production data 18.12.2026). false =
   * not seen there; taken from the bank's public SWIFT code only.
   */
  confirmedInXml: boolean;
}

/**
 * IBAN bank code → head-office SWIFT BIC (8 characters). Reviewed list of the
 * banks licensed in Moldova. Counts in the comments: invoice XMLs carrying this
 * IBAN code with this BIC (suppliers) in the 18.12 production copy.
 */
export const MD_BANKS: Readonly<Record<string, MdBank>> = {
  AG: { bic: "AGRNMD2X", name: "maib", confirmedInXml: true }, // 378 XMLs, 34 suppliers
  ML: { bic: "MOLDMD2X", name: "Moldindconbank", confirmedInXml: true }, // 64 / 18
  MO: { bic: "MOBBMD22", name: "OTP Bank (ex-Mobiasbanca)", confirmedInXml: true }, // 262 / 17
  VI: { bic: "VICBMD2X", name: "Victoriabank", confirmedInXml: true }, // 114 / 21
  FT: { bic: "FTMDMD2X", name: "FinComBank", confirmedInXml: true }, // 249 / 8
  PR: { bic: "PRCBMD22", name: "ProCredit Bank", confirmedInXml: true }, // 147 / 12
  EX: { bic: "EXMMMD22", name: "EXIMBANK", confirmedInXml: true }, // 38 / 3
  EN: { bic: "ENEGMD22", name: "Energbank", confirmedInXml: true }, // 4 / 3
  EC: { bic: "ECBMMD2X", name: "EuroCreditBank", confirmedInXml: true }, // 3 / 1
  TR: { bic: "TREZMD2X", name: "Trezoreria de Stat", confirmedInXml: true }, // 4 / 3
  CM: { bic: "CMTBMD2X", name: "Comerțbank", confirmedInXml: true }, // 125 / 2
  RN: { bic: "RNCBMD2X", name: "BCR Chișinău", confirmedInXml: true }, // 35 / 3
};

export type BicSource = "manual" | "xml" | "table";

export interface ResolvedBic {
  bic: string | null;
  source: BicSource | null;
  /** The supplier's XML names a bank other than the IBAN's (table wins then). */
  xmlMismatch: boolean;
}

/**
 * BIC for a payment to `iban`: a BIC entered by hand for the supplier first;
 * then the one in the supplier's own invoice XML (its 8-character head office
 * part — `BranchCode` often carries a 3-digit branch suffix), when it agrees
 * with the IBAN's bank; then the table by the IBAN bank code. null = unknown
 * (the payment cannot be created until a BIC is entered).
 */
export function resolveBic(input: {
  iban: string | null | undefined;
  xmlBic?: string | null;
  manualBic?: string | null;
}): ResolvedBic {
  const manual = (input.manualBic ?? "").trim().toUpperCase();
  if (manual && isValidBic(manual)) return { bic: manual, source: "manual", xmlMismatch: false };
  const code = mdIbanBankCode(input.iban);
  const table = code ? MD_BANKS[code] ?? null : null;
  const xml = (input.xmlBic ?? "").trim().toUpperCase().replace(/\s+/g, "");
  const xmlHead = xml.length >= 8 && isValidBic(xml.slice(0, 8)) && xml.slice(4, 6) === "MD" ? xml.slice(0, 8) : null;
  if (xmlHead && (!table || table.bic === xmlHead)) return { bic: xmlHead, source: "xml", xmlMismatch: false };
  if (table) return { bic: table.bic, source: "table", xmlMismatch: Boolean(xmlHead) };
  return { bic: null, source: null, xmlMismatch: false };
}
