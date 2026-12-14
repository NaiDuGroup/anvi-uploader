import { shopPhoneE164 } from "@/lib/shop/phone";
import { buildCheckoutBody, DELIVERY_METHODS, type CheckoutForm, type DeliveryMethod } from "./checkout";

/**
 * The checkout contact / delivery draft kept in this browser (`localStorage`),
 * so going back to the cart — or the next order — does not ask for the same
 * details again. Stored are these fields and a {@link DraftTag}: never the
 * terms checkbox, prices or files. «Nu sunt eu» clears it; a signed-in buyer's
 * goes with the order placed and with the sign-out.
 */

export const CHECKOUT_DRAFT_KEY = "anvi_shop_checkout_draft_v1";

export type CheckoutDraft = Pick<CheckoutForm, "name" | "phone" | "email" | "method" | "city" | "address" | "note">;

const LIMITS: Record<Exclude<keyof CheckoutDraft, "method">, number> = {
  name: 100,
  phone: 30,
  email: 200,
  city: 100,
  address: 300,
  note: 500,
};

export const EMPTY_CHECKOUT_DRAFT: CheckoutDraft = {
  name: "",
  phone: "+373 ",
  email: "",
  method: "pickup",
  city: "",
  address: "",
  note: "",
};

/** Stored JSON → a draft (unknown keys dropped, strings capped), or null when there is nothing usable. */
export function parseCheckoutDraft(raw: string | null | undefined): CheckoutDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (data == null || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  const draft: CheckoutDraft = { ...EMPTY_CHECKOUT_DRAFT };
  for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const v: unknown = d[k];
    if (typeof v === "string") draft[k] = v.slice(0, LIMITS[k]);
  }
  if (typeof d.method === "string" && (DELIVERY_METHODS as readonly string[]).includes(d.method)) {
    draft.method = d.method as DeliveryMethod;
  }
  return hasDraftData(draft) ? draft : null;
}

/** Exactly the draft fields of the form (the terms checkbox is never kept). */
export function draftFromForm(form: CheckoutForm): CheckoutDraft {
  return {
    name: form.name,
    phone: form.phone,
    email: form.email,
    method: form.method,
    city: form.city,
    address: form.address,
    note: form.note,
  };
}

/** Anything typed beyond the defaults. */
export function hasDraftData(d: CheckoutDraft): boolean {
  return Boolean(
    d.name.trim() || d.phone.replace(/\D/g, "").length > 3 || d.email.trim() || d.city.trim() || d.address.trim() || d.note.trim(),
  );
}

export function loadCheckoutDraft(): CheckoutDraft | null {
  try {
    return parseCheckoutDraft(window.localStorage.getItem(CHECKOUT_DRAFT_KEY));
  } catch {
    return null;
  }
}

/** The signed-in account as two hashes made by the server: who it is, and its saved details. */
export interface AccountTag {
  id: string;
  data: string;
}

/** Whose draft it is and for which checkout it was typed. */
interface DraftTag {
  /** Null: typed as a guest. */
  account: AccountTag | null;
  /** Ids of the cart lines. */
  cart: string[];
  at: number;
  /** «Finalizează comanda» was pressed with exactly this. */
  sent?: true;
}

/** What was typed counts for the same checkout this long. */
const TYPED_MS = 24 * 60 * 60 * 1000;

export function saveCheckoutDraft(form: CheckoutForm, of: { account: AccountTag | null; cart: readonly string[]; sent?: true }) {
  try {
    const draft = draftFromForm(form);
    const tag: DraftTag = { account: of.account, cart: [...of.cart], at: Date.now(), ...(of.sent ? { sent: true } : {}) };
    if (hasDraftData(draft)) window.localStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify({ ...draft, tag }));
    else window.localStorage.removeItem(CHECKOUT_DRAFT_KEY);
  } catch {
    /* private mode / full storage: the form still works */
  }
}

/** Null: a draft saved before drafts had one (then it counts as a guest's). */
function draftTag(): DraftTag | null {
  try {
    const { tag } = JSON.parse(window.localStorage.getItem(CHECKOUT_DRAFT_KEY) ?? "{}") as { tag?: DraftTag };
    return tag && Array.isArray(tag.cart) && typeof tag.at === "number" ? tag : null;
  } catch {
    return null;
  }
}

/**
 * The same purchase going on: the cart is as it was, or only grew or only
 * shrank (quantities do not matter). One line in common is not enough: with
 * something added and something removed it is another purchase, and a one-time
 * address must not travel with it.
 */
export function sameCart(a: readonly string[], b: readonly string[]): boolean {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  return few.length > 0 && few.every((id) => many.includes(id));
}

