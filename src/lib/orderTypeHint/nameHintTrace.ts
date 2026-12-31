/**
 * What an order was saved with although the file names (or the comment) say
 * otherwise, for the order history. Worked out on the server from the stored
 * lines, never from what the wizard claims. Pure.
 */
import { quantityOnlyInName } from "./nameQuantity";
import { suggestLineTypes, type TypeHintTarget } from "./orderTypeHint";

/** `OrderLog.action` of the entry. */
export const NAME_HINTS_LEFT_ACTION = "name_hints_left";

export type NameHintFinding =
  /** The name says `named` pieces, the line has 1. */
  | { kind: "quantity"; file: string; named: number }
  /** «Печать на бумаге» kept although the text names another product. */
  | { kind: "type"; file: string; target: TypeHintTarget };

export interface NameHintLine {
  productType: string;
  quantity: number | null;
  fileNames: readonly string[];
  inGiftSet: boolean;
  /** «Фотомагнит»: a chosen product, not a type left as it was. */
  magnet?: boolean;
}

export function nameHintFindings(lines: readonly NameHintLine[], notes: string | null): NameHintFinding[] {
  const out: NameHintFinding[] = [];
  for (const line of lines) {
    const file = line.fileNames[0];
    if (!file) continue;
    const named = quantityOnlyInName(line);
    if (named != null) out.push({ kind: "quantity", file, named });
    if (line.productType === "paper_print" && !line.inGiftSet && !line.magnet) {
      const hint = suggestLineTypes({ notes, fileNames: line.fileNames })[0];
      if (hint) out.push({ kind: "type", file, target: hint.target });
    }
  }
  return out;
}

const keyOf = (f: NameHintFinding): string => JSON.stringify([f.kind, f.file, f.kind === "quantity" ? f.named : f.target]);

/** Findings this save brought in: what was already so before an edit is not told again. */
export function newNameHintFindings(
  before: readonly NameHintFinding[],
  after: readonly NameHintFinding[],
): NameHintFinding[] {
  const known = new Set(before.map(keyOf));
  return after.filter((f) => !known.has(keyOf(f)));
}

/** `metadata.findings` of a history entry, well-formed ones only. */
export function parseNameHintFindings(metadata: Record<string, unknown> | null): NameHintFinding[] {
  const raw = metadata?.findings;
  if (!Array.isArray(raw)) return [];
  return (raw as (Partial<Record<string, unknown>> | null)[]).filter(
    (f) =>
      typeof f?.file === "string" &&
      ((f.kind === "quantity" && typeof f.named === "number") || (f.kind === "type" && typeof f.target === "string")),
  ) as unknown as NameHintFinding[];
}
