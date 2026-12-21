"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { blobToFile } from "@/lib/mug/exportLayout";
import { newLineId, type CartLine } from "@/lib/storefront/cart";
import { dispatchCart, refuseIfCartFull } from "@/lib/storefront/cartStore";
import { designCartLine, type ShopLineStudio } from "@/lib/storefront/design";
import { formatPrice } from "@/lib/storefront/format";
import { buildLineLabels, describeQuoteLine } from "@/lib/storefront/lineLabels";
import { maxOrderQty, showsLowStock } from "@/lib/storefront/stock";
import type { ShopQuoteLine } from "@/lib/storefront/types";
import { uploadArtwork } from "@/lib/storefront/upload";
import { isFlatFileKind, updateLayer, type StudioDoc, type StudioImageLayer, type StudioKind } from "@/lib/studio/document";
import { CART_THUMB_PX, CART_THUMB_QUALITIES, exportStudioPng, overBody, renderPreviewCanvas, studioThumbnail } from "@/lib/studio/exportClient";
import { studioPenT } from "@/lib/studio/i18n.pen";
import { PILLOW_BACK_ID, pillowSides } from "@/lib/studio/pillow";
import { drawPillowMockup, loadPillowBlank } from "@/lib/studio/pillowMockup";
import type { StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { quoted } from "@/lib/studio/i18n";
import { studioStartT } from "@/lib/studio/i18n.start";
import { studioShopT } from "@/lib/studio/i18n.shop";
import { studioCartPercent, studioCartProgressText, type StudioCartProgress } from "@/lib/studio/cartProgress";
import { toLegacyLayout } from "@/lib/studio/legacy";
import { saveDoc } from "@/lib/studio/storage";
import { studioPreviewT } from "@/lib/studio/i18n.preview";
import { studioViewsT } from "@/lib/studio/i18n.views";
import { use3dAvailable } from "@/lib/studio/webgl";
import { MAGIC_COLD_HEX, hasMugViews, mugViewZones } from "@/lib/studio/mugViews";
import { studioQuoteLine } from "@/lib/studio/productLine";
import { studioQualityMessage } from "@/lib/studio/quality";
import { mugTurnCenters } from "@/lib/studio/productMockup";
import { studioApprovalChecks, studioVerifyNotes } from "@/lib/studio/verifyChecklist";
import { useShopLang } from "../ShopLangProvider";
import type { StudioEditorApi } from "./StudioApp";
import { runSizePrices } from "@/lib/walkIn/walkInKinds";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { StudioKeptNote } from "./StudioKeptNote";
import { QtyStepper } from "../ProductBits";
import { PenPricePanel } from "./StudioPenForm";
import { StudioHostAction, StudioHostChoice, StudioHostInkNote, useStudioHost, useStudioQuote } from "./StudioHost";
import { StudioLive3DLazy } from "./StudioLive3DLazy";
import { StudioPenPreview, studioPenShape } from "./StudioPenForm";
import { useStudioApproval } from "./useStudioApproval";
import { useMugViewControls } from "./StudioMugViewBar";
import { StudioPillowNotes } from "./StudioPillowSides";
import { studioFlatT, studioPuzzleT } from "@/lib/studio/i18n.puzzle";
import { StudioLivePicture, PICTURE_BG, productThumbnail, useStableAssets, useStudioProductLook, type StudioProductLook } from "./StudioProductPicture";
import type { StudioQualityState } from "./StudioQuality";

/** The read-only checklist of «Verifică designul» (one approval covers it all). */

export class StudioPhotosMissing extends Error {}

/** The design as text, to tell whether it is the same one: without the upload keys its photos get on the way. */
export function studioDesignText(doc: Pick<StudioDoc, "surfaces">): string {
  return JSON.stringify(doc.surfaces, (k, v: unknown) => (k === "key" ? undefined : v));
}

/** Status of «Adaugă în coș»: one bar across the stages, the text says what happens now. */
export function StudioCartProgressLine({ p, t }: { p: StudioCartProgress; t: ReturnType<typeof studioShopT> }) {
  const value: number = studioCartPercent(p);
  const text = studioCartProgressText(p);
  const label: string =
    text === "progressPhotos"
      ? t("progressPhotos", { n: Math.min((p.done ?? 0) + 1, p.total ?? 1), total: p.total ?? 1 })
      : text === "progressUpload"
        ? p.pct != null && p.pct > 0
          ? t("uploadingPct", { pct: p.pct })
          : t("progressUploadStart")
        : t(text);
  return (
    <div role="status" className="flex flex-col gap-1.5" data-studio-add-progress>
      <p className="m-0 flex items-center gap-2 text-sm text-(--muted)">
        <span className="h-4 w-4 flex-none animate-spin rounded-full border-2 border-(--line2) border-t-(--ink)" aria-hidden="true" />
        {label}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-(--line2)" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <div className="h-full rounded-full bg-(--ink) transition-[width] duration-300" style={{ width: `${Math.max(4, value)}%` }} />
      </div>
    </div>
  );
}

/**
 * The print pipeline of a Studio design (same as the old shop editor): photo
 * originals uploaded (their keys kept in the document), the print PNG drawn
 * at the catalog dpi and uploaded, a cart thumbnail and a small approval
 * preview. Returns the document with the upload keys.
 */
export async function exportStudioForCart(
  api: Pick<StudioEditorApi, "doc" | "spec" | "assets" | "kind"> & Partial<Pick<StudioEditorApi, "specs">>,
  onProgress: (p: StudioCartProgress) => void,
  /** The product look: the cart thumbnail shows the design on the product. */
  look?: StudioProductLook,
  /** Photo originals are uploaded too, to open the design again; `false`: the print file only. */
  withPhotos = true,
  /** The approval picture of a notebook on its cover colour (white letters vanish on plain white). */
  onCover = false,
): Promise<{ doc: StudioDoc; file: { fileKey: string; fileName: string; sizeBytes?: number }; backFile: { fileKey: string; fileName: string; sizeBytes?: number } | null; thumb: string | null; preview: string | null }> {
  // Cushion: the front is the line's file whichever side is being edited; the back, when there is one, goes beside it.
  const pillow: boolean = api.kind === "pillow";
  const mainSpec: StudioSurfaceSpec = pillow ? (api.specs?.[0] ?? api.spec) : api.spec;
  const backSpec: StudioSurfaceSpec | null = (pillow && api.doc.surfaces.some((s) => s.id === PILLOW_BACK_ID) && api.specs?.find((s) => s.id === PILLOW_BACK_ID)) || null;
  if (look?.fabric) await Promise.all([loadPillowBlank(look.fabric), loadPillowBlank(look.fabric, "back")]);
  // 1. Photo originals → uploads (once; a reopened design keeps its keys).
  const doc: StudioDoc = withPhotos ? await uploadStudioPhotos(api, onProgress) : api.doc;
  // 2. The print file (fonts awaited inside), from the full-size originals.
  onProgress({ stage: "render", pct: null });
  const ex = await api.assets.exportAssets(doc);
  if (ex.missing.length) {
    ex.release();
    throw new StudioPhotosMissing();
  }
  let png: Blob;
  let canvas: HTMLCanvasElement;
  let back: { png: Blob; picture: HTMLCanvasElement | null } | null = null;
  try {
    ({ blob: png, canvas } = await exportStudioPng(doc, mainSpec, ex.assets));
    if (backSpec) {
      const b = await exportStudioPng(doc, backSpec, ex.assets);
      back = { png: b.blob, picture: look ? pillowPicture(b.canvas, backSpec, look, doc, 300) : null };
      b.canvas.width = 0;
      b.canvas.height = 0;
    }
  } finally {
    ex.release();
  }
  // The approval preview goes to the order as before; the cart image is small (it lives in `localStorage`) and,
  // without a product look (notebooks), is that very preview (stored once, `storedCartLine`).
  // Thermos: white letters of a red or black one would vanish on a plain white thumbnail — the product picture instead.
  const preview: string | null =
    (look?.thermos || (look && isFlatFileKind(look.kind)) ? productThumbnail(canvas, mainSpec, look, doc, 480, [0.8, 0.65, 0.5]) : look?.fabric ? bothSidesJpeg(pillowPicture(canvas, mainSpec, look, doc, back ? 300 : 420), back?.picture ?? null) : null) ?? (mainSpec.whiteAs ? studioThumbnail(overBody(canvas, mainSpec.whiteAs), 240, mainSpec.whiteAs) : onCover && look?.kind === "notebook" ? studioThumbnail(canvas, 240, look.color) : studioThumbnail(canvas, 240));
  const thumb: string | null =
    (look ? productThumbnail(canvas, mainSpec, look, doc, CART_THUMB_PX, CART_THUMB_QUALITIES) : null) ??
    (preview && preview.length <= 60_000 ? preview : studioThumbnail(canvas, CART_THUMB_PX, "#ffffff", CART_THUMB_QUALITIES));
  canvas.width = 0;
  canvas.height = 0;
  // No «0 %» while the upload link is fetched: the percentage shows once bytes move.
  onProgress({ stage: "upload", pct: null });
  const half: number = back ? 0.5 : 1;
  const ref = await uploadArtwork(blobToFile(png, `${api.kind}-${back ? "front" : "layout"}-${Date.now()}.png`), (pct) => onProgress({ stage: "upload", pct: Math.round(pct * half) }));
  const backFile = back ? await uploadArtwork(blobToFile(back.png, `${api.kind}-back-${Date.now()}.png`), (pct) => onProgress({ stage: "upload", pct: Math.round(50 + pct / 2) })) : null;
  onProgress({ stage: "save", pct: null });
  return { doc, file: ref, backFile, thumb, preview: preview && preview.length <= 60_000 ? preview : null };
}

function pillowPicture(design: HTMLCanvasElement, spec: StudioSurfaceSpec, look: StudioProductLook, doc: StudioDoc, side: number): HTMLCanvasElement | null {
  if (!look.fabric) return null;
  const c = document.createElement("canvas");
  c.width = side;
  c.height = side;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  drawPillowMockup(ctx, side, side, design, look.fabric, spec.id === PILLOW_BACK_ID ? "back" : "front", PICTURE_BG);
  return c;
}

/** Approval picture of a cushion: the front, or front and back side by side. */
function bothSidesJpeg(front: HTMLCanvasElement | null, back: HTMLCanvasElement | null): string | null {
  if (!front) return null;
  const c = document.createElement("canvas");
  c.width = front.width + (back?.width ?? 0);
  c.height = front.height;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(front, 0, 0);
  if (back) ctx.drawImage(back, front.width, 0);
  for (const q of [0.8, 0.65, 0.5]) {
    const url: string = c.toDataURL("image/jpeg", q);
    if (url.length <= 60_000) return url;
  }
  return null;
}

/**
 * Photo originals of the design → uploads (once: a reopened design keeps its
 * keys). Returns the document with the upload keys.
 */
export async function uploadStudioPhotos(
  api: Pick<StudioEditorApi, "doc" | "assets" | "kind">,
  onProgress: (p: StudioCartProgress) => void,
): Promise<StudioDoc> {
  let doc: StudioDoc = api.doc;
  const images: StudioImageLayer[] = doc.surfaces.flatMap((s) => s.layers.filter((l): l is StudioImageLayer => l.kind === "image" && !l.hidden && !!l.src));
  const uploaded = new Map<string, string>();
  const toUpload: number = new Set(images.filter((l) => !l.src!.key && l.src!.localId).map((l) => l.src!.localId)).size;
  for (const l of images) {
    const id = l.src!.localId;
    if (l.src!.key || !id) continue;
    let key = uploaded.get(id);
    if (!key) {
      await api.assets.ensure(id);
      const blob = api.assets.original(id);
      if (!blob) throw new StudioPhotosMissing();
      const type = blob.type || "image/jpeg";
      const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
      const f = new File([blob], `${api.kind}-studio-photo-${Date.now()}.${ext}`, { type });
      const done: number = uploaded.size;
      onProgress({ stage: "photos", pct: null, done, total: toUpload });
      key = (await uploadArtwork(f, (pct) => onProgress({ stage: "photos", pct, done, total: toUpload }))).fileKey;
      uploaded.set(id, key);
    }
    doc = updateLayer(doc, l.id, { src: { ...l.src!, key } });
  }
  return doc;
}

/**
 * A mug without a 3D model (catalog «has3dPreview» off): the drawn mug of
 * «Personalizează» with the left / front / right turns, instead of a flat
 * rectangle under the «3D» tab. A cold magic mug shows the bare coating (the colour of the 3D view).
 */
function DrawnMugView({ api, magic, bar }: { api: StudioEditorApi; magic: "cold" | "hot" | null; bar: ReactNode }) {
  const ts = studioStartT(api.lang);
  const look = useStudioProductLook(api);
  const assets = useStableAssets(api.renderAssets);
  const radiusMm: number = look.mug ? ((look.mug.shape.topDiameterCm + look.mug.shape.bottomDiameterCm) / 4) * 10 : 0;
  // The points of «Оформление»: «Спереди» the best view of the design, also where it opens.
  const layers = api.doc.surfaces[0]?.layers;
  const centers = useMemo(() => (look.mug ? mugTurnCenters(layers ?? [], api.spec.widthMm, radiusMm) : null), [look.mug, layers, api.spec.widthMm, radiusMm]);
  const [view, setView] = useState<0 | 1 | 2 | null>(null);
  const cold: boolean = magic === "cold" && !!look.mug;
  const shownLook = useMemo(
    () => (cold && look.mug ? { ...look, mug: { ...look.mug, bodyHex: MAGIC_COLD_HEX, handleHex: MAGIC_COLD_HEX }, key: `${look.key}:cold` } : look),
    [cold, look],
  );
  const bare: StudioDoc = useMemo(() => ({ ...api.doc, surfaces: api.doc.surfaces.map((s) => ({ ...s, background: null, layers: [] })) }), [api.doc]);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-[#f3f1ee] p-3" data-studio-verify-drawn>
      {bar ? <div className="self-start">{bar}</div> : null}
      <div className="mx-auto w-full max-w-[520px]">
        <StudioLivePicture
          doc={cold ? bare : api.doc}
          spec={api.spec}
          assets={assets}
          look={shownLook}
          version={api.version}
          label={ts("previewAlt")}
          centerMm={centers ? centers[view ?? 1] : undefined}
        />
      </div>
      {centers ? (
        <div role="group" aria-label={ts("viewLabel")} className="flex gap-1 self-center rounded-[11px] bg-white/80 p-1">
          {(["viewLeft", "viewFront", "viewRight"] as const).map((k, i) => (
            <button
              key={k}
              type="button"
              data-studio-view={i}
              aria-pressed={view === i}
              onClick={() => setView(i as 0 | 1 | 2)}
              className={`min-h-10 rounded-lg px-4 text-sm font-bold ${view === i ? "bg-(--ink) text-white" : "text-(--muted)"}`}
            >
              {ts(k)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** «29,6 × 41,1 cm: the puzzle 29 × 40,5 and 3 mm on every side» (a mouse pad likewise). */
function puzzleFlatCaption(kind: StudioKind, spec: StudioSurfaceSpec, lang: StudioEditorApi["lang"]): string {
  const n = (mm: number): string => String(Math.round(mm) / 10).replace(".", lang === "en" ? "." : ",");
  const b: number = Math.max(0, spec.bleedMm);
  const t = studioFlatT(kind, lang);
  const caption: string = t("flatCaption", { w: n(spec.widthMm), h: n(spec.heightMm), bw: n(spec.widthMm - 2 * b), bh: n(spec.heightMm - 2 * b), mm: String(Math.round(b * 10) / 10).replace(".", lang === "en" ? "." : ",") });
  // The heart: the file is a rectangle, the puzzle is cut out of it.
  return spec.shape === "heart" ? `${caption} ${studioPuzzleT(lang)("heartCaption")}` : caption;
}

/** The puzzle drawn with its pieces (the mouse pad without), the bleed cut off: what comes out of the box. */
function DrawnPuzzleView({ api }: { api: StudioEditorApi }) {
  const look = useStudioProductLook(api);
  const assets = useStableAssets(api.renderAssets);
  const tz = studioFlatT(api.kind, api.lang);
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[#f3f1ee] p-3" data-studio-verify-puzzle={api.kind}>
      <div className="mx-auto w-full max-w-[620px]">
        <StudioLivePicture doc={api.doc} spec={api.spec} assets={assets} look={look} version={api.version} label={tz("alt")} />
      </div>
      <p className="m-0 text-center text-xs text-(--muted)">{tz("approx")}</p>
    </div>
  );
}

/** Flat print layout of the design over the product colour (mug: the strips beside the handle marked). */
function FlatPreview({ api, magic, side }: { api: StudioEditorApi; magic: "cold" | "hot" | null; side?: StudioSurfaceSpec }) {
  const t = studioShopT(api.lang);
  const vt = studioViewsT(api.lang);
  const inHost: boolean = useStudioHost() != null;
  const [url, setUrl] = useState<string | null>(null);
  const { doc, renderAssets, version } = api;
  const spec: StudioSurfaceSpec = side ?? api.spec;
  useEffect(() => {
    const c = renderPreviewCanvas(doc, spec, renderAssets, 1400);
    setUrl(c.toDataURL("image/png"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redraw on version (doc, photos, fonts)
  }, [version, spec]);
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="relative w-full overflow-hidden rounded-xl border border-(--line)" style={
          inHost && spec.heightMm > spec.widthMm && !spec.turned
            ? // A cover: its own shape on the product's colour.
              { aspectRatio: `${spec.widthMm} / ${spec.heightMm}`, background: api.productColor ?? "#ffffff", height: "min(46vh, 420px)", width: "auto", alignSelf: "center" }
            : spec.turned
            ? // An upright thermos design: a tall strip in the middle.
              { aspectRatio: `${spec.widthMm} / ${spec.heightMm}`, background: api.productColor ?? "#ffffff", height: "60vh", width: "auto", alignSelf: "center" }
            : { aspectRatio: `${spec.widthMm} / ${spec.heightMm}`, background: api.productColor ?? "#ffffff", maxHeight: "60vh", ...(api.kind === "pillow" ? { width: `min(100%, ${Math.round((60 * spec.widthMm) / spec.heightMm)}vh)`, alignSelf: "center" as const } : {}) }
        }>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- generated data URL
          <img src={url} alt="" className={`h-full w-full object-contain ${api.kind === "pillow" ? "mix-blend-multiply" : ""}`} />
        ) : null}
        {magic === "cold" ? (
          <span className="absolute inset-0 flex items-end justify-center p-3 text-center text-xs font-semibold text-white/75" style={{ background: MAGIC_COLD_HEX }}>
            {vt("magicColdHint")}
          </span>
        ) : null}
        {api.kind === "mousepad" && spec.bleedMm > 0 ? (
          // Where the pad ends: the band outside it is printed and not seen.
          <span
            aria-hidden="true"
            data-studio-flat-edge
            className="pointer-events-none absolute border border-dashed border-[#d43d3d] shadow-[0_0_0_100vmax_rgba(255,255,255,0.4)]"
            style={{ left: `${(spec.bleedMm / spec.widthMm) * 100}%`, right: `${(spec.bleedMm / spec.widthMm) * 100}%`, top: `${(spec.bleedMm / spec.heightMm) * 100}%`, bottom: `${(spec.bleedMm / spec.heightMm) * 100}%` }}
          />
        ) : null}
        {spec.zones.map((z, i) => (
          <span
            key={i}
            className="absolute top-0 bottom-0 flex items-center justify-center border-x border-dashed border-[rgba(20,33,61,0.35)]"
            style={{
              left: `${(z.x / spec.widthMm) * 100}%`,
              width: `${(z.w / spec.widthMm) * 100}%`,
              background: "repeating-linear-gradient(135deg, rgba(255,255,255,.28) 0 6px, rgba(20,33,61,.18) 6px 12px)",
            }}
          >
            <span className="rotate-90 rounded bg-white/90 px-1 text-[10px] font-extrabold whitespace-nowrap text-(--ink)">{t("handleBeside")}</span>
          </span>
        ))}
      </div>
      {hasMugViews(api.kind) ? (
        <div className="relative h-4 w-full text-[11px] text-(--muted2)" aria-hidden="true">
          {mugViewZones(spec).map((z, i) => (
            <span key={z.view} className="absolute top-0 text-center" style={{ left: `${(z.x / spec.widthMm) * 100}%`, width: `${(z.w / spec.widthMm) * 100}%` }}>
              {vt((["zoneLeft", "zoneCentre", "zoneRight"] as const)[i]!)}
            </span>
          ))}
        </div>
      ) : null}
      <figcaption className="text-xs text-(--muted)">
        {isFlatFileKind(api.kind) ? puzzleFlatCaption(api.kind, spec, api.lang) : t("flatCaption", {
          w: String(Math.round(spec.widthMm) / 10).replace(".", api.lang === "en" ? "." : ","),
          h: String(Math.round(spec.heightMm) / 10).replace(".", api.lang === "en" ? "." : ","),
        })}
        {api.kind === "thermos" ? ` ${t(spec.turned ? "flatLidTop" : "flatLidLeft")}` : ""}
      </figcaption>
    </figure>
  );
}

/**
 * «Verifică designul» (Verify / VerifyPhone mockups): a large preview, the
 * product, colour and quantity with the price, the checklist and the
 * required «Am verificat designul». Only then «Adaugă în coș».
 */
export function StudioVerifyScreen({
  api,
  quality,
  editLine,
  note,
  onAdded,
}: {
  api: StudioEditorApi;
  quality: StudioQualityState;
  editLine: CartLine | null;
  note?: string | null;
  /** The line now in the cart (the «added» screen shows it). */
  onAdded: (doc: StudioDoc, line: CartLine) => void;
}) {
  const { t: shopT, lang } = useShopLang();
  const t = studioShopT(lang);
  const tc = constructorT(lang);
  const host = useStudioHost()!;
  const { kind, product, variant } = api;
  // Walk-in: a notebook without a 3D model (planners) is shown flat at once, not under a «3D» tab.
  const has3d = kind !== "pen" && !(kind === "notebook" && api.item?.has3dPreview === false);
  // A mug without a 3D model gets the drawn mug under the first tab.
  const drawnMug: boolean = kind === "mug" && api.item?.has3dPreview === false;
  // A puzzle is flat: the drawn puzzle with its pieces under the first tab, the print file under the second.
  const drawnPuzzle: boolean = isFlatFileKind(kind);
  const productLook = useStudioProductLook(api);
  const [view, setView] = useState<"3d" | "flat">(has3d ? "3d" : "flat");
  const vt = studioViewsT(lang);
  const can3d: boolean = use3dAvailable();
  const pt = studioPenT(lang);
  const views = useMugViewControls(api, { wrapRadiusMm: productLook.wrapRadiusMm });
  const walkIn = host.walkIn;
  const orderOnly: boolean = walkIn != null;
  // The constructor's frame is low: two rows of buttons (a heat-changing mug) would cover the mug.
  const barAbove: boolean = kind === "thermos" || (views.magic != null);
  const notes = useMemo(() => studioVerifyNotes(api.doc, orderOnly), [api.doc, orderOnly]);
  // On a walk-in page the design comes back from the last step with the upload keys of its photos: the same picture, still approved.
  const [approved, setApproved] = useStudioApproval([variant?.id, walkIn ? studioDesignText(api.doc) : api.doc]);
  // The step opens at its top (title and preview), not where the form above was scrolled to.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.scrollIntoView({ block: "start" });
  }, []);
  const pillow: boolean = kind === "pillow";
  const sides: 1 | 2 = pillow ? pillowSides(api.doc) : 1;
  /** The side on screen of a cushion (flat view, pictures in place of the 3D). */
  const sideSpec: StudioSurfaceSpec = pillow ? (api.specs.find((s) => s.id === (views.back ? PILLOW_BACK_ID : api.specs[0]!.id)) ?? api.spec) : api.spec;
  const maxQty: number = maxOrderQty(variant?.stock, host.maxQuantity);
  // The host's later steps change the quantity too: one number for both.
  // (A colour with less in stock picked since: no more than there is.)
  const qty: number = Math.min(host.quantity, Math.max(1, maxQty));
  const setQty = host.onQuantity;
  const quoteLine: ShopQuoteLine | null = useMemo(() => (variant ? studioQuoteLine(kind, product, variant, qty, sides) : null), [kind, product, variant, qty, sides]);
  const quote = useStudioQuote(quoteLine, lang, variant, qty, sides);
  const total: number | null =
    quote.status === "done" && quote.line.ok ? quote.line.total : quote.status === "loading" && quote.previous?.ok ? quote.previous.total : null;
  const soldOut = maxQty === 0;
  const labels = useMemo(() => buildLineLabels([product]), [product]);
  const [saving, setSaving] = useState<null | StudioCartProgress>(null);
  const [error, setError] = useState<string | null>(null);
  const unitPrice: number | null =
    quote.status === "done" && quote.line.ok ? quote.line.unitPrice : quote.status === "loading" && quote.previous?.ok ? quote.previous.unitPrice : null;

  /** Price per piece at every run size. */
  const tiers: { minQty: number; price: number }[] = !variant || walkIn?.hidePrice ? [] : walkIn ? runSizePrices(variant, walkIn.priceOf) : (variant.tiers ?? []);

  const canAdd = approved && !quality.blocks && !soldOut && saving == null && !!variant && (walkIn != null || !(quote.status === "done" && !quote.line.ok));

  const add = async () => {
    if (!canAdd || !variant || !quoteLine) return;
    // A full cart refuses a new line: say so before exporting and uploading.
    if (!walkIn && !editLine && refuseIfCartFull()) return;
    setError(null);
    setSaving({ stage: "render", pct: null });
    host.onBusy(true);
    try {
      if (walkIn) {
        await walkIn.beforeUpload();
        const made = await exportStudioForCart(api, (p) => p.stage !== "save" && setSaving(p), productLook, walkIn.withPhotos, true);
        // The photo keys stay in the design: approved again, only the print file is made anew.
        if (walkIn.withPhotos) api.replaceDoc(made.doc);
        setSaving(null);
        walkIn.onDone({ variantId: variant.id, layout: toLegacyLayout(made.doc), design: studioDesignText(api.doc), file: { fileKey: made.file.fileKey, fileName: made.file.fileName }, backFile: made.backFile ? { fileKey: made.backFile.fileKey, fileName: made.backFile.fileName } : null, preview: kind === "mug" || kind === "pen" ? (made.thumb ?? made.preview) : (made.preview ?? made.thumb) });
        return;
      }
      const out = await exportStudioForCart(api, setSaving, productLook);
      const studio: ShopLineStudio = {
        v: 1,
        docId: out.doc.id,
        approvedAt: new Date().toISOString(),
        // One approval covers the whole read-only checklist (old lines keep their ticked subset).
        checks: studioApprovalChecks(),
        ...(out.preview ? { preview: out.preview } : {}),
        variantId: variant.id,
        ...(out.doc.templateId && !out.doc.templateId.startsWith("legacy:") ? { templateId: out.doc.templateId } : {}),
      };
      // In the cart now: not offered as «Continui designul început?» on the next visit (the order may be placed by then).
      await saveDoc({ id: out.doc.id, kind, doc: out.doc, preview: out.thumb, slug: product.slug, variantId: variant.id, cartedAt: Date.parse(studio.approvedAt) });
      const lineText = describeQuoteLine(quoteLine, labels, shopT);
      const line: CartLine = designCartLine({
        kind,
        slug: product.slug,
        variantId: variant.id,
        quantity: qty,
        file: out.file,
        backFile: out.backFile,
        layout: toLegacyLayout(out.doc),
        preview: out.thumb,
        title: lineText?.title ?? product.name,
        optionsText: lineText?.optionsText ?? variant.label,
        image: variant.images[0] ?? product.image,
        lastTotal: total,
        id: editLine?.id ?? newLineId(),
        addedAt: editLine?.addedAt ?? Date.now(),
        studio,
        // UV mugs / pens: the UV stock line with the zone the checkout accepts.
        quote: quoteLine,
      });
      if (!dispatchCart(editLine ? { type: "update", line } : { type: "add", line })) {
        setSaving(null);
        return;
      }
      api.replaceDoc(out.doc);
      setSaving(null);
      onAdded(out.doc, line);
    } catch (e) {
      console.error("[studio] add to cart failed:", e);
      setError(e instanceof StudioPhotosMissing ? t("photosMissing") : t("saveFailed"));
      setSaving(null);
    } finally {
      host.onBusy(false);
    }
  };

  const tab = (on: boolean) => `min-h-11 flex-1 rounded-[9px] px-3 text-sm font-bold ${on ? "bg-(--ink) text-white" : "text-(--ink)"}`;
  return (
    <div ref={root} className="mx-auto grid w-full max-w-[1180px] items-start gap-5 px-4 py-5 md:px-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-8">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl leading-tight font-extrabold md:text-3xl">{tc("checkTitle")}</h1>
          <p className="m-0 text-sm text-(--muted)">{tc("checkLead")}</p>
        </div>
        {note ? (
          <p role="status" className="m-0 rounded-xl bg-[#faf3dc] px-3 py-2 text-sm font-semibold text-[#7a6512]">
            {note}
          </p>
        ) : null}
        {has3d ? (
          <div className="flex gap-1 rounded-[11px] bg-(--soft) p-1" role="group">
            <button type="button" aria-pressed={view === "3d"} className={tab(view === "3d")} onClick={() => setView("3d")}>
              {drawnMug ? t("viewOnMug") : drawnPuzzle ? studioFlatT(kind, lang)("onPuzzle") : can3d ? t("view3d") : studioPreviewT(lang)("preview")}
            </button>
            <button type="button" aria-pressed={view === "flat"} className={tab(view === "flat")} onClick={() => setView("flat")}>
              {drawnPuzzle ? studioFlatT(kind, lang)("printFile") : t("viewFlat")}
            </button>
          </div>
        ) : null}
        {view === "3d" && drawnMug ? (
          <DrawnMugView api={api} magic={views.magic} bar={views.bar} />
        ) : view === "3d" && drawnPuzzle ? (
          <DrawnPuzzleView api={api} />
        ) : view === "3d" && has3d ? (
          <>
          {/* A tall thermos fills the frame: its buttons go above it, not over the lid. */}
          {barAbove ? views.bar : null}
          {/* Phones: the buttons under the 3D (over it they cover the rim of the mug); wider: over its top left corner. */}
          <div className="relative flex flex-col gap-2">
            <div
              className={`relative w-full overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_40%,#ffffff_0%,#eef1f5_100%)] ${kind === "thermos" ? "h-[260px] md:h-[500px]" : "h-[250px] md:h-[460px]"}`}
              data-studio-verify-3d
            >
              <StudioLive3DLazy
                kind={kind}
                item={api.item}
                spec={api.spec}
                doc={api.doc}
                renderAssets={api.renderAssets}
                version={api.version}
                interactive
                viewRequest={views.viewRequest}
                openingU={views.openingU}
                onFacing={views.onFacing}
                magic={views.magic}
                thermosView={views.thermosView}
                mugFill={0.72}
                className="h-full w-full"
              />
              {can3d && kind === "mug" && api.item?.has3dPreview !== false ? (
                <span className="pointer-events-none absolute right-3 bottom-2 text-[11px] font-semibold text-(--muted2)">{vt("viewsHint")}</span>
              ) : null}
            </div>
            {views.bar && !barAbove ? <div className="self-center md:absolute md:top-2 md:left-2 md:z-10 md:self-auto">{views.bar}</div> : null}
          </div>
          {pillow ? <StudioPillowNotes api={api} approx /> : null}
          {can3d && kind === "thermos" ? <span className="text-right text-[11px] font-semibold text-(--muted2)">{vt("viewsHintThermos")}</span> : null}
          </>
        ) : kind === "pen" ? (
          // The drawn pen with the design on the barrel (a case print: flat on the case colour).
          <div className="flex flex-col gap-2 rounded-xl border border-(--line) p-3 md:p-4" data-studio-verify-pen>
            <StudioPenPreview
              doc={api.doc}
              spec={api.spec}
              assets={api.renderAssets}
              color={api.productColor ?? "#ffffff"}
              version={api.version}
              zoomLabel={pt("zoom")}
              sizeLabel={pt("zoneSize", { w: api.spec.widthMm, h: api.spec.heightMm })}
              alt={pt(studioPenShape(api.product) === "pencil" ? "previewAltPencil" : studioPenShape(api.product) === "case" ? "previewAltSet" : "previewAlt")}
              shape={studioPenShape(api.product)}
            />
          </div>
        ) : (
          <>
            {views.magic || (pillow && sides === 2) ? <div>{views.bar}</div> : null}
            <FlatPreview api={api} magic={views.magic} side={sideSpec} />
          </>
        )}
        <StudioHostInkNote api={api} />
        <StudioKeptNote api={api} />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <StudioHostChoice api={api} />
        
        {!walkIn && kind === "pen" ? (
          // Pens: the quick quantities and the run-size table, with the live price.
          <>
            <PenPricePanel api={api} qty={qty} onQty={setQty} />
            {soldOut ? <span className="text-sm font-semibold text-(--err)">{t("outOfStock")}</span> : null}
          </>
        ) : (<>
        <div className={`flex flex-wrap items-center gap-4 ${"justify-between"}`}>
          <b className="text-[15px]">{t("quantity")}</b>
          <QtyStepper value={qty} onChange={setQty} max={Math.max(1, maxQty)} label={t("quantity")} />
          {soldOut ? (
            <span className="text-sm font-semibold text-(--err)">{t("outOfStock")}</span>
          ) : showsLowStock(variant?.stock) ? (
            <span className="text-sm font-semibold text-(--warn)">{t("stockLeft", { n: variant?.stock ?? 0 })}</span>
          ) : null}
        </div>
        {tiers.length > 1 ? (
          <ul className="m-0 grid list-none grid-cols-4 gap-1 p-0 text-center text-[11px] leading-tight text-(--muted)" data-constructor-tiers>
            {tiers.map((x, i, all) => (
              <li key={x.minQty} className={`rounded-lg px-1 py-1.5 ${qty >= x.minQty && !(all[i + 1] && qty >= all[i + 1]!.minQty) ? "bg-[#faf3dc]" : "bg-(--soft)"}`}>
                {tc("tierFrom", { n: x.minQty })}
                <b className="block text-[13px] text-(--ink)">{formatPrice(x.price, lang)}</b>
              </li>
            ))}
          </ul>
        ) : null}
        {walkIn?.hidePrice ? null : walkIn && quote.status === "done" && !quote.line.ok ? (
          <p className="m-0 border-t border-(--line) pt-3 text-sm font-bold">{tc("noPrice")}</p>
        ) : (
        <div className="flex flex-col gap-1 border-t border-(--line) pt-3">
          <div className="flex items-baseline justify-between text-sm" data-studio-unit-price>
            <span className="text-(--muted)">{vt("perPiece")}</span>
            <span className="font-bold">{unitPrice != null ? formatPrice(unitPrice, lang) : quote.status === "done" && !quote.line.ok ? "—" : "…"}</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="flex flex-col">
              <b>{t("total")}</b>
              {unitPrice != null && qty > 1 ? <span className="text-xs text-(--muted2)">{vt("qtyTimes", { n: qty, price: formatPrice(unitPrice, lang) })}</span> : null}
            </span>
            <b className="text-2xl" aria-live="polite" data-studio-total>
              {total != null ? formatPrice(total, lang) : quote.status === "done" && !quote.line.ok ? "—" : "…"}
            </b>
          </div>
        </div>
        )}
        </>)}
        {!walkIn && quote.status === "done" && !quote.line.ok ? (
          <span role="alert" className="text-sm text-(--err)">
            {t("priceUnavailable")}
          </span>
        ) : null}

        <section className="m-0 flex flex-col gap-3" aria-labelledby="studio-look-title" data-studio-checklist>
          
          {/* In a host: only when there is something to say. */}
          {quality.items.length === 0 && notes.samples.length === 0 && notes.notPrinted.length === 0 ? null : (
          <div className="flex flex-col gap-1.5 border-t border-(--line) pt-2 text-sm" data-studio-findings>
            <b className="text-xs font-extrabold tracking-wide text-(--muted2) uppercase">{vt("autoCheck")}</b>
            {quality.items.length === 0 ? (
              <span className="flex items-center gap-2 font-semibold text-[#1f8a4c]">
                <span aria-hidden="true">✓</span>
                {vt("autoOk")}
              </span>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {quality.items.map((it) => {
                  const m = studioQualityMessage(it, lang);
                  return (
                    <li key={it.id} className="flex items-start gap-2" data-level={it.level}>
                      <span
                        aria-hidden="true"
                        className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full text-[11px] font-extrabold text-white"
                        style={{ background: it.level === "red" ? "#c0392b" : "#c98a0b" }}
                      >
                        {it.level === "red" ? "×" : "!"}
                      </span>
                      <span className="flex flex-col">
                        <b>{m.title}</b>
                        <span className="text-xs text-(--muted)">{m.fix}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {notes.samples.length ? (
              <div className="flex flex-col gap-0.5" data-studio-samples>
                <span className="text-xs font-bold text-(--muted)">{vt("samplesTitle")}</span>
                {notes.samples.map((n) => (
                  <span key={n.layerId} className="text-xs">
                    {quoted(n.text, lang)}
                  </span>
                ))}
              </div>
            ) : null}
            {notes.notPrinted.length ? (
              <div className="flex flex-col gap-0.5" data-studio-not-printed>
                <span className="text-xs font-bold text-(--muted)">{vt("notPrintedTitle")}</span>
                {notes.notPrinted.map((n) => (
                  <span key={n.layerId} className="text-xs">
                    {n.what === "sampleText" ? quoted(n.text ?? "", lang) : vt(n.what === "photoSpot" ? "notPrintedPhoto" : n.what === "qrEmpty" ? "notPrintedQr" : "notPrintedHidden")}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          )}
          <label className={`mt-1 flex min-h-12 cursor-pointer items-start gap-3 rounded-xl p-3 text-sm font-bold ${approved ? "bg-[#e8f5ec]" : "bg-[#faf3dc]"}`}>
            <input type="checkbox" data-studio-approve className="mt-0.5 h-6 w-6 flex-none accent-(--ink)" checked={approved} onChange={(e) => setApproved(e.target.checked)} aria-describedby="studio-approve-req" />
            <span className="flex flex-col gap-0.5">
              <span>{tc(pillow ? "approveMaterial" : "approve")}</span>
              {/* The red «Obligatoriu» only while it is still to be ticked. */}
              <span id="studio-approve-req" className={`text-xs font-extrabold text-[#a82e22] ${approved ? "sr-only" : ""}`}>
                {t("required")}
              </span>
            </span>
          </label>
        </section>

        {quality.blocks ? (
          <p role="alert" className="m-0 rounded-xl bg-[#fdecea] px-3 py-2 text-sm font-bold text-[#a82e22]">
            {t("qualityBlocked")}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 text-sm font-semibold text-(--err)">
            {error}
          </p>
        ) : null}
        <StudioHostAction data-studio-add disabled={!canAdd} onClick={() => void add()} note={saving ? <StudioCartProgressLine p={saving} t={t} /> : !approved && !quality.blocks ? t("approveNeeded") : undefined}>
            {walkIn ? tc("next") : editLine ? t("updateCart") : t("addToCart")}
          </StudioHostAction>
      </div>
    </div>
  );
}
