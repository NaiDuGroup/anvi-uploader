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
  /** Null until the customer chooses: a picture is a photo, anything else a document. */
  kind: PrintKind | null;
  photo: PhotoSettings;
  doc: DocSettings;
  photoCopies: number;
  docCopies: number;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  kind: null,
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

const presetKind = (f: FormFile): PrintKind => (!f.linkUrl && isPhotoFile(f.file) ? "photo" : "doc");

/** What the file is printed as. Chosen for all wins over its own in «same», the other way round in «perFile». */
export function kindOf(f: FormFile, shared: PrintSettings, mode: SettingsMode): PrintKind {
  const chosen: PrintKind | null = mode === "same" ? (shared.kind ?? f.own?.kind ?? null) : f.own ? f.own.kind : shared.kind;
  if (chosen === "photo" && !canBePhoto(f)) return "doc";
  return chosen ?? presetKind(f);
}

/** Another kind for everything that was `from`: the copies stay as typed; null = some files were one, some the other. */
export function switchKind(s: PrintSettings, from: PrintKind | null, to: PrintKind): PrintSettings {
  if (!from || from === to) return { ...s, kind: to };
  return { ...s, kind: to, ...(to === "photo" ? { photoCopies: s.docCopies } : { docCopies: s.photoCopies }) };
}

export const settingsOf = (f: FormFile, shared: PrintSettings, mode: SettingsMode): PrintSettings => (mode === "perFile" ? (f.own ?? shared) : shared);

/** Another size, finish, magnet or polaroid look; a size of the list replaces a typed one, and so does a magnet. */
export function patchPhoto(prev: PhotoSettings, patch: PhotoChoicePatch): PhotoSettings {
  const listed: boolean = patch.size !== undefined || patch.magnet === true;
  return { choice: patchPhotoChoice(prev.choice, patch), custom: listed ? null : prev.custom };
}

/** A typed size: on paper only, and without a polaroid card. */
export function typedPhotoSize(prev: PhotoSettings, custom: CustomSize): PhotoSettings {
  const size: string = shopPhotoSize(prev.choice.photo.size)?.cards ? SHOP_PHOTO_DEFAULT_SIZE : prev.choice.photo.size;
  return { choice: patchPhotoChoice(prev.choice, { magnet: false, size }), custom };
}

const typed = ({ width, height }: CustomSize): string => (width.trim() && height.trim() ? `other:${width.trim()}x${height.trim()}` : "other");

/** How a file is sent, drawn and priced with the settings as they are now. */
export function resolveFile(f: FormFile, shared: PrintSettings, mode: SettingsMode): WalkInPrintFile & { paperType: string; polaroid: boolean } {
  const s = settingsOf(f, shared, mode);
  const kind = kindOf(f, shared, mode);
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
  const { size, finish, magnet, card, whole } = s.photo.choice.photo;
  const custom = s.photo.custom;
  const file = normalizeWalkInFile({
    ...base,
    copies: s.photoCopies,
    color: "color" as const,
    paperType: custom ? typed(custom) : photoPaperType(size),
    print: custom
      ? { kind, size: null, finish }
      : { kind, size, finish, ...(magnet ? { magnet } : {}), ...(card ? { card } : {}), ...(whole ? { whole } : {}) },
  });
  return { ...file, polaroid: !custom && !!shopPhotoSize(size)?.cards };
}
