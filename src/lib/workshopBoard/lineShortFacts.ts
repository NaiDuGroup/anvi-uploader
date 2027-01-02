import { dtfClientLineHead, isDtfFilmOnly } from "@/lib/dtf/dtfClientItem";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { WorkshopOrderOverviewLine } from "./orderOverviewTypes";
import { boardLineTypeTitle } from "./lineTypeTitle";

/** One order line in two short texts, for the «О заказе» column beside a discussion. */
export type LineShortFacts = {
  /** «Кружка MC001 белая»: the product, else what the line is («Визитки»). */
  title: string;
  /** «24 шт.», «сублимация», «9×5 см»… — joined with « · » on screen. */
  facts: string[];
  /** Storage key of the product photo (null = none). */
  photoKey: string | null;
  /** Client's own item: the photo they sent of it. */
  clientPhoto: { fileUrl: string; fileName: string } | null;
  sku: string | null;
};

type Lang = "ru" | "ro" | "en";

const size = (w: number, h: number, cm: string) => `${w}×${h} ${cm}`;

/** Pure: everything comes from the board facts the server already sends (no prices there). */
export function lineShortFacts(line: WorkshopOrderOverviewLine, t: TranslationDictionary, lang: Lang): LineShortFacts {
  const facts = line.board?.facts;
  const type = boardLineTypeTitle(line.productType, facts, t)?.label ?? line.productType;
  const cm = t.uv.editor.cm;
  const out: string[] = [];
  let name: string | null = line.name?.[lang]?.trim() || null;
  let photoKey: string | null = null;
  let clientPhoto: LineShortFacts["clientPhoto"] = null;
  let sku: string | null = null;
  const quantity = facts && facts.data.quantity > 0 ? facts.data.quantity : (line.quantity ?? null);
  if (quantity) out.push(t.uv.editor.pieces(quantity));

  switch (facts?.kind) {
    case "mug":
      name ??= facts.data.displayName;
      ({ imageUrl: photoKey, sku } = facts.data);
      out.push(t.sublimation.productType.toLocaleLowerCase());
      break;
    case "notebook":
      name ??= facts.data.displayName;
      ({ imageUrl: photoKey, sku } = facts.data);
      out.push(facts.data.transfer ? "UV-DTF" : "UV");
      if (facts.data.twoSided) out.push(t.notebook.backSide.twoSided);
      break;
    case "pen":
      name ??= facts.data.displayName;
      ({ imageUrl: photoKey, sku } = facts.data);
      out.push("UV");
      break;
    case "sublimation":
      name ??= facts.data.itemNames?.[lang] ?? facts.data.itemName;
      photoKey = facts.data.imageUrl ?? null;
      sku = facts.data.sku;
      out.push(t.sublimation.productType.toLocaleLowerCase());
      if (facts.data.twoSided) out.push(t.sublimation.workshop.twoSided);
      if (facts.data.sizeLabel) out.push(facts.data.sizeLabel);
      break;
    case "uv": {
      const d = facts.data;
      name ??= d.itemName ?? (d.source === "stickers" ? t.uv.workshop.stickers : d.clientItemDescription);
      photoKey = d.imageUrl ?? null;
      clientPhoto = d.clientItemPhoto ?? null;
      sku = d.sku;
      out.push(d.transfer ? "UV-DTF" : "UV");
      for (const z of d.zones.slice(0, 2)) {
        out.push(`${z.placementLabel ?? t.uv.placements[z.placement]} ${size(z.widthCm, z.heightCm, cm)}`);
      }
      break;
    }
    case "dtf": {
      const d = facts.data;
      name ??=
        d.garmentNames?.[lang] ??
        d.garmentName ??
        (isDtfFilmOnly(d) ? t.dtf.clientItem.summaryFilm : dtfClientLineHead({ ...d, zones: d.transfers }, t.dtf.clientItem)) ??
        t.dtf.sources.client;
      if (d.colorName && !name.toLocaleLowerCase().includes(d.colorName.slice(0, -2).toLocaleLowerCase())) name = `${name} · ${d.colorName}`;
      out.push("DTF");
      for (const z of d.transfers.slice(0, 2)) {
        const place = z.unplaced ? "" : `${z.placementNote ?? t.dtf.placements[z.placement]} `;
        out.push(`${place}${z.customSize ? size(z.widthCm, z.heightCm, cm) : z.presetLabel}`);
      }
      break;
    }
    // The card behind these lines is the material, not the product: the type is the title.
    case "lf":
      name = null;
      out.push(size(facts.data.widthCm, facts.data.heightCm, cm), facts.data.materialName);
      break;
    case "sheet_product":
      name = null;
      out.push(
        size(facts.data.cardTrimWidthCm, facts.data.cardTrimHeightCm, cm),
        facts.data.paperName,
        facts.data.sides === "two" ? t.admin.bcOrderLineSidesTwo : t.admin.bcOrderLineSidesOne,
      );
      break;
    case "paper":
      name = null;
      out.push(facts.data.label);
      break;
    case "custom":
      name ??= facts.data.name;
      if (facts.data.comment) out.push(facts.data.comment);
      break;
    case "stock_goods":
      name ??= facts.data.names[lang];
      ({ imageUrl: photoKey, sku } = facts.data);
      if (facts.data.comment) out.push(facts.data.comment);
      break;
  }
  return { title: name || type, facts: name && !facts ? [type, ...out] : out, photoKey, clientPhoto, sku };
}
