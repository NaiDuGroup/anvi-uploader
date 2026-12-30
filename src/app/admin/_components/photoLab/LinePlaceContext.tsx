"use client";

import { createContext, useCallback, useMemo, useState, type ReactNode } from "react";
import { Camera, CheckCheck, Home, Undo2, Warehouse } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { photoRecordQuote } from "@/lib/shop/photoLineRecord";
import { LINE_PLACES, linePlaceOf, type LabPartLine, type LinePlace } from "@/lib/photoLab/linePlace";
import type { LineMoreMenuItem } from "../LineMoreMenu";
import { LabFinishDialog } from "./LabFinishDialog";
import { labPost } from "./labUi";

/** «Делаем: Цех / Лаборатория / Студия» of a line's «⋯» menu on the orders list. */
export interface LinePlaceContextValue {
  savingLineId: string | null;
  setPlace: (orderId: string, line: PlaceMenuLine, place: LinePlace) => void;
  setStudioDone: (orderId: string, lineId: string, done: boolean) => void;
}

export interface PlaceMenuLine extends LabPartLine {
  id: string;
  productType?: string;
  shopLineData?: unknown;
}

export const LinePlaceContext = createContext<LinePlaceContextValue | null>(null);

const ICONS = { workshop: Warehouse, lab: Camera, studio: Home } as const;

/** Paper lines only go to the photo lab; anything may be made in the studio. Nothing once the line started. */
export function placeMenuItems(
  p: { orderId: string; orderStatus: string; line: PlaceMenuLine; ctx: LinePlaceContextValue | null },
  t: TranslationDictionary,
): LineMoreMenuItem[] {
  const { orderId, line, ctx } = p;
  if (!ctx || p.orderStatus === "DELIVERED" || line.id === "legacy") return [];
  const now = linePlaceOf(line);
  const l = t.photoLab;
  const items: LineMoreMenuItem[] = [];
  if (now === "studio") {
    const done = line.productionStatus === "DONE";
    items.push({
      key: "studioDone",
      label: done ? l.markStudioOpen : l.markStudioDone,
      icon: done ? Undo2 : CheckCheck,
      testId: `admin-line-studio-done-${line.id}`,
      onSelect: () => ctx.setStudioDone(orderId, line.id, !done),
    });
  }
  if (line.productionStatus !== "WAITING" || line.labShipmentId) return items;
  for (const place of LINE_PLACES) {
    if (place === now || (place === "lab" && line.productType !== "paper_print")) continue;
    items.push({
      key: `place-${place}`,
      label: l.makeAt(l.place[place]),
      icon: ICONS[place],
      testId: `admin-line-place-${place}-${line.id}`,
      onSelect: () => ctx.setPlace(orderId, line, place),
    });
  }
  return items;
}

export function LinePlaceProvider({
  children,
  onChanged,
  onError,
  t,
}: {
  children: ReactNode;
  onChanged: () => Promise<void> | void;
  onError: (text: string) => void;
  t: TranslationDictionary;
}) {
  const [savingLineId, setSaving] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ orderId: string; lineId: string } | null>(null);

  const send = useCallback(
    async (orderId: string, lineId: string, body: unknown) => {
      setSaving(lineId);
      const res = await labPost(`/api/admin/orders/${orderId}/lines/${lineId}/place`, body);
      if (!res.ok) onError(t.photoLab.error(res.code));
      await onChanged();
      setSaving(null);
    },
    [onChanged, onError, t],
  );

  const value = useMemo<LinePlaceContextValue>(
    () => ({
      savingLineId,
      setPlace: (orderId, line, place) => {
        // The order does not say glossy or matte: the lab must know.
        if (place === "lab" && !photoRecordQuote(line.shopLineData)) setAsk({ orderId, lineId: line.id });
        else void send(orderId, line.id, { place });
      },
      setStudioDone: (orderId, lineId, studioDone) => void send(orderId, lineId, { studioDone }),
    }),
    [savingLineId, send],
  );

  return (
    <LinePlaceContext.Provider value={value}>
      {children}
      <LabFinishDialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        onPick={(finish) => {
          if (ask) void send(ask.orderId, ask.lineId, { place: "lab", finish });
          setAsk(null);
        }}
      />
    </LinePlaceContext.Provider>
  );
}
