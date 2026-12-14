/** Extensions a customer's artwork may have; anything else after the last dot is a part of the name. */
const KNOWN: ReadonlySet<string> = new Set(
  "png jpg jpeg jfif webp gif bmp avif heic heif tif tiff svg pdf ai eps ps psd psb cdr indd zip rar 7z doc docx ppt pptx xls xlsx txt".split(" "),
);
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" };

/** Type of a file by its first bytes (phones hand over «IMG_0001» with no extension and, at times, no type). */
export function sniffFileType(head: Uint8Array): string | null {
  const ascii = (from: number, to: number): string => String.fromCharCode(...head.subarray(from, to));
  if (head[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

/** The same file under a name with its extension («IMG_0001» → «IMG_0001.jpg»); unchanged when it has one or the type is not known. */
export async function withFileExtension(file: File): Promise<File> {
  const dot: number = file.name.lastIndexOf(".");
  if (dot > 0 && KNOWN.has(file.name.slice(dot + 1).toLowerCase())) return file;
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer().catch(() => new ArrayBuffer(0)));
  const type: string | null = sniffFileType(head);
  return type ? new File([file], `${file.name.replace(/\.+$/, "") || "file"}.${TYPES[type]}`, { type, lastModified: file.lastModified }) : file;
}
