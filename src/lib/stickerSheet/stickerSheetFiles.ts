/**
 * «Наклейки на листе» · «Пакет файлов»: many designs on ONE sticker line,
 * each file with its own copies, all pieces pooled onto the A3 pages (same
 * grid, same per-sheet count as a one-design line of that many pieces).
 * Pure (wizard, server, board).
 *
 * Copies are read from the names the client sends (prod #11669: folders
 * «10x9cm, 2 buc de fiecare, …»): «N buc», «N buc fiecare», «N buc de
 * fiecare», «N шт», «N pcs», «x N» / «N x» (not a size), «N copii». The
 * file's own name wins over its folders (nearest folder first). Size
 * «10x9cm» / «100x90 mm» / «3x3_cm» prefills the line size. Whole sheets
 * («5 foi A4», «5 листов A3») switch the pack to «листов» ({@link stickerSheetsFromPath})
 * and are never read as pieces.
 */

/** Max designs on one pooled line (same cap as the large-format «Пакет файлов»). */
export const STICKER_POOLED_MAX_FILES = 2000;

const collator = new Intl.Collator(["ru", "en", "ro"], { numeric: true, sensitivity: "base" });

/** «file2» before «file10»; ties broken by plain order. */
export function stickerNaturalCompare(a: string, b: string): number {
  const c = collator.compare(a, b);
  if (c !== 0) return c;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The same by the names without their extension: «Back.jpg» before
 * «Back (2).jpg», as Windows numbers copies (with the extension the dot sorts
 * after the bracket). Not for pooled stickers: their stored order must stay.
 */
export function fileNameNaturalCompare(a: string, b: string): number {
  const stem = (s: string): string => s.replace(/\.[a-z0-9]{2,4}$/i, "");
  return stickerNaturalCompare(stem(a), stem(b)) || stickerNaturalCompare(a, b);
}

/** Files of a pooled line in print order: natural name order, then id. */
export function stickerPooledFileOrder<F extends { id: string; fileName: string }>(files: readonly F[]): F[] {
  return [...files].sort((a, b) => stickerNaturalCompare(a.fileName, b.fileName) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Pieces of a pooled line: Σ copies (each at least 1). */
export function stickerPooledPieces(files: ReadonlyArray<{ copies?: number | null }>): number {
  return files.reduce((s, f) => s + Math.max(1, Math.floor(f.copies ?? 1)), 0);
}

/**
 * The file of every sticker slot, page by page (files in order, copies
 * consecutive), `perPage` slots a page; at least `minPages` pages.
 */
export function stickerPooledPages(
  files: ReadonlyArray<{ id: string; copies?: number | null }>,
  perPage: number,
  minPages = 0,
): string[][] {
  const pieces: string[] = [];
  for (const f of files) for (let i = 0; i < Math.max(1, Math.floor(f.copies ?? 1)); i++) pieces.push(f.id);
  const pages = Math.max(minPages, perPage > 0 ? Math.ceil(pieces.length / perPage) : 0);
  return Array.from({ length: pages }, (_, p) => pieces.slice(p * perPage, (p + 1) * perPage));
}

/**
 * Whole sheets stated in a name — the client buys sheets, as many stickers as
 * fit (prod #12112 «stickere_3x3_cm_taiere_contur_5_foi_A4.png»): «5 foi A4»,
 * «5_foi_A4», «5 foi», «1 foaie», «5 coli A4», «5 file A4» (ro; «file» only
 * with the format), «5 листов A4», «5 листа», «1 лист», «5 sheets A3». The
 * format after it: A4 / A3 (the line's A4+ / A3+ sheet).
 */
const SHEETS_PATTERN =
  /(?:^|[^\d.,x×a-zа-я])(\d{1,3})[\s_\-]*(?:foi|foaie|coli|coal[aă]|листов|листа|лист|sheets?|file(?=[\s_\-]*[aа][34](?!\d)))(?![a-zа-яăâîșț])(?:[\s_\-]*([aа][34])(?!\d))?/i;

const NUM = String.raw`(\d{1,4})`;
const COPY_PATTERNS: RegExp[] = [
  // «5 buc», «5 buc fiecare», «5 buc de fiecare», «5 buc.», «5buc»
  new RegExp(String.raw`(?:^|[^\d.,x×])${NUM}\s*buc(?:ăți|ati|\.)?(?![a-zăâîșț])`, "i"),
  // «5 шт», «5 шт.», «5штук»
  new RegExp(String.raw`(?:^|[^\d.,x×])${NUM}\s*шт`, "i"),
  // «5 pcs», «5 pc», «5 pieces»
  new RegExp(String.raw`(?:^|[^\d.,x×])${NUM}\s*(?:pcs|pc|pieces)\b`, "i"),
  // «5 copii», «5 copies», «5 exemplare»
  new RegExp(String.raw`(?:^|[^\d.,x×])${NUM}\s*(?:copii|copies|copy|exemplare|ex\b)`, "i"),
  // «x5», «x 5», «×5» (not part of a size «10x9»)
  new RegExp(String.raw`(?:^|[\s_(\-])[x×]\s*${NUM}(?![\d.,]*\s*(?:cm|mm|[x×]))(?:$|[\s_)\-.])`, "i"),
  // «5x» / «5 x» alone (not «10x9»)
  new RegExp(String.raw`(?:^|[\s_(\-])${NUM}\s*[x×](?=$|[\s_)\-.])(?!\s*\d)`, "i"),
];

function copiesInSegment(segment: string): number | null {
  // A sheet count («5 foi A4», «x 5 листов») is never a count of pieces.
  const name = segment.replace(/\.[a-z0-9]{2,4}$/i, "").replace(new RegExp(SHEETS_PATTERN.source, "gi"), " ");
  for (const re of COPY_PATTERNS) {
    const m = re.exec(name);
    if (m) {
      const n = Number.parseInt(m[1]!, 10);
      if (Number.isInteger(n) && n >= 1 && n <= 10_000) return n;
    }
  }
  return null;
}

/**
 * Copies stated in a file's path («folder/sub/name.jpg»): its own name
 * first, then the folders from the nearest. Null when nothing is stated.
 */
export function stickerCopiesFromPath(path: string): { copies: number; from: "file" | "folder" } | null {
  const parts = path.split(/[/\\]/).filter(Boolean);
  const own = parts.pop() ?? "";
  const fromFile = copiesInSegment(own);
  if (fromFile != null) return { copies: fromFile, from: "file" };
  for (let i = parts.length - 1; i >= 0; i--) {
    const n = copiesInSegment(parts[i]!);
    if (n != null) return { copies: n, from: "folder" };
  }
  return null;
}

/** Sticker size stated in a path («10x9cm», «100 x 90 mm», «10×9 см», «3x3_cm»), mm; nearest segment first. */
export function stickerSizeFromPath(path: string): { widthMm: number; heightMm: number } | null {
  const parts = path.split(/[/\\]/).filter(Boolean).reverse();
  const re = /(\d{1,3}(?:[.,]\d)?)[\s_]*[x×х][\s_]*(\d{1,3}(?:[.,]\d)?)[\s_]*(cm|mm|см|мм)/i;
  for (const p of parts) {
    const m = re.exec(p);
    if (!m) continue;
    const k = /^(cm|см)$/i.test(m[3]!) ? 10 : 1;
    const w = Number.parseFloat(m[1]!.replace(",", ".")) * k;
    const h = Number.parseFloat(m[2]!.replace(",", ".")) * k;
    if (w > 0 && h > 0) return { widthMm: w, heightMm: h };
  }
  return null;
}

/** Sheets and format (null = not stated) in one path segment. */
function sheetsInSegment(segment: string): { sheets: number; format: "A4" | "A3" | null } | null {
  const name = segment.replace(/\.[a-z0-9]{2,4}$/i, "");
  const m = SHEETS_PATTERN.exec(name);
  if (!m) return null;
  const n = Number.parseInt(m[1]!, 10);
  if (!Number.isInteger(n) || n < 1 || n > 999) return null;
  // «A4» / «А4» (Cyrillic А too).
  const format = m[2] ? (m[2].endsWith("4") ? "A4" : "A3") : null;
  return { sheets: n, format };
}

/**
 * Sheets stated in a file's path («folder/sub/name.png»): its own name first,
 * then the folders from the nearest. Null when nothing is stated.
 */
export function stickerSheetsFromPath(path: string): { sheets: number; format: "A4" | "A3" | null; from: "file" | "folder" } | null {
  const parts = path.split(/[/\\]/).filter(Boolean);
  const own = parts.pop() ?? "";
  const fromFile = sheetsInSegment(own);
  if (fromFile) return { ...fromFile, from: "file" };
  for (let i = parts.length - 1; i >= 0; i--) {
    const r = sheetsInSegment(parts[i]!);
    if (r) return { ...r, from: "folder" };
  }
  return null;
}
