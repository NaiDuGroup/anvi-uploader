import { hasLfLineExtras, type LfLineExtrasInput } from "./lfLineExtras";
import {
  computeLfFinishing,
  LF_EDGES,
  LF_EYELET_COUNT_MAX,
  LF_EYELET_SPACING_DEFAULT_CM,
  normalizeLfFinishing,
  type LfEdge,
  type LfEyeletsInput,
  type LfFinishingData,
  type LfFinishingInput,
} from "./lfFinishing";
import { lfMaterialFamilyKey } from "./lfMaterialFamily";

/**
 * Banner finishing («с люверсами или без») of an order-wizard row. The row
 * keeps what is priced and saved in `lfExtras.finishing`; {@link LfEyeletsPick}
 * adds what that cannot say: «Без люверсов» chosen on purpose, or «Своё
 * количество» while its number is being typed. Pure and client-safe.
 */

/** Outdoor banner family (as the storefront's «banner» material); roll-up media are other families. */
const LF_BANNER_FAMILY = "banner matt";

/** Materials with finishing: the outdoor banner roll of any width. */
export function isLfBannerMaterial(materialName: string | null | undefined): boolean {
  return !!materialName && lfMaterialFamilyKey(materialName).toLowerCase() === LF_BANNER_FAMILY;
}

/** `unasked`: shown for a stored line that says nothing about its finishing, until somebody answers. */
export type LfEyeletsPick = { mode: "none"; unasked?: true } | { mode: "count"; text: string };
export type LfEyeletsMode = LfEyeletsInput["mode"] | "none";

/** The row fields the finishing block reads and writes. */
export interface LfFinishingRow {
  lfExtras?: LfLineExtrasInput | null;
  lfEyeletsPick?: LfEyeletsPick | null;
}

/** The chosen eyelet option; null = not answered yet. */
export function lfEyeletsMode(row: LfFinishingRow): LfEyeletsMode | null {
  return row.lfExtras?.finishing?.eyelets?.mode ?? row.lfEyeletsPick?.mode ?? null;
}

/** Text of the «Своё количество» field. */
export function lfEyeletsCountText(row: LfFinishingRow): string {
  if (row.lfEyeletsPick?.mode === "count") return row.lfEyeletsPick.text;
  const e = row.lfExtras?.finishing?.eyelets;
  return e?.mode === "count" ? String(e.count) : "";
}

/** Whole eyelets 1…200, or null. */
export function parseLfEyeletCount(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = parseInt(text, 10);
  return n >= 1 && n <= LF_EYELET_COUNT_MAX ? n : null;
}

/** What is still missing on a banner row; null = the row may go on. A stand set has its own finishing. */
export function lfFinishingRowProblem(row: LfFinishingRow): "eyelets_required" | "eyelet_count" | null {
  if (row.lfExtras?.kit) return null;
  const mode = lfEyeletsMode(row);
  if (mode === null) return "eyelets_required";
  return mode === "count" && !row.lfExtras?.finishing?.eyelets ? "eyelet_count" : null;
}

/** The finishing was touched: «Без люверсов» of a line that never had the question is an answer now. */
function answeredPick(row: LfFinishingRow): LfEyeletsPick | null {
  const pick = row.lfEyeletsPick ?? null;
  return pick?.mode === "none" ? { mode: "none" } : pick;
}

/**
 * `lfFinishing` of a row's request: what was chosen; `{}` = asked and nothing
 * chosen (stored as `noFinishing`); null = nothing is known.
 */
export function lfRowFinishingInput(row: LfFinishingRow): LfFinishingInput | null {
  const chosen = normalizeLfFinishing(row.lfExtras?.finishing);
  if (chosen || row.lfExtras?.kit) return chosen;
  return row.lfEyeletsPick?.mode === "none" && !row.lfEyeletsPick.unasked ? {} : null;
}

function withFinishing(row: LfFinishingRow, patch: Partial<LfFinishingInput>, pick: LfEyeletsPick | null): Required<LfFinishingRow> {
  const extras: LfLineExtrasInput = {
    finishing: normalizeLfFinishing({ ...row.lfExtras?.finishing, ...patch }),
    kit: row.lfExtras?.kit ?? null,
  };
  return { lfExtras: hasLfLineExtras(extras) ? extras : null, lfEyeletsPick: pick };
}

/** Eyelet option clicked. */
export function withLfEyeletsMode(row: LfFinishingRow, mode: LfEyeletsMode): Required<LfFinishingRow> {
  if (mode === lfEyeletsMode(row)) return { lfExtras: row.lfExtras ?? null, lfEyeletsPick: answeredPick(row) };
  if (mode === "none") return withFinishing(row, { eyelets: undefined }, { mode: "none" });
  if (mode === "count") return withLfEyeletCountText(row, "");
  return withFinishing(
    row,
    { eyelets: mode === "corners" ? { mode } : { mode, spacingCm: LF_EYELET_SPACING_DEFAULT_CM } },
    null,
  );
}

