import type { WalkInKind } from "./walkInKinds";

/**
 * The model chosen on a walk-in page, over one reload of it (the Studio's code
 * did not come and the visitor opened the page anew). Only the model: the
 * computer may be the studio's own, so it is read once and forgotten.
 */
export interface WalkInModelChoice {
  kind: WalkInKind;
  slug: string;
  variantId: string;
}

const KEY = "walkin_model_once";
let current: (() => WalkInModelChoice) | null = null;

/** The page says what is chosen now; returns its leaving. */
export function bindWalkInModel(get: () => WalkInModelChoice): () => void {
  current = get;
  return () => {
    if (current === get) current = null;
  };
}

export function keepWalkInModel(): void {
  try {
    if (current) sessionStorage.setItem(KEY, JSON.stringify(current()));
  } catch {
    /* storage off: the model is chosen again */
  }
}

export function takeWalkInModel(kind: WalkInKind): Omit<WalkInModelChoice, "kind"> | null {
  try {
    const raw: string | null = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const v = JSON.parse(raw) as Partial<WalkInModelChoice> | null;
    return v?.kind === kind && typeof v.slug === "string" ? { slug: v.slug, variantId: typeof v.variantId === "string" ? v.variantId : "" } : null;
  } catch {
    return null;
  }
}
