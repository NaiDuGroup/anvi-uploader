import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearCheckoutDraft, EMPTY_CHECKOUT_DRAFT, loadCheckoutDraft, mergeAccountDraft, releaseTypedDraft, saveCheckoutDraft, typedDraft, type CheckoutDraft } from "./checkoutDraft";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("window", {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
});

const account: CheckoutDraft = { name: "Ana Pop", phone: "+37369111222", email: "ana@x.md", method: "courier_chisinau", city: "", address: "Veche 1", note: "" };
const typed: CheckoutDraft = { name: "Ana P.", phone: "069333444", email: "ana@x.md", method: "courier_moldova", city: "Bălți", address: "Nouă 2", note: "sus" };
const save = (d: CheckoutDraft, over: CheckoutDraft | null) => saveCheckoutDraft({ ...d, acceptTerms: true }, over);

describe("checkout form of a signed-in buyer opened again", () => {
  it("what was typed over the account's details stays, with or without a lost answer", () => {
    save(typed, account);
    expect(typedDraft(account, false)).toEqual(typed);
    expect(typedDraft(account, true)).toEqual(typed);
    // A field emptied on purpose stays empty too.
    save({ ...typed, note: "", address: "" }, account);
    expect(typedDraft(account, false)?.address).toBe("");
  });

  it("the account comes first again: order placed, details changed since, another account", () => {
    save(typed, account);
    expect(typedDraft({ ...account, address: "Schimbată 3" }, false)).toBeNull();
    expect(typedDraft({ ...account, name: "Ion", email: "ion@x.md" }, true)).toBeNull();
    releaseTypedDraft();
    expect(typedDraft(account, false)).toBeNull();
    expect(loadCheckoutDraft()).toEqual(typed);
    expect(mergeAccountDraft(account, loadCheckoutDraft()).address).toBe("Veche 1");
  });

  it("a guest's draft: his own only while his checkout is sent and not placed, by the e-mail", () => {
    save(typed, null);
    expect(typedDraft(account, false)).toBeNull();
    expect(typedDraft(account, true)).toEqual(typed);
    save({ ...typed, email: " Ana@X.md" }, null);
    expect(typedDraft(account, true)?.address).toBe("Nouă 2");
    for (const email of ["", "ion@x.md"]) {
      save({ ...typed, email }, null);
      expect(typedDraft(account, true), email).toBeNull();
    }
    clearCheckoutDraft();
    expect(typedDraft(account, true)).toBeNull();
    save(EMPTY_CHECKOUT_DRAFT, account);
    expect(typedDraft(account, true)).toBeNull();
  });
});
