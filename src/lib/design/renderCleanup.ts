/**
 * Design Studio renders live under `designs/…`, outside the 180-day `uploads/`
 * lifecycle rule, so a re-save must delete the render / thumb it replaces —
 * otherwise every «Сохранить» / «В заказ» leaves two objects forever.
 * Pure (client-safe, unit-tested); the deletion itself is in `renderCleanupServer.ts`.
 */
import { DESIGN_PHOTO_PREFIX } from "./designPhotos";

export const DESIGN_RENDER_PREFIX = "designs/";

// Design photos (`designPhotos.ts`) share the `designs/` prefix but are never render artefacts.

/** A render / thumb key the cleanup may delete: under `designs/`, never a design photo. */
export function isDesignRenderKey(key: string | null | undefined): key is string {
  return typeof key === "string" && key.startsWith(DESIGN_RENDER_PREFIX) && !key.startsWith(DESIGN_PHOTO_PREFIX);
}

type RenderKeys = { renderKey: string | null; thumbKey: string | null };

/** Old `designs/` keys no longer used after `next` replaces `prev`. */
export function supersededDesignRenderKeys(prev: RenderKeys, next: Partial<RenderKeys>): string[] {
  const kept = new Set(
    [next.renderKey ?? prev.renderKey, next.thumbKey ?? prev.thumbKey].filter((k): k is string => Boolean(k)),
  );
  return [...new Set([prev.renderKey, prev.thumbKey])].filter(
    (k): k is string => isDesignRenderKey(k) && !kept.has(k),
  );
}
