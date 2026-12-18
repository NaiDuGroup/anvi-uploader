"use client";

import { useEffect, useState } from "react";
import { StickerSheetPreview } from "@/components/orders/StickerSheetPreview";
import { isLegacyBoardLine } from "@/lib/workshopBoard/lineStatusClient";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";

const SHEET_URL = "/api/workshop-board/sheet-product-layout";

/** `postcardCutPreview` (server) as JSON. */
export interface PostcardCutPreviewJson {
  cutShape: "traced" | "rect";
  cutShapeReason: string | null;
  footprintMm: { widthMm: number; heightMm: number };
  bleedMm: number;
  cutD: string;
  thumb: string | null;
  thinPartsWidened: boolean;
  trimSizedFile: boolean;
}

/** One request per line + files + everything the shape depends on, for the page life. */
const previewCache = new Map<string, Promise<PostcardCutPreviewJson | null>>();

/** Key of a Purcell postcard line's cut preview; null when the line is not cut on the Purcell. */
export function postcardCutPreviewKey(line: WorkshopBoardLine): string | null {
  if (line.facts.kind !== "sheet_product") return null;
  const d = line.facts.data;
  const pc = d.postcard;
  if (!pc?.purcell || pc.wholeSheet || isLegacyBoardLine(line.orderLineId) || line.files.length === 0) return null;
  return [
    line.orderLineId,
    line.files.map((f) => f.id).join(","),
    d.cardTrimWidthCm,
    d.cardTrimHeightCm,
    d.cardWidthCm,
    d.cardHeightCm,
    pc.format ?? "",
    pc.preview.slotWidthCm,
    pc.preview.slotHeightCm,
    pc.preview.rotated ? "rot" : "",
  ].join(":");
}

function loadPreview(orderLineId: string, key: string): Promise<PostcardCutPreviewJson | null> {
  let p = previewCache.get(key);
  if (!p) {
    p = fetch(SHEET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ orderLineId, kind: "preview" }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<PostcardCutPreviewJson>) : null))
      .catch(() => null);
    previewCache.set(key, p);
    // A failed look is retried on the next render cycle.
    void p.then((v) => {
      if (!v) previewCache.delete(key);
    });
  }
  return p;
}

/** The cut preview of a Purcell postcard line (undefined while loading, null when unavailable). */
export function usePostcardCutPreview(line: WorkshopBoardLine): PostcardCutPreviewJson | null | undefined {
  const key = postcardCutPreviewKey(line);
  const [state, setState] = useState<{ key: string; data: PostcardCutPreviewJson | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    void loadPreview(line.orderLineId, key).then((data) => {
      if (alive) setState({ key, data });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything the preview depends on
  }, [key]);
  if (!key) return null;
  return state && state.key === key ? state.data : undefined;
}

/** Purcell postcard sheet: every card with the front artwork and its real cut line. */
export function PostcardPurcellSheetPreview({ line }: { line: WorkshopBoardLine }) {
  const preview = usePostcardCutPreview(line);
  if (line.facts.kind !== "sheet_product" || !line.facts.data.postcard) return null;
  return (
    <StickerSheetPreview
      data={line.facts.data.postcard.preview}
      imageUrl={preview?.thumb ?? null}
      cutPathD={preview?.cutD ?? null}
      artPlaced
      maxHeightPx={96}
      fillColor="#ffe4e6"
      className="shrink-0"
    />
  );
}

/** «Рез: по форме (прозрачный фон)» / «Рез: прямоугольник — причина» under the Purcell buttons. */
export function PostcardCutShapeNote({ line }: { line: WorkshopBoardLine }) {
  const { t } = useLanguageStore();
  const c = t.workshopBoard.purcellCutShape;
  const preview = usePostcardCutPreview(line);
  if (!postcardCutPreviewKey(line)) return null;
  if (preview === undefined) return <p className="mt-1 text-[11px] text-gray-400">{c.loading}</p>;
  if (preview === null) return null;
  const traced = preview.cutShape === "traced";
  const reason = preview.cutShapeReason ? c.reasons[preview.cutShapeReason as keyof typeof c.reasons] : undefined;
  return (
    <p
      className={traced ? "mt-1 text-[11px] font-medium text-rose-800" : "mt-1 text-[11px] text-gray-600"}
      data-testid={`postcard-cut-shape-${line.orderLineId}`}
      data-shape={preview.cutShape}
    >
      {traced ? c.traced : reason ? `${c.rect} — ${reason}` : c.rect}
      {traced && preview.trimSizedFile ? ` · ${c.trimSized}` : null}
      {traced && preview.thinPartsWidened ? ` · ${c.thin}` : null}
    </p>
  );
}
