import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { isLineHeldForLayout } from "@/lib/layoutIssue";
import { isLineAlreadyPrinted } from "@/lib/workshopBoard/productionPick";

/** One transfer to print: a zone of one garment, with its artwork. */
export interface DtfFilmTransfer {
  tileId: string;
  fileId: string;
  widthCm: number;
  heightCm: number;
}

export interface DtfFilmTransfers {
  transfers: DtfFilmTransfer[];
  /** Transfers (zone × piece) that have no artwork uploaded yet. */
  missingArtworkCount: number;
  orderNumbers: number[];
}

/**
 * Every transfer of the given DTF lines, ready for the workshop film
 * (`/api/workshop-board/dtf-film`): each zone is printed once per garment, so
 * a 12-piece line with front + back gives 24 transfers.
 */
export function collectDtfFilmTransfers(lines: readonly WorkshopBoardLine[]): DtfFilmTransfers {
  const transfers: DtfFilmTransfer[] = [];
  const orderNumbers = new Set<number>();
  let missingArtworkCount = 0;

  for (const line of lines) {
    if (line.facts.kind !== "dtf") continue;
    const { quantity, transfers: zones } = line.facts.data;
    orderNumbers.add(line.orderNumber);
    for (const zone of zones) {
      if (!zone.fileId) {
        missingArtworkCount += quantity;
        continue;
      }
      for (let copy = 0; copy < quantity; copy++) {
        transfers.push({
          tileId: `${line.orderLineId}::${zone.zoneId}::${copy}`,
          fileId: zone.fileId,
          widthCm: zone.widthCm,
          heightCm: zone.heightCm,
        });
      }
    }
  }

  return { transfers, missingArtworkCount, orderNumbers: [...orderNumbers] };
}

/**
 * Every UV-DTF sticker of the given UV lines (technique «transfer»): each zone
 * once per piece, like DTF transfers, for the same film job.
 */
export function collectUvDtfFilmTransfers(lines: readonly WorkshopBoardLine[]): DtfFilmTransfers {
  const transfers: DtfFilmTransfer[] = [];
  const orderNumbers = new Set<number>();
  let missingArtworkCount = 0;

  for (const line of lines) {
    // A UV-DTF notebook: every cover layout file (front, back) once per copy, at the print size.
    if (isUvDtfNotebook(line)) {
      const nb = notebookTransferSize(line);
      const quantity: number = line.facts.kind === "notebook" ? line.facts.data.quantity : 0;
      // No print size frozen on the line, or no cover files: it cannot go on the film —
      // count it as missing (at least one notebook) so the modal warns instead of dropping it.
      if (!nb || line.files.length === 0) {
        missingArtworkCount += Math.max(1, quantity);
        continue;
      }
      orderNumbers.add(line.orderNumber);
      for (const f of line.files) {
        for (let copy = 0; copy < f.copies; copy++) {
          transfers.push({ tileId: `${line.orderLineId}::${f.id}::${copy}`, fileId: f.id, widthCm: nb.widthCm, heightCm: nb.heightCm });
        }
      }
      continue;
    }
    if (line.facts.kind !== "uv" || !line.facts.data.transfer) continue;
    const { quantity, zones } = line.facts.data;
    orderNumbers.add(line.orderNumber);
    for (const zone of zones) {
      if (!zone.fileId) {
        missingArtworkCount += quantity;
        continue;
      }
      for (let copy = 0; copy < quantity; copy++) {
        transfers.push({
          tileId: `${line.orderLineId}::${zone.zoneId}::${copy}`,
          fileId: zone.fileId,
          widthCm: zone.widthCm,
          heightCm: zone.heightCm,
        });
      }
    }
  }

  return { transfers, missingArtworkCount, orderNumbers: [...orderNumbers] };
}

/** A notebook line printed as UV-DTF (spiral notebooks). */
function isUvDtfNotebook(line: WorkshopBoardLine): boolean {
  return line.facts.kind === "notebook" && line.facts.data.transfer === true;
}

/** Cover size of a notebook line printed as UV-DTF (spiral notebooks), else null (also when the size is missing). */
function notebookTransferSize(line: WorkshopBoardLine): { widthCm: number; heightCm: number } | null {
  if (line.facts.kind !== "notebook" || !line.facts.data.transfer) return null;
  const { printWidthCm, printHeightCm } = line.facts.data;
  return printWidthCm != null && printHeightCm != null ? { widthCm: printWidthCm, heightCm: printHeightCm } : null;
}

/** True when the lines hold at least one UV-DTF line (the board offers its film). */
export function hasUvDtfLines(lines: readonly WorkshopBoardLine[]): boolean {
  return lines.some((l) => (l.facts.kind === "uv" && l.facts.data.transfer === true) || isUvDtfNotebook(l));
}

