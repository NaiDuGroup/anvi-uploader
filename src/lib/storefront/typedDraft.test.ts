import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHECKOUT_DRAFT_KEY,
  EMPTY_CHECKOUT_DRAFT,
  finishCheckoutDraft,
  forgetAccountDraft,
  guestDraft,
  isAccountData,
  loadCheckoutDraft,
  sameCart,
  saveCheckoutDraft,
  signedInDraft,
  type CheckoutDraft,
} from "./checkoutDraft";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("window", {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
});
afterEach(() => void vi.useRealTimers());

const form = (d: CheckoutDraft) => ({ ...d, acceptTerms: true });
const ana: CheckoutDraft = { name: "Ana Pop", phone: "+37369111222", email: "ana@x.md", method: "courier_chisinau", city: "", address: "Veche 1", note: "" };
const gift: CheckoutDraft = { name: "Ana P.", phone: "069333444", email: "ana@x.md", method: "courier_moldova", city: "Bălți", address: "Cadou 2", note: "sus" };
const ANA = { id: "ana", data: "v1" };
const empty = (email: string): CheckoutDraft => ({ ...EMPTY_CHECKOUT_DRAFT, email });
const hours = (n: number) => vi.advanceTimersByTime(n * 3_600_000);

describe("what a signed-in buyer typed over the account's details", () => {
  const typed = (over: object = {}) => saveCheckoutDraft(form(gift), { account: ANA, cart: ["a", "b"], ...over });

  it("stays for the same checkout: same cart, or one that only grew or shrank, within a day", () => {
    typed();
    hours(23);
    for (const cart of [["a", "b"], ["b", "a"], ["a"], ["a", "b", "c"]]) expect(signedInDraft(ana, ANA, cart), cart.join()).toEqual(gift);
    hours(1);
    expect(signedInDraft(ana, ANA, ["a", "b"])).toEqual(ana);
  });

  it("a one-time gift address does not travel to another cart", () => {
    typed();
    for (const cart of [["z"], ["a", "z"], []]) expect(signedInDraft(ana, ANA, cart), cart.join()).toEqual(ana);
    // Nor fill the gaps of an account without an address.
    expect(signedInDraft(empty("ana@x.md"), ANA, ["z"])).toEqual(empty("ana@x.md"));
  });

  it("details changed in the account win, except over a checkout sent and not placed", () => {
    typed();
    expect(signedInDraft(ana, { ...ANA, data: "v2" }, ["a", "b"])).toEqual(ana);
    typed({ sent: true });
    expect(signedInDraft(ana, { ...ANA, data: "v2" }, ["a", "b"])).toEqual(gift);
    expect(signedInDraft(ana, { ...ANA, data: "v2" }, ["z"])).toEqual(ana);
  });

  it("is gone with the order placed and with the sign-out; keeps no account details", () => {
    typed();
    const kept = store.get(CHECKOUT_DRAFT_KEY)!;
    for (const own of [ana.name, ana.phone, ana.address]) expect(kept).not.toContain(own);
    finishCheckoutDraft(form(gift), ANA);
    expect(store.size).toBe(0);
    typed();
    forgetAccountDraft();
    expect(store.size).toBe(0);
    saveCheckoutDraft(form(gift), { account: null, cart: ["a"] });
    forgetAccountDraft();
    expect(loadCheckoutDraft()).toEqual(gift);
  });

  it("signed out by time: a guest finds it for the same checkout only", () => {
    typed();
    expect(guestDraft(["a", "b"])).toEqual(gift);
    expect(guestDraft(["z"])).toBeNull();
  });
});

describe("another person's data", () => {
  const ion = empty("ion@x.md");
  it("another account gets nothing, typed in an account or as a guest, sent or not", () => {
    for (const account of [ANA, null]) {
      for (const sent of [undefined, true as const]) {
        saveCheckoutDraft(form(gift), { account, cart: ["a"], sent });
        expect(signedInDraft(ion, { id: "ion", data: "v1" }, ["a"])).toEqual(ion);
      }
    }
  });

  it("a draft saved before drafts had an owner fills gaps for the same phone or e-mail only", () => {
    store.set(CHECKOUT_DRAFT_KEY, JSON.stringify(gift));
    expect(signedInDraft(ion, { id: "ion", data: "v1" }, ["a"])).toEqual(ion);
    expect(signedInDraft({ ...ion, phone: "+37369333444" }, { id: "ion", data: "v1" }, ["a"])).toMatchObject({ address: "Cadou 2", email: "ion@x.md" });
    expect(guestDraft(["a"])).toEqual(gift);
  });

  it("the same person as a guest before: fills gaps, never over the account; sent as a guest = kept whole", () => {
    saveCheckoutDraft(form({ ...gift, email: " Ana@X.md" }), { account: null, cart: ["a"] });
    expect(signedInDraft(ana, ANA, ["a"])).toEqual({ ...ana, city: "Bălți", note: "sus" });
    saveCheckoutDraft(form(gift), { account: null, cart: ["a"], sent: true });
    expect(signedInDraft(ana, ANA, ["a"])).toEqual(gift);
    expect(signedInDraft(ana, ANA, ["z"]).address).toBe("Veche 1");
    // Nothing in common to know him by.
    saveCheckoutDraft(form({ ...gift, email: "", phone: "+373 " }), { account: null, cart: ["a"], sent: true });
    expect(signedInDraft(empty("ana@x.md"), ANA, ["a"])).toEqual(empty("ana@x.md"));
  });
});

it("«filled in from your account» only when every detail shown is the account's", () => {
  expect(isAccountData(form(ana), ana)).toBe(true);
  expect(isAccountData(form({ ...ana, phone: "069 111 222" }), ana)).toBe(true);
  // A field that is not shown for this delivery.
  expect(isAccountData(form({ ...ana, city: "Bălți" }), ana)).toBe(true);
  for (const over of [{ address: "Cadou 2" }, { name: "Ion" }, { note: "sus" }, { method: "pickup" as const }, { phone: "069" }]) expect(isAccountData(form({ ...ana, ...over }), ana)).toBe(false);
});

it("the same cart: equal, grown or shrunk; not both, not empty", () => {
  expect([sameCart(["a"], ["a"]), sameCart(["a"], ["b", "a"]), sameCart(["a", "b"], ["b"])]).toEqual([true, true, true]);
  expect([sameCart(["a", "b"], ["b", "c"]), sameCart(["a"], ["b"]), sameCart([], [])]).toEqual([false, false, false]);
});
