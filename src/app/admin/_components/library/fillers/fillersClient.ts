"use client";

import { useLanguageStore } from "@/stores/useLanguageStore";
import type { LfFillersDictionary } from "@/lib/i18n/lfFillers/types";
import type { LfFillerDesignJson, LfFillerWarning } from "@/lib/lfFillers/fillerTypes";

/** Calls of «Для остатков» (`/api/admin/library/fillers`, `/api/workshop-board/filler-print`). */
export const FILLERS_URL = "/api/admin/library/fillers";

export type FillerApiResult<T> =
  | { ok: true; data: T }
  /** `answered: false`: no answer at all, the server may have done the work. */
  | { ok: false; error: string; code: string | null; answered: boolean; body: Record<string, unknown> };

export async function fillerFetch<T>(url: string, init?: RequestInit): Promise<FillerApiResult<T>> {
  const d = useLanguageStore.getState().t.lfFillers;
  try {
    const res = await fetch(url, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    const body = (await res.json().catch(() => null)) as (Record<string, unknown> & { code?: string }) | null;
    if (res.ok && body) return { ok: true, data: body as T };
    const code = typeof body?.code === "string" ? body.code : null;
    return { ok: false, error: fillerErrorText(d, code), code, answered: code !== null, body: body ?? {} };
  } catch {
    return { ok: false, error: d.network, code: null, answered: false, body: {} };
  }
}

export function fillerErrorText(d: LfFillersDictionary, code: string | null): string {
  return code && code in d.errors ? d.errors[code as keyof LfFillersDictionary["errors"]] : d.errors.failed;
}

export function fillerThumbUrl(id: string): string {
  return `${FILLERS_URL}/${id}/thumb`;
}

/** Centimetres / square metres in the number format of the language. */
export function fillerNumber(value: number, locale: string, digits = 1): string {
  return value.toLocaleString(locale, { maximumFractionDigits: digits });
}

export function fillerSizeText(d: LfFillersDictionary, locale: string, design: Pick<LfFillerDesignJson, "widthCm" | "heightCm">): string {
  return d.size(fillerNumber(design.widthCm, locale), fillerNumber(design.heightCm, locale));
}

export function fillerWarningText(d: LfFillersDictionary, locale: string, w: LfFillerWarning): string {
  if (w.code === "aspect") return d.warnAspect(fillerSizeText(d, locale, { widthCm: w.fitsWidthCm, heightCm: w.fitsHeightCm }));
  if (w.code === "lowres") return d.warnLowres(w.dpi);
  return d.warnPages(w.pages);
}