/** One board line the operator can tick into the film layout. */
export interface FilmLineChoice {
  orderLineId: string;
  /** «#9647.2/2» — order number, line index / lines in the order. */
  label: string;
  phone: string;
  clientName: string | null;
  status: string;
  /** Print sizes of the line's zones, e.g. ["12×19", "5×0.6"]. */
  sizes: string[];
  quantity: number;
  /** Ticked when the layout opens: everything not yet printing in the workshop. */
  defaultSelected: boolean;
}

function sizeText(widthCm: number, heightCm: number): string {
  return `${widthCm}×${heightCm}`;
}

/** The lines of a DTF (or UV-DTF) film card the operator picks from, in board order. */
export function filmLineChoices(
  lines: readonly WorkshopBoardLine[],
  method: "dtf" | "uv_dtf",
): FilmLineChoice[] {
  const out: FilmLineChoice[] = [];
  for (const line of lines) {
    // «Нужен макет»: not offered for the film at all until the file is replaced.
    if (isLineHeldForLayout(line)) continue;
    let sizes: string[];
    let quantity: number;
    if (method === "dtf" && line.facts.kind === "dtf") {
      sizes = line.facts.data.transfers.map((z) => sizeText(z.widthCm, z.heightCm));
      quantity = line.facts.data.quantity;
    } else if (method === "uv_dtf" && line.facts.kind === "uv" && line.facts.data.transfer) {
      sizes = line.facts.data.zones.map((z) => sizeText(z.widthCm, z.heightCm));
      quantity = line.facts.data.quantity;
    } else if (method === "uv_dtf" && line.facts.kind === "notebook" && isUvDtfNotebook(line)) {
      // Offered even without a print size / files: ticked, it shows up in «нет макета».
      const nb = notebookTransferSize(line);
      sizes = nb ? line.files.map(() => sizeText(nb.widthCm, nb.heightCm)) : [];
      quantity = line.facts.data.quantity;
    } else {
      continue;
    }
    out.push({
      orderLineId: line.orderLineId,
      label: `#${line.orderNumber}.${line.lineIndex}/${line.totalLines}`,
      phone: line.phone,
      clientName: line.clientName,
      status: boardLineStatus(line.status, line.lineStatus),
      sizes,
      quantity,
      defaultSelected: !isLineAlreadyPrinted(line),
    });
  }
  return out;
}

/** Board lines restricted to the ticked ones (by `orderLineId`). */
export function pickFilmLines(
  lines: readonly WorkshopBoardLine[],
  selected: ReadonlySet<string>,
): WorkshopBoardLine[] {
  return lines.filter((l) => selected.has(l.orderLineId) && !isLineHeldForLayout(l));
}

/**
 * Film downloaded: the ticked lines of the film's kind that were waiting
 * («Ждёт») go to «Печатается», like the notebook / mug «Собрать» — UV-DTF since
 * 2026-12-18, the DTF film since 2026-12-19 (owner). Lines already printing /
 * done, unticked lines and «Нужен макет» stay as they are.
 */
export function filmLinesToMarkPrinting(
  lines: readonly WorkshopBoardLine[],
  selected: ReadonlySet<string>,
  method: "dtf" | "uv_dtf",
): WorkshopBoardLine[] {
  const onFilm = (l: WorkshopBoardLine): boolean =>
    method === "dtf"
      ? l.facts.kind === "dtf"
      : (l.facts.kind === "uv" && l.facts.data.transfer === true) || isUvDtfNotebook(l);
  return pickFilmLines(lines, selected).filter(
    (l) => onFilm(l) && boardLineStatus(l.status, l.lineStatus) === "SENT_TO_WORKSHOP",
  );
}

/** UV-DTF film downloaded (owner, 2026-12-18): {@link filmLinesToMarkPrinting} for the UV-DTF film. */
export function uvDtfLinesToMarkPrinting(
  lines: readonly WorkshopBoardLine[],
  selected: ReadonlySet<string>,
): WorkshopBoardLine[] {
  return filmLinesToMarkPrinting(lines, selected, "uv_dtf");
}

/** Gap between transfer outlines the operator may choose (mm). */
export const FILM_GAP_MIN_MM = 0;
export const FILM_GAP_MAX_MM = 50;

/** Typed gap → a valid mm value (one decimal), or null when empty/invalid. */
export function parseFilmGapMm(raw: string): number | null {
  const text: string = raw.trim().replace(",", ".");
  if (text === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < FILM_GAP_MIN_MM || n > FILM_GAP_MAX_MM) return null;
  return Math.round(n * 10) / 10;
}
