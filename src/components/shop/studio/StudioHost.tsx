"use client";

import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ShopDesignLayout } from "@/lib/storefront/design";
import type { ShopLang } from "@/lib/storefront/i18n";
import { useLiveQuote, type LiveQuoteState } from "@/lib/storefront/quoteClient";
import type { ShopProduct, ShopQuoteLine, ShopVariant } from "@/lib/storefront/types";
import type { StudioDoc, StudioKind } from "@/lib/studio/document";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { pillowSides } from "@/lib/studio/pillow";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import { studioVariantChoiceKind } from "@/lib/studio/verifyChecklist";
import type { WalkInVariant } from "@/lib/walkIn/walkInKinds";
import { ConstructorAction, ConstructorChoice } from "@/components/constructor/ConstructorFrame";

/**
 * ANVI Studio inside another page's steps (`ConstructorFrame`): the walk-in
 * pages use the same templates, editor, checks and print export, but the frame
 * has the header, the step bar and the buttons, and the approved design
 * becomes an order there instead of a cart line. Without a host (the default)
 * the Studio is the shop's: cart, drafts in this browser, «Datele mele».
 *
 * With a host nothing of the visitor stays in the browser — it may be the
 * studio's own computer: no drafts, no saved details, photos in memory only.
 */
export interface StudioHostApi {
  /** Where the step's main button goes; null while another step of the page is on screen. */
  footer: HTMLElement | null;
  /** The choice made on an earlier step («изменить» beside it). */
  onChangeVariant: () => void;
  /** The page takes ready files itself (thermos, pillow); without it a ready file is opened in the Studio. */
  onOwnFile?: () => void;
  /** Under the first step (cabinet login, how long files are kept). */
  startNote?: ReactNode;
  /** Photo originals are uploaded with the design (the order keeps them, as the old editors did). */
  withPhotos: boolean;
  /** The retail price is not this visitor's (a dealer): shown nowhere. */
  hidePrice: boolean;
  /** Price of a run; null = told later, the order is taken without it. */
  priceOf: (variant: ShopVariant, quantity: number, sides: 1 | 2) => { unitPrice: number; total: number } | null;
  /** The variant, shared with the page's other steps. */
  variantId: string;
  onVariant: (variantId: string) => void;
  /** Pieces, and the most this visitor may order. */
  quantity: number;
  onQuantity: (n: number) => void;
  maxQuantity: number;
  /** The Studio's step on screen; `bindPhase` gives the page the way to change it. */
  onPhase: (phase: StudioHostPhase) => void;
  bindPhase: (show: (phase: StudioHostPhase) => void) => void;
  /** The print file is being made and uploaded. */
  onBusy: (busy: boolean) => void;
  /** Before the print file is uploaded (the page's anti-bot check). */
  beforeUpload: () => Promise<void>;
  /** Approved and uploaded. */
  onDone: (design: StudioHostDesign) => void;
}

export const STUDIO_HOST_PHASES = ["start", "personalise", "form", "edit", "verify"] as const;
export type StudioHostPhase = (typeof STUDIO_HOST_PHASES)[number];

export interface StudioHostDesign {
  variantId: string;
  /** The design itself as text: equal when the same one is approved again. */
  design: string;
  file: { fileKey: string; fileName: string };
  /** Pillow printed on both sides: the print file of the back. */
  backFile?: { fileKey: string; fileName: string } | null;
  /** The design as the order line keeps it (caption, photo keys): see `toLegacyLayout`. */
  layout: ShopDesignLayout;
  /** The design on the product, small JPEG data URL. */
  preview: string | null;
}

export const StudioHostContext = createContext<StudioHostApi | null>(null);

export function useStudioHost(): StudioHostApi | null {
  return useContext(StudioHostContext);
}

/** The main button of a step, in the footer of the host's frame; `note` (why it waits, the upload) stands above it. */
export function StudioHostAction({ note, children, ...button }: { note?: ReactNode } & ComponentProps<"button">) {
  const footer = useStudioHost()?.footer;
  if (!footer) return null;
  return createPortal(
    <ConstructorAction note={note} {...button}>
      {children}
    </ConstructorAction>,
    footer,
  );
}

/** The variant chosen on the first step, as text (the model's name where it has one variant). */
export function StudioHostChoice({ api }: { api: { lang: ShopLang; kind: StudioKind; product: ShopProduct; variant: ShopVariant | undefined; doc: StudioDoc } }) {
  const host = useStudioHost();
  const { product, variant, kind } = api;
  if (!host || !variant) return null;
  const choice = studioVariantChoiceKind(product.variants);
  const sides: string[] = kind === "pillow" ? [shopCmSizeText(api.doc.surfaces[0]!.widthMm / 10, api.doc.surfaces[0]!.heightMm / 10, api.lang), constructorT(api.lang)(pillowSides(api.doc) === 2 ? "sides2" : "sides1")] : [];
  return <ConstructorChoice lang={api.lang} hex={choice === "color" ? variant.hex : null} text={[product.variants.length > 1 || kind === "pillow" || kind === "thermos" ? variant.label : product.name, ...((variant as WalkInVariant).heat ? [constructorT(api.lang)("heatShows")] : []), ...sides].join(" · ")} onChange={host.onChangeVariant} />;
}

/** Sublimation on a gold / silver / glitter / marble mug, said once under the preview: what happens to white. */
export function StudioHostInkNote({ api }: { api: { lang: ShopLang; spec: { whiteAs?: string } } }) {
  const host = useStudioHost();
  return host && api.spec.whiteAs ? (
    <p className="m-0 text-[13px] text-(--muted)" data-studio-white-note>
      {constructorT(api.lang)("whiteNote")}
    </p>
  ) : null;
}

/** The live price of the Studio's product: the shop's quote, or the host page's own price. */
export function useStudioQuote(line: ShopQuoteLine | null, lang: ShopLang, variant: ShopVariant | undefined, quantity: number, sides: 1 | 2 = 1): LiveQuoteState {
  const host = useStudioHost();
  const live = useLiveQuote(host ? null : line, lang);
  if (!host || !line || !variant) return live;
  const price = host.priceOf(variant, quantity, sides);
  return { status: "done", line: price ? { ok: true, quantity, ...price } : { ok: false, reason: "price_unavailable", code: "price_unavailable" } };
}