/** Step of «По периметру» clicked (edges of a loaded line stay). */
export function withLfEyeletSpacing(row: LfFinishingRow, spacingCm: number): Required<LfFinishingRow> {
  const e = row.lfExtras?.finishing?.eyelets;
  return withFinishing(row, { eyelets: { ...(e?.mode === "spacing" ? e : {}), mode: "spacing", spacingCm } }, null);
}

/**
 * «Своё количество» typed: the field keeps exactly what was typed («1.5», «-5»
 * never turn into 15 or 5); anything but a whole 1…200 is not priced.
 */
export function withLfEyeletCountText(row: LfFinishingRow, text: string): Required<LfFinishingRow> {
  const count = parseLfEyeletCount(text);
  return withFinishing(row, { eyelets: count === null ? undefined : { mode: "count", count } }, { mode: "count", text });
}

export function withLfHem(row: LfFinishingRow, hem: boolean): Required<LfFinishingRow> {
  return withFinishing(row, { hem }, answeredPick(row));
}

export function withLfPocketToggled(row: LfFinishingRow, edge: LfEdge): Required<LfFinishingRow> {
  const now: LfEdge[] = row.lfExtras?.finishing?.pockets ?? [];
  return withFinishing(
    row,
    { pockets: LF_EDGES.filter((e) => (e === edge ? !now.includes(e) : now.includes(e))) },
    answeredPick(row),
  );
}

/** Material changed: the finishing stays between banner rolls, any other change forgets it (a stand set stays). */
export function lfFinishingAfterMaterial(
  row: LfFinishingRow,
  fromMaterialName: string | null | undefined,
  toMaterialName: string | null | undefined,
): LfFinishingRow {
  if (isLfBannerMaterial(fromMaterialName) && isLfBannerMaterial(toMaterialName)) return {};
  return withFinishing(row, { hem: undefined, pockets: undefined, eyelets: undefined }, null);
}

/**
 * Row of a stored line: one saved without eyelets counts as «Без люверсов», so
 * old orders stay editable; a line never asked stays so until it is touched.
 */
export function lfFinishingRowFromStored(stored: {
  finishing?: { input: LfFinishingInput } | null;
  noFinishing?: true;
  kit?: { id: NonNullable<LfLineExtrasInput["kit"]> } | null;
}): Required<LfFinishingRow> {
  const input = stored.finishing?.input ?? null;
  return withFinishing(
    { lfExtras: { finishing: input, kit: stored.kit?.id ?? null } },
    {},
    input?.eyelets ? null : { mode: "none", ...(input || stored.noFinishing ? {} : { unasked: true as const }) },
  );
}

/** Edit payload: always explicit, `null` clears what the line had ({@link lfRowFinishingInput}). */
export function lfExtrasUpdateFields(row: LfFinishingRow): {
  lfFinishing: LfFinishingInput | null;
  lfKit: LfLineExtrasInput["kit"] | null;
} {
  return { lfFinishing: lfRowFinishingInput(row), lfKit: row.lfExtras?.kit ?? null };
}

/** New order line: the row on the screen is the answer, also for a repeated line that never had the question. */
export function lfExtrasCreateFields(row: LfFinishingRow): Partial<ReturnType<typeof lfExtrasUpdateFields>> {
  const fields = lfExtrasUpdateFields({ ...row, lfEyeletsPick: answeredPick(row) });
  return fields.lfFinishing || fields.lfKit ? fields : {};
}

/** Words of the finishing texts (`t.bannerFinishing`). */
export interface LfFinishingWords {
  textNone: string;
  textCorners: (count: number) => string;
  textSpacing: (cm: number, count: number) => string;
  textCount: (count: number) => string;
  hem: string;
  pockets: string;
  edges: Record<LfEdge, string>;
}

/** «Люверсы каждые ≤50 см (12 шт.), проклейка края, карманы: верх, низ» in the user's language; counts per piece. */
export function lfFinishingText(data: LfFinishingData | null | undefined, w: LfFinishingWords): string {
  if (!data) return "";
  const parts: string[] = [];
  const e = data.eyelets;
  if (e) {
    parts.push(
      e.mode === "corners"
        ? w.textCorners(e.countPerPiece)
        : e.mode === "count"
          ? w.textCount(e.countPerPiece)
          : w.textSpacing(e.spacingCm ?? 0, e.countPerPiece) +
            (e.edges.length < 4 ? ` ${e.edges.map((x) => w.edges[x]).join(", ")}` : ""),
    );
  }
  if (data.hem) parts.push(w.hem);
  if (data.pockets) parts.push(`${w.pockets}: ${data.pockets.edges.map((x) => w.edges[x]).join(", ")}`);
  return parts.join(" · ");
}

/** Confirm step of a banner row: its finishing, or «Без люверсов». */
export function lfFinishingRowText(
  row: LfFinishingRow,
  size: { widthCm: number; heightCm: number },
  w: LfFinishingWords,
): string {
  const data = computeLfFinishing(row.lfExtras?.finishing, size.widthCm, size.heightCm, 1);
  return [data?.eyelets ? "" : w.textNone, lfFinishingText(data, w)].filter(Boolean).join(" · ");
}
