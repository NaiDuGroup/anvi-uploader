import { businessCardTrimSize, parseBusinessCardLineData } from "./parseBusinessCardLineData";
import type { BusinessCardSides } from "./businessCardConstants";
import type { SheetFormat } from "@/lib/sheetProduct/sheetPrice";
import { effectiveSheetLine } from "@/lib/sheetProduct/workshopSheet";
import { sheetPaperDisplayName } from "@/lib/sheetProduct/sheetProductConfig";
import { stickerSheetSummaryRu } from "@/lib/stickerSheet/stickerSheet";
import { postcardFinishingRu, postcardSummaryRu } from "@/lib/postcard/postcard";
import { postcardAssemblyFacts, type PostcardAssemblyFacts, type PostcardPackData } from "@/lib/postcard/postcardPack";
import { postcardPackCounts } from "@/lib/postcard/postcardPackFiles";

/**
 * Business card / flyer line without prices or paper costs: paper, finished
 * size, sides and the run. `production` adds the imposition (sheets used,
 * pieces per sheet) for staff views.
 */
export type SheetLinePublicSummary = {
  /** «Coated 300 · 300 g/m²». */
  paperName: string;
  widthCm: number;
  heightCm: number;
  sides: BusinessCardSides;
  quantity: number;
  sheetsUsed?: number;
  cardsPerSheet?: number;
  /** Staff: the sheet of `sheetsUsed` (postcards say it in `postcardRu`). */
  sheetFormat?: SheetFormat;
  /** Storefront card (staff view): crop to fill / fit with white margins. */
  artworkFit?: "cover" | "contain";
  /** Storefront print shop: the product id (`printShop/config.ts`) — flyers, invitations, calendars… */
  shopProduct?: string;
  /** Finishing: lamination (print shop, flyers, business cards) and rounded corners (business cards). */
  lamination?: "gloss" | "matte";
  roundedCorners?: boolean;
  /** Sticker sheets: «A3+ · круг Ø65 · с резкой». */
  stickerRu?: string;
  /** Postcards: «Приглашение · A5 · A4+» and the finishing («ламинация мат · биговка 1»). */
  postcardRu?: string;
  postcardFinishingRu?: string;
  /** Postcard «Пакет файлов»: how many designs and sets (`quantity` = all pieces, `sheetsUsed` for the staff). */
  pack?: { designs: number; sets: number; assembly?: PostcardAssemblyFacts };
};

function packCountsOf(pack: PostcardPackData): NonNullable<SheetLinePublicSummary["pack"]> {
  const { designs, sets } = postcardPackCounts(pack);
  const assembly = postcardAssemblyFacts(pack);
  return { designs, sets, ...(assembly ? { assembly } : {}) };
}

export function toSheetLinePublicSummary(
  raw: unknown,
  opts: {
    production: boolean;
    /** Staff views: the line on the sheet it is printed on (`OrderLine.workshopSheet`, null = the default one). */
    printed?: { productType: string; workshopSheet: string | null | undefined };
  },
): SheetLinePublicSummary | null {
  const stored = parseBusinessCardLineData(raw);
  if (!stored) return null;
  const data = opts.printed ? effectiveSheetLine(opts.printed.productType, stored, opts.printed.workshopSheet) : stored;
  const trim = businessCardTrimSize(data);
  const lamination = data.shopPrint?.lamination ?? data.flyerLamination?.finish ?? data.shopFinishing?.lamination;
  return {
    paperName: sheetPaperDisplayName(data.paperSnapshot),
    widthCm: trim.widthCm,
    heightCm: trim.heightCm,
    sides: data.sides,
    quantity: data.quantity,
    ...(data.shopPrint?.product ? { shopProduct: data.shopPrint.product } : {}),
    ...(lamination === "gloss" || lamination === "matte" ? { lamination } : {}),
    ...(data.shopFinishing?.roundedCorners ? { roundedCorners: true } : {}),
    ...(data.stickerSheet ? { stickerRu: stickerSheetSummaryRu(data.stickerSheet) } : {}),
    ...(data.postcard
      ? { postcardRu: postcardSummaryRu(data, { sheet: opts.production }), postcardFinishingRu: postcardFinishingRu(data.postcard) }
      : {}),
    ...(data.postcard?.pack ? { pack: packCountsOf(data.postcard.pack) } : {}),
    ...(opts.production
      ? {
          sheetsUsed: data.sheetsUsed,
          cardsPerSheet: data.cardsPerSheet,
          ...(data.printSheet ? { sheetFormat: data.printSheet.format } : {}),
          ...(data.artworkFit === "cover" || data.artworkFit === "contain" ? { artworkFit: data.artworkFit } : {}),
        }
      : {}),
  };
}
