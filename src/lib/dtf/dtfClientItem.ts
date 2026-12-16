import type { DtfClientItemKind, DtfClientMode, DtfGarmentSource, DtfPlacement } from "@/lib/dtf/dtfConstants";

/** Texts of the client-item block (`t.dtf.clientItem`) the summaries need. */
export interface DtfClientItemSummaryCopy {
  /** «Нанесение». */
  summaryApply: string;
  /** «Только плёнка · без пресса». */
  summaryFilm: string;
  /** Item names for summaries («Шорты / брюки»). */
  kindNames: Record<DtfClientItemKind, string>;
  /** «место по согласованию». */
  placeTbd: string;
}

export interface DtfClientLineFacts {
  garmentSource: DtfGarmentSource;
  clientMode?: DtfClientMode;
  clientItemKind?: DtfClientItemKind;
  clientItemNote?: string;
  zones: readonly { placement: DtfPlacement; placementNote?: string | null; unplaced?: boolean }[];
}

/** True for a client's line handed over as film only (nothing goes to the press). */
export function isDtfFilmOnly(facts: Pick<DtfClientLineFacts, "garmentSource" | "clientMode">): boolean {
  return facts.garmentSource === "client" && facts.clientMode === "film";
}

/** What the client brought: the typed name of an «other» item, else the kind's name; null when not said. */
export function dtfClientItemName(
  facts: Pick<DtfClientLineFacts, "clientItemKind" | "clientItemNote">,
  kindNames: Record<DtfClientItemKind, string>,
): string | null {
  if (!facts.clientItemKind) return null;
  const note: string = facts.clientItemKind === "other" ? (facts.clientItemNote ?? "").trim() : "";
  return note || kindNames[facts.clientItemKind];
}

/** Place of one zone on the client's item: the note itself, a T-shirt place, or «место по согласованию». */
export function dtfClientPlaceText(
  zone: DtfClientLineFacts["zones"][number],
  placements: Record<DtfPlacement, string>,
  placeTbd: string,
): string {
  if (zone.unplaced) return placeTbd;
  if (zone.placement === "other") return (zone.placementNote ?? "").trim() || placeTbd;
  return placements[zone.placement];
}

/**
 * Head of a client's line: «Нанесение · Шорты / брюки» / «Нанесение» /
 * «Только плёнка · без пресса»; null for our stock items.
 */
export function dtfClientLineHead(facts: DtfClientLineFacts, copy: DtfClientItemSummaryCopy): string | null {
  if (facts.garmentSource !== "client") return null;
  if (isDtfFilmOnly(facts)) return copy.summaryFilm;
  const item: string | null = dtfClientItemName(facts, copy.kindNames);
  return [copy.summaryApply, item].filter((p): p is string => !!p).join(" · ");
}

/**
 * One line for a client's DTF line: «Нанесение · Шорты / брюки · Левая
 * штанина спереди», «Нанесение · место по согласованию», «Только плёнка · без
 * пресса»; null for our stock items.
 */
export function dtfClientLineText(
  facts: DtfClientLineFacts,
  copy: DtfClientItemSummaryCopy,
  placements: Record<DtfPlacement, string>,
): string | null {
  const head: string | null = dtfClientLineHead(facts, copy);
  if (head == null || isDtfFilmOnly(facts)) return head;
  const places: string[] = [];
  for (const z of facts.zones) {
    const text: string = dtfClientPlaceText(z, placements, copy.placeTbd);
    if (!places.includes(text)) places.push(text);
  }
  return [head, places.join(", ") || copy.placeTbd].join(" · ");
}

/** Whether the line's zones are drawn on the T-shirt (else a neutral icon). */
export function dtfClientLineOnShirt(facts: Pick<DtfClientLineFacts, "garmentSource" | "clientMode" | "clientItemKind">): boolean {
  if (facts.garmentSource !== "client") return true;
  if (isDtfFilmOnly(facts)) return false;
  return facts.clientItemKind === undefined || facts.clientItemKind === "top" || facts.clientItemKind === "hoodie";
}

/**
 * Place of a zone as summaries show it: on a client's line saved with the
 * new block the note alone («Левая штанина спереди») or «место по
 * согласованию»; elsewhere (stock items, older client lines) as before.
 */
export function dtfLineZonePlaceText(
  facts: Pick<DtfClientLineFacts, "garmentSource" | "clientMode">,
  zone: DtfClientLineFacts["zones"][number],
  placements: Record<DtfPlacement, string>,
  placeTbd: string,
): string {
  if (facts.garmentSource === "client" && (facts.clientMode || zone.unplaced)) {
    return dtfClientPlaceText(zone, placements, placeTbd);
  }
  const note: string = zone.placement === "other" ? (zone.placementNote ?? "").trim() : "";
  return note ? `${placements.other}: ${note}` : placements[zone.placement];
}
