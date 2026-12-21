"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { studioViewsT } from "@/lib/studio/i18n.views";
import { MUG_VIEWS, hasMugViews, isMagicMug, mugOpeningU, mugViewOfU, mugViewU, type MugView } from "@/lib/studio/mugViews";
import type { ThermosView } from "@/lib/thermos/thermosGeometry";
import { mugTurnCenters } from "@/lib/studio/productMockup";
import { use3dAvailable } from "@/lib/studio/webgl";
import { studioPillowT } from "@/lib/studio/i18n.pillow";
import { PILLOW_BACK_ID } from "@/lib/studio/pillow";
import { thermosLayoutOf } from "@/lib/thermos/thermosPrint";
import type { StudioEditorApi } from "./StudioApp";

/**
 * Fixed views of the 3D mug (Stânga / Față / Dreapta; dragging still turns it)
 * and, on a magic mug, the Rece / Fierbinte toggle. The thermos is printed on
 * its front only: «Față» and one view to read the print from — lying down for a
 * design along it, close up for an upright one. The hook keeps the state; the
 * 3D preview gets `viewRequest` and `magic`, the bar goes over or under it.
 * Automation: `data-studio-view="left|front|right|lying|close"`,
 * `data-studio-magic="cold|hot"`. The cushion: «Față» / «Spate» (`front|back`).
 */

const VIEW_KEY = {
  left: "viewLeft",
  front: "viewFront",
  right: "viewRight",
} as const;

/** True for a thermo-magic mug (product, variant or catalog item named so). */
export function useIsMagicMug(api: Pick<StudioEditorApi, "kind" | "product" | "variant" | "item">): boolean {
  const { kind, product, variant, item } = api;
  return useMemo(
    () =>
      kind === "mug" &&
      isMagicMug(
        product.slug,
        product.name,
        variant?.label,
        typeof item?.sku === "string" ? item.sku : null,
        typeof item?.nameRo === "string" ? item.nameRo : null,
        typeof item?.nameRu === "string" ? item.nameRu : null,
        typeof item?.nameEn === "string" ? item.nameEn : null,
      ),
    [kind, product.slug, product.name, variant?.label, item],
  );
}

