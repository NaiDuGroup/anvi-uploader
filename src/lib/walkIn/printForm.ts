import { isPhotoFile } from "@/lib/photoCrop/browser";
import { patchPhotoChoice, type PhotoChoice, type PhotoChoicePatch } from "@/lib/storefront/printForm";
import { photoPaperType, SHOP_PHOTO_DEFAULT_FINISH, SHOP_PHOTO_DEFAULT_SIZE, shopPhotoSize, type ShopPrintSides } from "@/lib/storefront/printPrices";
import { fileColor, type PrintColor } from "./paperUpload";
import { normalizeWalkInFile, walkInFileKind, type WalkInPrintFile } from "./printPrice";

/** The settings of the walk-in upload (`/`) and what each file ends up printed as. Pure. */

export type PrintKind = "photo" | "doc";

/** Sheets of a document. A4 and A3 are on the price list; the others the studio prices. */
export const DOC_PAPERS = ["A6", "A5", "A4", "A3", "A2", "A1", "A0", "other"] as const;
export type DocPaper = (typeof DOC_PAPERS)[number];

export interface CustomSize {
  width: string;
  height: string;
}

export interface PhotoSettings {
  choice: PhotoChoice;
  /** A typed size instead of the list's; null = `choice.photo.size`. */
  custom: CustomSize | null;
}

export interface DocSettings {
  paper: DocPaper;
  custom: CustomSize;
  /** Null until the customer chooses: pictures start in colour, documents in black and white. */
  color: PrintColor | null;
  sides: ShopPrintSides;
}

export interface PrintSettings {
  photo: PhotoSettings;
  doc: DocSettings;
  photoCopies: number;
  docCopies: number;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  photo: { choice: { photo: { size: SHOP_PHOTO_DEFAULT_SIZE, finish: SHOP_PHOTO_DEFAULT_FINISH, copies: 1 } }, custom: null },
  doc: { paper: "A4", custom: { width: "", height: "" }, color: null, sides: "one" },
  photoCopies: 1,
  docCopies: 1,
};

export type SettingsMode = "same" | "perFile";

export interface FormFile {
  file: { name: string; type?: string; size?: number };
  linkUrl?: string;
  pageCount?: number;
  /** The part of the page it was added in: «Фотопечать» or «Печать документов». */
  section: PrintKind;
  /** Its own settings; absent = the shared ones. */
  own?: PrintSettings;
}

const EXT_BY_TYPE: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/pjpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/tiff": "tif",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/avif": "avif",
  "application/pdf": "pdf",
};

/**
 * The name a picked file is sent under. The server, the workshop and the lab go
 * by the extension, and phones give names without one («1000012345»): it is
 * added from the file's type; a «.jfif» is a JPEG.
 */
export function uploadName({ name, type = "" }: { name: string; type?: string }): string {
  if (walkInFileKind({ fileName: name }) !== "other") return name;
  if (/\.(jfif|jif|jpe|pjpe?g|pjp)$/i.test(name)) return name.replace(/\.[^.]+$/, ".jpg");
  const ext: string | undefined = EXT_BY_TYPE[type.toLowerCase()];
  return ext ? `${name}.${ext}` : name;
}

/** A picture the page opens and frames: one the server knows as a picture too. */
export const isPicture = (name: string): boolean => ["picture", "tiff"].includes(walkInFileKind({ fileName: name }));

/** A link may hold photos; a PDF or a Word file is never a photo. */
export const canBePhoto = (f: FormFile): boolean => !!f.linkUrl || isPhotoFile(f.file);

/** What the file is printed as: a photo only in «Фотопечать», and only what can be one. */
export const kindOf = (f: FormFile): PrintKind => (f.section === "photo" && canBePhoto(f) ? "photo" : "doc");

/** Pictures put among the documents by mistake: photos from now on, in as many copies as typed. */
export function toPhotos<F extends FormFile>(files: readonly F[], shared: PrintSettings): { files: F[]; shared: PrintSettings } {
  const moves = (f: F): boolean => f.section === "doc" && isMisplacedPicture(f);
  const first: boolean = !files.some((f) => kindOf(f) === "photo");
  return {
    files: files.map((f) => (moves(f) ? { ...f, section: "photo", ...(f.own ? { own: { ...f.own, photoCopies: f.own.docCopies } } : {}) } : f)),
    shared: first ? { ...shared, photoCopies: shared.docCopies } : shared,
  };
}

/** A picture among the documents: it may be a photo. A scan in TIFF is not asked about. */
export const isMisplacedPicture = (f: FormFile): boolean => kindOf(f) === "doc" && !f.linkUrl && isPhotoFile(f.file) && !/\.tiff?$/i.test(f.file.name);

export const settingsOf = (f: FormFile, shared: PrintSettings, mode: SettingsMode): PrintSettings => (mode === "perFile" ? (f.own ?? shared) : shared);

/** Another size, finish or polaroid look; a size of the list replaces a typed one. */
export function patchPhoto(prev: PhotoSettings, patch: Omit<PhotoChoicePatch, "magnet">): PhotoSettings {
  return { choice: patchPhotoChoice(prev.choice, patch), custom: patch.size !== undefined ? null : prev.custom };
}

/** A typed size: without a polaroid card. */
export function typedPhotoSize(prev: PhotoSettings, custom: CustomSize): PhotoSettings {
  const size: string = shopPhotoSize(prev.choice.photo.size)?.cards ? SHOP_PHOTO_DEFAULT_SIZE : prev.choice.photo.size;
  return { choice: patchPhotoChoice(prev.choice, { size }), custom };
}

const typed = ({ width, height }: CustomSize): string => (width.trim() && height.trim() ? `other:${width.trim()}x${height.trim()}` : "other");

/** How a file is sent, drawn and priced with the settings as they are now. */
export function resolveFile(f: FormFile, shared: PrintSettings, mode: SettingsMode): WalkInPrintFile & { paperType: string; polaroid: boolean } {
  const s = settingsOf(f, shared, mode);
  const kind = kindOf(f);
  const base = {
    fileName: f.linkUrl ?? f.file.name,
    ...(f.linkUrl ? { link: true } : {}),
    bytes: f.file.size,
    pageCount: f.pageCount,
  };
  if (kind === "doc") {
    return {
      ...base,
      polaroid: false,
      copies: s.docCopies,
      color: fileColor({ file: f.file, linkUrl: f.linkUrl, color: f.own?.doc.color ?? undefined }, shared.doc.color, mode),
      paperType: s.doc.paper === "other" ? typed(s.doc.custom) : s.doc.paper,
      print: { kind, sides: s.doc.sides },
    };
  }
  const { size, finish, card, whole } = s.photo.choice.photo;
  const custom = s.photo.custom;
  const file = normalizeWalkInFile({
    ...base,
    copies: s.photoCopies,
    color: "color" as const,
    paperType: custom ? typed(custom) : photoPaperType(size),
    print: custom
      ? { kind, size: null, finish }
      : { kind, size, finish, ...(card ? { card } : {}), ...(whole ? { whole } : {}) },
  });
  return { ...file, polaroid: !custom && !!shopPhotoSize(size)?.cards };
}
