"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * ANVI Studio outside the storefront: the walk-in page `/thermos` uses the same
 * templates, editor, checks and print export, but the approved design becomes
 * an order there instead of a cart line. Without a host (the default) the
 * Studio is the shop's: cart, drafts in this browser, «Datele mele».
 *
 * With a host nothing of the visitor stays in the browser — it may be the
 * studio's own computer: no drafts, no saved details, photos in memory only.
 */
export interface StudioHostApi {
  /** «ANVI» in the top bar: back to the page the Studio was opened from. */
  onExit: () => void;
  /** The page's own language switch, in place of the storefront's. */
  langSwitch: ReactNode;
  /** Label of the last step's button, in place of «Adaugă în coș». */
  submitLabel: string;
  /** The line under «Verifică designul» (the shop's talks of the cart). */
  verifyLead: string;
  /** The retail price is not this visitor's (a dealer): shown nowhere. */
  hidePrice: boolean;
  /** Before the print file is uploaded (the page's anti-bot check). */
  beforeUpload: () => Promise<void>;
  /** Approved and uploaded. */
  onDone: (design: StudioHostDesign) => void;
}

export interface StudioHostDesign {
  variantId: string;
  quantity: number;
  file: { fileKey: string; fileName: string };
  /** The design on the product, small JPEG data URL. */
  preview: string | null;
}

export const StudioHostContext = createContext<StudioHostApi | null>(null);

export function useStudioHost(): StudioHostApi | null {
  return useContext(StudioHostContext);
}