function sameCheckout(of: DraftTag, cart: readonly string[]): boolean {
  const age: number = Date.now() - of.at;
  return sameCart(of.cart, cart) && age >= 0 && age < TYPED_MS;
}

/**
 * The checkout form of a signed-in buyer. What he typed wins over the
 * account's details only for the same checkout ({@link sameCart}, at most
 * 24 hours), typed in this account whose details have not changed since. If it
 * was sent and not placed, changed details do not matter, nor that he was a
 * guest then (same e-mail): the repeat must find its order. Otherwise the
 * account's details ({@link mergeAccountDraft}).
 */
export function signedInDraft(account: CheckoutDraft, tag: AccountTag, cart: readonly string[]): CheckoutDraft {
  const draft = loadCheckoutDraft();
  const of = draftTag();
  if (draft && of && sameCheckout(of, cart)) {
    const own: boolean = of.account ? of.account.id === tag.id : of.sent === true && sameEmail(draft, account);
    if (own && (of.sent || of.account?.data === tag.data)) return draft;
  }
  return mergeAccountDraft(account, of?.account ? null : draft);
}

/** The form of a guest: his draft; one typed in an account (signed out since by time) only for the same checkout. */
export function guestDraft(cart: readonly string[]): CheckoutDraft | null {
  const of = draftTag();
  return of?.account && !sameCheckout(of, cart) ? null : loadCheckoutDraft();
}

/** The order is placed: a signed-in buyer's next one starts from the account, a guest keeps his details. */
export function finishCheckoutDraft(form: CheckoutForm, account: AccountTag | null): void {
  if (account) clearCheckoutDraft();
  else saveCheckoutDraft(form, { account: null, cart: [] });
}

/** Sign-out: nothing typed in an account stays in this browser. */
export function forgetAccountDraft(): void {
  if (draftTag()?.account) clearCheckoutDraft();
}

/** The form shows exactly the account's details (as they would be sent). */
export function isAccountData(form: CheckoutForm, account: CheckoutDraft): boolean {
  const sent = (f: CheckoutForm): string => {
    const { customer, delivery } = buildCheckoutBody(f, [], "ro");
    return JSON.stringify([customer.name, shopPhoneE164(customer.phone), customer.email, delivery]);
  };
  return sent(form) === sent({ ...account, acceptTerms: false });
}

export function clearCheckoutDraft() {
  try {
    window.localStorage.removeItem(CHECKOUT_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

const sameEmail = (a: CheckoutDraft, b: CheckoutDraft): boolean => {
  const of = (d: CheckoutDraft): string => d.email.trim().toLowerCase();
  return of(a) !== "" && of(a) === of(b);
};
const samePhone = (a: CheckoutDraft, b: CheckoutDraft): boolean =>
  a.phone.replace(/\D/g, "").length >= 8 && shopPhoneE164(a.phone) === shopPhoneE164(b.phone);

/**
 * The account's details; a field it leaves empty comes from what the same
 * person (same phone or e-mail) typed in this browser as a guest, never from
 * anyone else's draft. The e-mail is always the account's.
 */
export function mergeAccountDraft(account: CheckoutDraft, guest: CheckoutDraft | null): CheckoutDraft {
  if (!guest || !(sameEmail(guest, account) || samePhone(guest, account))) return account;
  const pick = (a: string, b: string): string => (a.trim() ? a : b);
  const accountPhone: boolean = account.phone.replace(/\D/g, "").length > 3;
  return {
    name: pick(account.name, guest.name),
    phone: accountPhone ? account.phone : guest.phone,
    email: account.email,
    method: account.city.trim() || account.address.trim() || account.method !== "pickup" ? account.method : guest.method,
    city: pick(account.city, guest.city),
    address: pick(account.address, guest.address),
    note: pick(account.note, guest.note),
  };
}

/** A storefront account → checkout draft fields (unknown delivery shapes ignored). */
export function accountCheckoutDraft(a: { email: string; name: string | null; phone: string | null; delivery: unknown }): CheckoutDraft {
  const dv = a.delivery != null && typeof a.delivery === "object" && !Array.isArray(a.delivery) ? (a.delivery as Record<string, unknown>) : {};
  const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
  const method = typeof dv.method === "string" && (DELIVERY_METHODS as readonly string[]).includes(dv.method) ? (dv.method as DeliveryMethod) : "pickup";
  return {
    name: (a.name ?? "").slice(0, 100),
    phone: a.phone ?? EMPTY_CHECKOUT_DRAFT.phone,
    email: a.email,
    method,
    city: str(dv.city, 100),
    address: str(dv.address, 300),
    note: str(dv.note, 500),
  };
}
