"use client";

import { Sparkles } from "lucide-react";
import { StockItemPlate } from "@/components/orders/OrderLineSummaries";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { UvLineFacts, UvZoneFacts } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { UvItemPhotoThumb } from "@/app/admin/_components/uv/UvItemPhotoThumb";
import { uvSizeCmLabel } from "@/lib/uv/uvSizeLabel";

function zoneText(z: UvZoneFacts, t: TranslationDictionary, giftSetItem: boolean): string {
  const place: string = z.placementLabel ?? t.uv.placements[z.placement];
  const size: string = `${z.widthCm}×${z.heightCm}`;
  return [
    `${place} · ${size}`,
    // «Набор»: the set's print is fixed by its template (white underbase included) — no «подложка ×1» noise.
    z.whiteLayers > 0 && !giftSetItem ? t.uv.workshop.white(z.whiteLayers) : null,
    z.varnish ? t.uv.workshop.varnish : null,
    z.primer ? t.uv.workshop.primer : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Board line summary: item (ours or the client's), quantity and the zones printed on each piece. */
export function UvBoardLineSummary({ facts }: { facts: UvLineFacts }) {
  const { t } = useLanguageStore();
  const item: string =
    facts.itemName ??
    (facts.giftSetItem ? (facts.clientItemDescription ?? "—") : null) ??
    (facts.source === "stickers"
      ? t.uv.workshop.stickers
      : `${t.uv.workshop.clientItem}: ${facts.clientItemDescription ?? "—"}`);
  const colorDot = facts.colorHex ? (
    <span
      className="inline-block h-3 w-3 shrink-0 rounded-full border border-gray-300"
      style={{ backgroundColor: facts.colorHex }}
      aria-hidden
    />
  ) : null;
  const piecesBadge = (
    <span className="inline-flex shrink-0 items-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-indigo-800">
      {t.admin.orderSkuPiecesBadge(facts.quantity)}
    </span>
  );
  const transferBadge = facts.transfer ? (
    <span className="inline-flex shrink-0 items-center rounded-md border border-fuchsia-200 bg-fuchsia-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-fuchsia-800">
      {t.uv.workshop.transfer((facts.filmMeters ?? 0).toLocaleString("ru", { maximumFractionDigits: 2 }))}
    </span>
  ) : null;
  return (
    <div className="space-y-1 text-[11px] text-gray-600">
      {facts.source === "stock" && facts.itemName ? (
        // Our stock item (thermos, pen…): item plate with the stock card photo.
        <StockItemPlate
          kind="uv"
          name={facts.itemName}
          sku={facts.sku}
          imageUrl={publicAssetUrlFromStorageKey(facts.imageUrl ?? null)}
          trailing={
            <>
              {colorDot}
              {piecesBadge}
              {transferBadge}
            </>
          }
        />
      ) : (
      <div className="flex flex-wrap items-center gap-1.5">
        <Sparkles className="h-3 w-3 shrink-0 text-indigo-600" aria-hidden />
        {colorDot}
        <span className="max-w-[16rem] truncate font-medium text-gray-800" title={item}>
          {item}
        </span>
        {facts.sku && (
          <>
            <span className="text-gray-300" aria-hidden>·</span>
            <span className="font-mono text-gray-500">{facts.sku}</span>
          </>
        )}
        <span className="text-gray-300" aria-hidden>·</span>
        {piecesBadge}
        {transferBadge}
      </div>
      )}
      {(facts.clientItemPhoto || facts.clientItemWidthCm != null) && (
        <div className="flex items-center gap-2">
          {facts.clientItemPhoto && <UvItemPhotoThumb photo={facts.clientItemPhoto} label={t.uv.workshop.itemPhoto} />}
          {facts.clientItemWidthCm != null && facts.clientItemHeightCm != null && (
            <span className="font-medium tabular-nums text-gray-700">
              {t.uv.workshop.itemSize(uvSizeCmLabel(facts.clientItemWidthCm, facts.clientItemHeightCm, t.uv.editor.cm))}
            </span>
          )}
        </div>
      )}
      {facts.clientItemNotes && <p className="text-gray-500">{facts.clientItemNotes}</p>}
      <ul className="flex flex-wrap gap-1">
        {facts.zones.map((z) => (
          <li
            key={z.zoneId}
            className={
              z.fileId
                ? "rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5"
                : "rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-amber-800"
            }
          >
            {zoneText(z, t, facts.giftSetItem === true)}
          </li>
        ))}
      </ul>
    </div>
  );
}
