import { newSubmitId } from "@/lib/orderSubmit/submitIds";
import { buildCheckoutBody, type CheckoutForm } from "./checkout";
import { parseCart, serializeCart, type CartLine } from "./cart";

/**
 * «Finalizează comanda» pressed again after a lost answer must not make a
 * second order: the same checkout is sent with the same `submitId`, and the
 * server makes one order per id (`src/lib/shop/checkout.ts`).
 *
 * The id lives where the cart does (`localStorage`), so it survives a reload,
 * a closed tab, and a second tab with the same cart finds it too. Kept with it:
 * a SHA-256 of what was ordered (no name, phone or address in the clear) and
 * the promo code. It is forgotten once the order is placed, replaced when
 * anything in the cart or the form changed, and not used after {@link KEEP_MS}:
 * by then ordering the same cart again is a new wish.
 */

const KEY = "anvi_shop_checkout_submit_v1";
const KEEP_MS = 24 * 60 * 60 * 1000;

/** The promo code as the checkout shows it applied. */
export interface SubmitPromo {
  code: string;
  type: string;
  discount: number;
  limited?: boolean;
}

interface Pending {
  hash: string;
  id: string;
  at: number;
  promo?: SubmitPromo;
}

/**
 * What the buyer orders. The line ids are part of it: the same product added
 * again (also by «Repetă comanda») is another line, so it is never taken for
 * the order before. Not part of it: the page language with the names shown in
 * it, and the thumbnails, which a full storage drops (`leanCart`).
 */
export function checkoutContent(form: CheckoutForm, cart: readonly CartLine[], promoCode: string | null): string {
  // As the cart comes back from the storage: the same before and after a reload.
  const lines: CartLine[] = parseCart(serializeCart(cart));
  const { customer, delivery, lines: sent } = buildCheckoutBody(form, lines, "ro");
  const content = [
    customer,
    delivery,
    promoCode,
    sent.map((l, i) => [lines[i]!.id, l.quote, l.files?.map((f) => [f.fileKey, f.fileName, f.zone]), l.note, l.design]),
  ];
  return JSON.stringify(content, (key, value: unknown) => (key === "preview" ? undefined : value));
}

/** The last one sent from this page: a retry works without the storage too (blocked, full, or no hash). */
let sentHere: { content: string; id: string; at: number } | null = null;

const fresh = (at: number): boolean => Date.now() >= at && Date.now() - at < KEEP_MS;

async function sha256(text: string): Promise<string> {
  // No `crypto.subtle` on plain http: the cart page is https, this is for a local network address.
  if (!globalThis.crypto?.subtle) return "";
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}

function read(): Pending | null {
  try {
    const p = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Pending | null;
    return p && typeof p.hash === "string" && typeof p.id === "string" && fresh(p.at) ? p : null;
  } catch {
    return null;
  }
}

/** The id this very checkout was sent with before, if it was and is not placed yet. */
export async function sentSubmitId(content: string): Promise<string | null> {
  if (sentHere?.content === content && fresh(sentHere.at)) return sentHere.id;
  const p = read();
  return p && p.hash && p.hash === (await sha256(content)) ? p.id : null;
}

/** The id to send this checkout with: the one it had, else a new one. */
export async function submitIdFor(content: string, promo: SubmitPromo | null): Promise<string> {
  const known = await sentSubmitId(content);
  if (known) return known;
  const id: string = newSubmitId();
  const at: number = Date.now();
  sentHere = { content, id, at };
  const hash: string = await sha256(content);
  try {
    if (hash) window.localStorage.setItem(KEY, JSON.stringify({ hash, id, at, ...(promo ? { promo } : {}) } satisfies Pending));
  } catch {
    /* no storage: the id is known on this page only */
  }
  return id;
}

/** The promo code of a checkout that was sent and not placed: the page reopened after a lost answer has it applied. */
export function sentPromo(): SubmitPromo | null {
  return typeof window === "undefined" ? null : (read()?.promo ?? null);
}

/** The order is placed. */
export function forgetSubmitId(): void {
  sentHere = null;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
