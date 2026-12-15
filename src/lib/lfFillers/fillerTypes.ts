/**
 * «Для остатков»: the studio's own artwork that fills the empty spots of a
 * wide-format roll layout. Shared shapes and rules, client-safe (no DB).
 */
import { resolveGalleryWrapCm, LF_CANVAS_GALLERY_WRAP_CM } from "@/lib/largeFormat/lfLayoutBorder";

/** Only oracal, canvas and photo paper rolls take fillers. */
export const LF_FILLER_KINDS = ["oracal", "canvas", "photo"] as const;
export type LfFillerKind = (typeof LF_FILLER_KINDS)[number];

export function isLfFillerKind(value: unknown): value is LfFillerKind {
  return typeof value === "string" && (LF_FILLER_KINDS as readonly string[]).includes(value);
}

const ORACAL_PATTERN = /oracal|оракал/i;
/** «PHOTO PAPER 200G 1.07*75m», «Photo Paper SOL WB Prime Art 200g …», «фотобумага 230 г», «hârtie foto». */
const PHOTO_PAPER_PATTERN = /photo\s*paper|фото\s*бумаг|fotopapier|h[âa]rtie\s*foto/i;

/** Filler material of a roll by its catalog name; null = no fillers on it (banner, paper, …). */
export function lfFillerKindOfMaterial(materialName: string | null | undefined): LfFillerKind | null {
  if (!materialName) return null;
  if (resolveGalleryWrapCm(materialName) > 0) return "canvas";
  if (ORACAL_PATTERN.test(materialName)) return "oracal";
  return PHOTO_PAPER_PATTERN.test(materialName) ? "photo" : null;
}

/** Margin on every side of a filler on the roll: canvas wraps like client canvas, oracal and photo paper have none. */
export function lfFillerMarginCm(kind: LfFillerKind): number {
  return kind === "canvas" ? LF_CANVAS_GALLERY_WRAP_CM : 0;
}

/** What a filler takes on the roll (without the gap). */
export function lfFillerFootprint(design: { materialKind: LfFillerKind; widthCm: number; heightCm: number }): {
  widthCm: number;
  heightCm: number;
} {
  const margin = 2 * lfFillerMarginCm(design.materialKind);
  return { widthCm: design.widthCm + margin, heightCm: design.heightCm + margin };
}

export const LF_FILLER_TITLE_MAX = 120;
export const LF_FILLER_LIMIT_DEFAULT = 10;
export const LF_FILLER_LIMIT_MAX = 1000;
export const LF_FILLER_SHELF_MAX = 100_000;
export const LF_FILLER_SIDE_MIN_CM = 3;
export const LF_FILLER_SIDE_MAX_CM = 300;
export const LF_FILLER_FILE_MAX_BYTES = 100 * 1024 * 1024;
/** What the layout PDF can embed. */
export const LF_FILLER_FILE_EXTS = ["pdf", "png", "jpg", "jpeg", "tif", "tiff"] as const;
export const LF_FILLER_FILE_ACCEPT = LF_FILLER_FILE_EXTS.map((e) => `.${e}`).join(",");

export function isLfFillerFileName(fileName: string): boolean {
  const ext = /\.([^.]+)$/.exec(fileName.trim())?.[1]?.toLowerCase() ?? "";
  return (LF_FILLER_FILE_EXTS as readonly string[]).includes(ext);
}

/** One design as the API returns it. */
export interface LfFillerDesignJson {
  id: string;
  title: string;
  materialKind: LfFillerKind;
  fileName: string;
  sizeBytes: number | null;
  pixelWidth: number | null;
  pixelHeight: number | null;
  dpi: number | null;
  widthMm: number | null;
  heightMm: number | null;
  pageCount: number | null;
  /** Finished size, without the canvas margin. */
  widthCm: number;
  heightCm: number;
  stockLimit: number;
  onShelf: number;
  printedTotal: number;
  createdAt: string;
  archivedAt: string | null;
}

/** Below this many pixels per inch at the finished size the print looks soft. */
export const LF_FILLER_LOW_DPI = 100;
/** The artwork is stretched to the size: more than this share off is visible. */
const ASPECT_TOLERANCE = 0.03;

export type LfFillerWarning =
  | { code: "aspect"; /** Size the file would fit without stretching. */ fitsWidthCm: number; fitsHeightCm: number }
  | { code: "lowres"; dpi: number }
  | { code: "pages"; pages: number };

export interface LfFillerFileFacts {
  pixelWidth: number | null;
  pixelHeight: number | null;
  widthMm: number | null;
  heightMm: number | null;
  pageCount: number | null;
}

/**
 * What to warn about before a design is printed (never blocks): proportions
 * unlike the size, too few pixels, a PDF with more pages than the one printed.
 * The file may lie either way.
 */
export function lfFillerWarnings(
  file: LfFillerFileFacts | null | undefined,
  size: { widthCm: number; heightCm: number } | null | undefined,
): LfFillerWarning[] {
  if (!file) return [];
  const out: LfFillerWarning[] = [];
  const fw = file.pixelWidth ?? file.widthMm;
  const fh = file.pixelHeight ?? file.heightMm;
  if (size && size.widthCm > 0 && size.heightCm > 0 && fw && fh) {
    const long = Math.max(fw, fh);
    const short = Math.min(fw, fh);
    const sizeLong = Math.max(size.widthCm, size.heightCm);
    const sizeShort = Math.min(size.widthCm, size.heightCm);
    if (Math.abs(Math.log(long / short / (sizeLong / sizeShort))) > Math.log(1 + ASPECT_TOLERANCE)) {
      // The short side the file would have at the long side of the size.
      const wouldBe = Math.round((short / long) * sizeLong * 10) / 10;
      out.push({
        code: "aspect",
        ...(size.widthCm >= size.heightCm
          ? { fitsWidthCm: sizeLong, fitsHeightCm: wouldBe }
          : { fitsWidthCm: wouldBe, fitsHeightCm: sizeLong }),
      });
    }
    if (file.pixelWidth && file.pixelHeight) {
      const dpi = Math.round(Math.min(long / sizeLong, short / sizeShort) * 2.54);
      if (dpi < LF_FILLER_LOW_DPI) out.push({ code: "lowres", dpi });
    }
  }
  if (file.pageCount && file.pageCount > 1) out.push({ code: "pages", pages: file.pageCount });
  return out;
}

/** Codes of the filler endpoints (`{ error, code }`); the UI shows its own texts. */
export type LfFillerErrorCode =
  | "invalid"
  | "not_found"
  | "unsupported_file"
  | "file_too_large"
  | "file_missing"
  | "file_unreadable"
  | "shelf_changed"
  | "material_locked"
  | "material_not_supported"
  | "design_not_found"
  | "design_wrong_material"
  | "design_archived"
  | "design_size_changed"
  | "print_id_conflict"
  | "repeat_layout"
  | "layout_invalid"
  | "failed";

/** `POST /api/workshop-board/filler-print` */
export interface LfFillerPrintRequest {
  printId: string;
  materialLabel: string;
  /** Client lines and tiles of the layout: recognise the same layout counted again. */
  orderLineIds: string[];
  tileIds: string[];
  items: Array<{ designId: string; pieces: number }>;
  /** The operator confirmed that this layout really was printed once more. */
  confirmRepeat?: boolean;
}

export interface LfFillerPrintResult {
  printId: string;
  /** True when this print id was counted before: nothing was added now. */
  alreadyCounted: boolean;
  pieces: number;
  areaM2: number;
  createdAt: string;
  items: Array<{ designId: string; title: string; pieces: number; onShelf: number; stockLimit: number }>;
}
