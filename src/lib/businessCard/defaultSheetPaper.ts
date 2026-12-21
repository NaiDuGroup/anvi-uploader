import { isRegularSheetPaper } from "./a3NativePaper";

/** Weight of a sheet paper (g/m²): `gsm`, else the «350gr» in its name. */
export function sheetPaperGsm(p: { name: string; gsm?: number | null }): number | null {
  if (p.gsm != null) return p.gsm;
  const m = /(?<!\d)(\d{2,3})\s*(?:g|г)/i.exec(p.name);
  return m ? Number(m[1]) : null;
}

/** The weight a product is usually printed on; the others start with the first paper of the list. */
const USUAL_GSM: Readonly<Record<string, number>> = { business_card: 350, postcard: 300 };

/**
 * Paper a new line of a product starts with: business cards 350 g, postcards
 * 300 g — or the nearest weight there is (the heavier of two) — flyers the
 * first paper. Textured A3+-only and sticker papers are never the default.
 */
export function defaultSheetPaperId(
  productType: string,
  papers: readonly {
    id: string;
    name: string;
    gsm?: number | null;
    sheetWidthCm?: number;
    sheetHeightCm?: number;
  }[],
): string | null {
  const regular = papers.filter((p) => isRegularSheetPaper(p));
  const usual = USUAL_GSM[productType];
  if (usual != null) {
    const weighed = regular
      .map((p) => ({ id: p.id, gsm: sheetPaperGsm(p) }))
      .filter((p): p is { id: string; gsm: number } => p.gsm != null);
    if (weighed.length > 0) {
      return weighed.reduce((a, b) => {
        const da = Math.abs(a.gsm - usual);
        const db = Math.abs(b.gsm - usual);
        return db < da || (db === da && b.gsm > a.gsm) ? b : a;
      }).id;
    }
  }
  return regular[0]?.id ?? null;
}

/**
 * Paper of a row whose product type changed: a paper somebody picked stays, one
 * the row merely started with gives way to the usual paper of the new type.
 */
export function sheetPaperAfterTypeChange(
  prev: { productType: string; paperId: string | null },
  nextType: string,
  papers: Parameters<typeof defaultSheetPaperId>[1],
): string | null {
  const untouched = prev.paperId == null || prev.paperId === defaultSheetPaperId(prev.productType, papers);
  return untouched ? defaultSheetPaperId(nextType, papers) : prev.paperId;
}
