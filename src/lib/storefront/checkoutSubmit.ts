import { newSubmitId } from "@/lib/orderSubmit/submitIds";
import { buildCheckoutBody, type CheckoutForm } from "./checkout";
import { shopPhoneE164 } from "@/lib/shop/phone";
import { parseCart, serializeCart, type CartLine } from "./cart";

/**
 * «Finalizează comanda» pressed again after a lost answer must not make a
 * second order: the same checkout is sent with the same `submitId`, and the
 * server makes one order per id (`src/lib/shop/checkout.ts`).
 *
 * The id lives where the cart does (`localStorage`), so it survives a reload,
 * a closed tab, and a second tab with the same cart finds it too. Kept with it:
 * a SHA-256 of what was ordered (no name, phone or address in the clear) and
 * the promo code. The last {@link KEEP_MAX} versions sent are known, so going
 * back to an earlier one finds its order as well. All are forgotten once an
 * order is placed, and not used after {@link KEEP_MS}: by then ordering the
 * same cart again is a new wish.
 */

const KEY = "anvi_shop_checkout_submit_v1";
const KEEP_MS = 24 * 60 * 60 * 1000;
const KEEP_MAX = 5;

/** The promo code as the checkout shows it applied. */
export interface SubmitPromo {
  code: string;
  type: string;
  discount: number;
  limited?: boolean;
}

interface Sent {
  /** SHA-256 of the content; the content itself where there is no hash (then only in memory). */
  key: string;
  id: string;
  at: number;
  promo?: SubmitPromo;
  /** The server answered that it made no order of it. The id stays: the same checkout sent again is still the same. */
  refused?: true;
}

/**
 * What the buyer orders. The line ids are part of it: the same product added
 * again (also by «Repetă comanda») is another line, so it is never taken for
 * the order before. Phone and e-mail count as the server saves them («069…» =
 * «+373 69…»). Not part of it: the page language with the names shown in it,
 * and the thumbnails, which a full storage drops (`leanCart`).
 */
export function checkoutContent(form: CheckoutForm, cart: readonly CartLine[], promoCode: string | null): string {
  // As the cart comes back from the storage: the same before and after a reload.
  const lines: CartLine[] = parseCart(serializeCart(cart));
  const { customer, delivery, lines: sent } = buildCheckoutBody(form, lines, "ro");
  const content = [
    { name: customer.name, phone: shopPhoneE164(customer.phone), email: customer.email?.toLowerCase() },
    delivery,
    promoCode,
    sent.map((l, i) => [lines[i]!.id, l.quote, l.files?.map((f) => [f.fileKey, f.fileName, f.zone]), l.note, l.design]),
  ];
  return JSON.stringify(content, (key, value: unknown) => (key === "preview" ? undefined : value));
}

/** Sent from this page: a retry works without the storage too (blocked, full, or no hash). */
let sentHere: Sent[] = [];

/** On plain http there is no `crypto.subtle`: the shop is https, this is for a local network address. */
const hashed = (key: string): boolean => /^[0-9a-f]{64}$/.test(key);

async function keyOf(content: string): Promise<string> {
  if (!globalThis.crypto?.subtle) return content;
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Latest first. */
function sentBefore(): Sent[] {
  let kept: Sent[] = [];
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(list)) kept = (list as (Sent | null)[]).filter((s): s is Sent => typeof s?.key === "string" && typeof s.id === "string");
  } catch {
    /* nothing kept */
  }
  return [...sentHere, ...kept.filter((k) => !sentHere.some((s) => s.key === k.key))]
    .filter((s) => Date.now() >= s.at && Date.now() - s.at < KEEP_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, KEEP_MAX);
}

function keep(list: Sent[]): void {
  sentHere = list;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.filter((s) => hashed(s.key))));
  } catch {
    /* no storage: known on this page only */
  }
}

/** The id this very checkout was sent with before, if it was and nothing is placed yet. */
export async function sentSubmitId(content: string): Promise<string | null> {
  const key = await keyOf(content);
  return sentBefore().find((s) => s.key === key)?.id ?? null;
}

/** The id to send this checkout with: the one it had, else a new one. */
export async function submitIdFor(content: string, promo: SubmitPromo | null): Promise<string> {
  const key = await keyOf(content);
  const list = sentBefore();
  const known = list.find((s) => s.key === key);
  const sent: Sent = { key, id: known?.id ?? newSubmitId(), at: known?.at ?? Date.now(), ...(promo ? { promo } : {}) };
  keep([sent, ...list.filter((s) => s !== known)].slice(0, KEEP_MAX));
  return sent.id;
}

/** This very checkout was sent and the server has not said that there is no order of it. */
export async function mayBePlaced(content: string): Promise<boolean> {
  const open = sentBefore().filter((s) => !s.refused);
  if (!open.length) return false;
  const key = await keyOf(content);
  return open.some((s) => s.key === key);
}

/** The server refused this submission before making an order. */
export function markRefused(id: string): void {
  keep(sentBefore().map((s) => (s.id === id ? { ...s, refused: true } : s)));
}

/**
 * The promo code this very checkout was sent with: the page reopened after a
 * lost answer has it applied again. Never for another cart or another buyer.
 */
export async function sentPromo(contentWith: (code: string) => string): Promise<SubmitPromo | null> {
  for (const s of sentBefore()) if (s.promo && s.key === (await keyOf(contentWith(s.promo.code)))) return s.promo;
  return null;
}

/** «Elimină» or «Nu sunt eu»: the code does not come back. The ids stay (no personal data): the same order is still found. */
export function forgetSentPromo(): void {
  keep(sentBefore().map(({ promo: _promo, ...s }) => (void _promo, s)));
}

/** The order is placed. */
export function forgetSubmitId(): void {
  sentHere = [];
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