export function useMugViewControls(
  api: Pick<StudioEditorApi, "kind" | "product" | "variant" | "item" | "spec" | "doc" | "lang">,
  opts: {
    size?: "sm" | "md";
    /**
     * Mug: radius of the wrap (mm). Given, the buttons turn to the points of «Оформление» (`mugTurnCenters`:
     * «Спереди» the best view of the design as it is now) and the mug opens on that front (`openingU`);
     * omitted, to the middles of the three zones of the editor strip.
     */
    wrapRadiusMm?: number;
  } = {},
): {
  viewRequest: { u: number; n: number; openBack?: boolean } | null;
  /** Mug with `wrapRadiusMm`: the wrap point (0…1) the 3D opens turned to. */
  openingU?: number;
  /** Cushion: the side on screen, also after it was turned by hand. */
  back?: boolean;
  onFacing?: (side: "front" | "back") => void;
  magic: "cold" | "hot" | null;
  thermosView: ThermosView;
  bar: ReactNode;
} {
  const t = studioViewsT(api.lang);
  const magicMug: boolean = useIsMagicMug(api);
  // On the flat picture shown in place of the 3D there is nothing to turn.
  const canTurn: boolean = use3dAvailable();
  const W: number = api.spec.widthMm;
  const radiusMm: number = api.kind === "mug" ? (opts.wrapRadiusMm ?? 0) : 0;
  const layers = api.doc.surfaces[0]?.layers;
  const centers: [number, number, number] | null = useMemo(() => (radiusMm > 0 && W > 0 ? mugTurnCenters(layers ?? [], W, radiusMm) : null), [radiusMm, layers, W]);
  /** The view asked for and, with `centers`, its wrap point as it was then. */
  const [req, setReq] = useState<{ view: MugView; n: number; u?: number } | null>(null);
  const [openingU] = useState<number | undefined>(() => (centers ? centers[1] / W : undefined));
  const [opening] = useState<MugView>(() => (centers ? "front" : mugViewOfU(api.spec, mugOpeningU(api.doc, api.spec))));
  const [magic, setMagic] = useState<"cold" | "hot">("hot");
  /** Cushion: turned by hand to this side; holds for that request and edited side only. */
  const [turned, setTurned] = useState<{ side: "front" | "back"; of: string } | null>(null);
  const turnedOf: string = `${api.spec.id}:${req?.n ?? 0}`;
  const onFacing = useCallback((side: "front" | "back") => setTurned({ side, of: turnedOf }), [turnedOf]);
  const [reading, setReading] = useState(false);
  const active: MugView = req?.view ?? opening;
  const viewRequest = useMemo(() => (req ? { u: req.u ?? mugViewU(api.spec, req.view), n: req.n } : null), [req, api.spec]);
  const h: string = opts.size === "sm" ? "min-h-9 px-2 text-xs" : "min-h-11 px-3 text-sm";
  const seg = (on: boolean) => `${h} rounded-[8px] font-bold ${on ? "bg-(--ink) text-white" : "text-(--ink)"}`;
  if (api.kind === "thermos") {
    const readView: ThermosView = thermosLayoutOf(api.spec) === "along" ? "lying" : "close";
    const now: ThermosView = reading ? readView : "front";
    return {
      viewRequest: req ? { u: 0.5, n: req.n } : null,
      magic: null,
      thermosView: now,
      bar: !canTurn ? null : (
        <div role="group" aria-label={t("views")} className="flex self-start rounded-[10px] bg-white/95 p-0.5 shadow-[0_2px_8px_rgba(20,33,61,0.12)]">
          {(["front", readView] as const).map((v) => (
            <button
              key={v}
              type="button"
              data-studio-view={v}
              aria-pressed={now === v}
              onClick={(e) => {
                e.stopPropagation();
                setReading(v !== "front");
                // Back to the front after the customer turned it by hand.
                setReq((r) => ({ view: "front", n: (r?.n ?? 0) + 1 }));
              }}
              className={seg(now === v)}
            >
              {t(v === "front" ? "viewStanding" : v === "lying" ? "viewLying" : "closeUp")}
            </button>
          ))}
        </div>
      ),
    };
  }
  if (api.kind === "pillow") {
    // The side being edited until one is asked for; flat pictures have two sides to show as well.
    const asked: boolean = req ? req.view === "right" : api.spec.id === PILLOW_BACK_ID;
    const back: boolean = turned?.of === turnedOf ? turned.side === "back" : asked;
    const tp = studioPillowT(api.lang);
    return {
      // The request stays what was asked (a hand turn must not turn it again); `openBack` is for a 3D opened anew.
      viewRequest: { u: asked ? 1 : 0, n: req?.n ?? 0, openBack: back },
      back,
      onFacing,
      magic: null,
      thermosView: "front",
      bar: (
        <div role="group" aria-label={t("views")} className="flex self-start rounded-[10px] bg-white/95 p-0.5 shadow-[0_2px_8px_rgba(20,33,61,0.12)]">
          {(["front", "back"] as const).map((v) => (
            <button
              key={v}
              type="button"
              data-studio-view={v}
              aria-pressed={back === (v === "back")}
              onClick={(e) => {
                e.stopPropagation();
                setReq((r) => ({ view: v === "back" ? "right" : "left", n: (r?.n ?? 0) + 1 }));
              }}
              className={seg(back === (v === "back"))}
            >
              {tp(v === "back" ? "viewBack" : "viewFront")}
            </button>
          ))}
        </div>
      ),
    };
  }
  if (!hasMugViews(api.kind)) return { viewRequest: null, magic: null, thermosView: "front", bar: null };
  // Without a 3D model (flat preview) the view buttons have nothing to turn.
  const bar = (
    <div className="flex flex-wrap items-center gap-2">
      {canTurn && api.item?.has3dPreview !== false ? (
        <div role="group" aria-label={t("views")} className="flex rounded-[10px] bg-white/95 p-0.5 shadow-[0_2px_8px_rgba(20,33,61,0.12)]">
          {MUG_VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              data-studio-view={v}
              aria-pressed={active === v}
              onClick={(e) => {
                e.stopPropagation();
                // «Спереди» from the design as it is now; kept as asked (no turn while it changes).
                const u: number | undefined = centers ? centers[MUG_VIEWS.indexOf(v)]! / W : undefined;
                setReq((r) => ({ view: v, n: (r?.n ?? 0) + 1, u }));
              }}
              className={seg(active === v)}
            >
              {t(VIEW_KEY[v])}
            </button>
          ))}
        </div>
      ) : null}
      {magicMug ? (
        <div role="group" aria-label={t("magic")} className="flex rounded-[10px] bg-white/95 p-0.5 shadow-[0_2px_8px_rgba(20,33,61,0.12)]">
          {(["cold", "hot"] as const).map((m) => (
            <button
              key={m}
              type="button"
              data-studio-magic={m}
              aria-pressed={magic === m}
              title={m === "cold" ? t("magicColdHint") : undefined}
              onClick={(e) => {
                e.stopPropagation();
                setMagic(m);
              }}
              className={seg(magic === m)}
            >
              {m === "cold" ? `❄ ${t("magicCold")}` : `☕ ${t("magicHot")}`}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
  return { viewRequest, openingU, magic: magicMug ? magic : null, thermosView: "front", bar };
}
