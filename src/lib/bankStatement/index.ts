import { parseMaibCsv } from "./parseMaibCsv";
import { parseMaibExtrasTxt } from "./parseMaibExtrasTxt";
import type { ParsedStatement, ParseOptions } from "./types";

export * from "./types";
export { parseMaibCsv } from "./parseMaibCsv";
export { parseMaibExtrasTxt } from "./parseMaibExtrasTxt";

/**
 * Supported statement formats.
 *  - `maib_csv`: MAIB current-account statement CSV.
 *  - `maib_card_csv`: MAIB card-account ("BATCH") statement CSV. Same column
 *    layout as the account export, but the opening-balance row may be `null`.
 *  - `maib_extras_txt`: MAIB "EXTRAS DIN CONT" plain-text long-period export
 *    (current or card account — same layout).
 *  - `maib_api`: rows pulled from the MAIB Business API (`src/lib/maibApi`).
 *    Not a file: it is parsed from the bank's XML answer, never uploaded.
 */
export const STATEMENT_FORMATS = [
  "maib_csv",
  "maib_card_csv",
  "maib_extras_txt",
  "maib_api",
] as const;
export type StatementFormat = (typeof STATEMENT_FORMATS)[number];

/** Formats a person can upload as a file («Сверка» upload buttons). */
export const FILE_STATEMENT_FORMATS = [
  "maib_csv",
  "maib_card_csv",
  "maib_extras_txt",
] as const satisfies readonly StatementFormat[];
export type FileStatementFormat = (typeof FILE_STATEMENT_FORMATS)[number];

export function isFileStatementFormat(value: unknown): value is FileStatementFormat {
  return typeof value === "string" && (FILE_STATEMENT_FORMATS as readonly string[]).includes(value);
}

/**
 * Parses a bank statement by format id. Kept as a thin dispatcher so formats
 * can diverge later without touching callers.
 */
export function parseStatement(
  format: StatementFormat,
  content: string,
  options: ParseOptions = {},
): ParsedStatement {
  switch (format) {
    case "maib_csv":
    case "maib_card_csv":
      return parseMaibCsv(content, options);
    case "maib_extras_txt":
      return parseMaibExtrasTxt(content, options);
    case "maib_api":
      throw new Error("maib_api statements come from the bank API (src/lib/maibApi), not from a file");
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported statement format: ${String(exhaustive)}`);
    }
  }
}
