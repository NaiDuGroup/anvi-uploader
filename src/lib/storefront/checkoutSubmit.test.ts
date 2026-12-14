import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CartLine } from "./cart";
import { checkoutOutcome, type CheckoutForm } from "./checkout";
import * as first from "./checkoutSubmit";
import { parseCart, serializeCart } from "./cart";

const store = new Map<string, string>();
/** A new page: only the storage is left of the one before. */
let { checkoutContent, forgetSentPromo, forgetSubmitId, markRefused, mayBePlaced, sentPromo, sentSubmitId, submitIdFor } = first;
const reload = async () => {
  vi.resetModules();
  ({ checkoutContent, forgetSentPromo, forgetSubmitId, markRefused, mayBePlaced, sentPromo, sentSubmitId, submitIdFor } = await import("./checkoutSubmit"));
};
beforeEach(async () => {
  store.clear();
  await reload();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const form: CheckoutForm = { name: "Ana Pop", phone: "+373 69 111 222", email: "ana@x.md", method: "courier_moldova", city: "Bălți", address: "Mare 1", note: "", acceptTerms: true };
const line = (over: Partial<CartLine> = {}): CartLine => ({
  id: "l1",
  slug: "cana",
  title: "Cană",
  optionsText: "",
  image: null,
  quote: { kind: "mug", productId: "m1", quantity: 2 },
  files: [{ fileKey: "uploads/1762250000000-abcdefgh-a.png", fileName: "a.png" }],
  lastTotal: 100,
  addedAt: 1,
  ...over,
}) as CartLine;
const design = (approvedAt: string, preview = "data:image/png;base64,AA") => ({
  editor: "thermos" as const,
  layout: { templateId: "studio:band-name", text: "Ana", fontFamily: "Lobster", textColor: "#14213d", backgroundColor: "transparent", photoUrls: [], photoSettings: [] },
  preview,
  studio: { approvedAt, checks: ["text"], docId: "d1", preview, v: 1 },
});
const thermos = { kind: "uv", source: "stock", variantId: "v1", quantity: 1, zones: [{ id: "main", placement: "front", whiteLayers: 1 }] };
const content = (f: Partial<CheckoutForm> = {}, lines = [line()], promo: string | null = null) => checkoutContent({ ...form, ...f }, lines, promo);

describe("one submit id per checkout", () => {
  it("the same checkout keeps its id, also after a reload and in another tab; placed = forgotten", async () => {
    const id = await submitIdFor(content(), null);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await submitIdFor(content(), null)).toBe(id);
    await reload();
    const reloaded = parseCart(serializeCart([line()]));
    expect(await submitIdFor(content({}, reloaded), null)).toBe(id);
    forgetSubmitId();
    expect(await sentSubmitId(content())).toBeNull();
    expect(await submitIdFor(content(), null)).not.toBe(id);
  });

  it("anything the buyer orders differently is another order", async () => {
    const first = await submitIdFor(content(), null);
    const others = [
      content({ phone: "+373 69 111 223" }),
      content({ email: "" }),
      content({ name: "Ana Popa" }),
      content({ city: "Orhei" }),
      content({ address: "Mare 2" }),
      content({ note: "sus" }),
      content({ method: "pickup" }),
      content({}, [line()], "VARA10"),
      content({}, [line({ quote: { kind: "mug", productId: "m1", quantity: 3 } as never })]),
      content({}, [line({ files: [{ fileKey: "uploads/1762250000001-abcdefgh-a.png", fileName: "a.png" }] })]),
      content({}, [line({ note: "x" })]),
      // Bought again after success, or «Repetă comanda»: the same product on a new line.
      content({}, [line({ id: "l2" })]),
      content({}, [line(), line({ id: "l2" })]),
    ];
    expect(new Set([content(), ...others]).size).toBe(others.length + 1);
    for (const o of others) expect(await sentSubmitId(o)).toBeNull();
    expect(await sentSubmitId(content())).toBe(first);
    // Sent, changed and sent, changed back: each version keeps its own id, the last five are known.
    const ids = [first];
    for (const o of others.slice(0, 4)) ids.push(await submitIdFor(o, null));
    expect(new Set(ids).size).toBe(5);
    await reload();
    for (const [i, o] of [content(), ...others.slice(0, 4)].entries()) expect(await submitIdFor(o, null)).toBe(ids[i]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.advanceTimersByTime(1000);
    await submitIdFor(others[5]!, null);
    const known = await Promise.all([content(), ...others.slice(0, 4)].map((o) => sentSubmitId(o)));
    expect(known.filter(Boolean)).toHaveLength(4);
    forgetSubmitId();
    expect(await sentSubmitId(others[5]!)).toBeNull();
  });

  it("a design approved again is another order; the page language, names and thumbnails are not", () => {
    const at = (s: string, p?: string) => content({}, [line({ quote: thermos as never, design: design(s, p) as never })]);
    expect(at("2026-12-14T10:00:00Z")).not.toBe(at("2026-12-14T10:05:00Z"));
    expect(at("2026-12-14T10:00:00Z", "data:image/png;base64,BB")).toBe(at("2026-12-14T10:00:00Z"));
    expect(content({}, [line({ title: "Кружка", optionsText: "белая" })])).toBe(content());
  });

  it("keeps no personal data, gives the promo back, and expires after a day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const promo = { code: "VARA10", type: "percent", discount: 10 };
    const id = await submitIdFor(content({}, [line()], "VARA10"), promo);
    const kept = [...store.values()].join();
    for (const secret of ["Ana", "111", "x.md", "Mare", "Bălți"].filter((x) => !/^\d+$/.test(x))) expect(kept).not.toContain(secret);
    const withCode = (cart = [line()], f = {}) => (code: string) => content(f, cart, code);
    expect(await sentPromo(withCode())).toEqual(promo);
    // Another cart, another buyer: not theirs.
    expect(await sentPromo(withCode([line({ id: "l2" })]))).toBeNull();
    expect(await sentPromo(withCode([line()], { phone: "+373 69 999 999" }))).toBeNull();
    vi.advanceTimersByTime(23 * 3_600_000);
    expect(await sentSubmitId(content({}, [line()], "VARA10"))).toBe(id);
    vi.advanceTimersByTime(2 * 3_600_000);
    expect(await sentSubmitId(content({}, [line()], "VARA10"))).toBeNull();
    expect(await sentPromo(withCode())).toBeNull();
  });

  it("the promo removed, or «Nu sunt eu»: it does not come back, the order is still found", async () => {
    const code = { code: "VARA10", type: "percent", discount: 10 };
    const sent = content({}, [line()], "VARA10");
    const id = await submitIdFor(sent, code);
    forgetSentPromo();
    await reload();
    expect(await sentPromo((c) => content({}, [line()], c))).toBeNull();
    // Typed in again: the same checkout, and from here it is remembered again.
    expect(await submitIdFor(sent, code)).toBe(id);
    expect(await sentPromo((c) => content({}, [line()], c))).toEqual(code);
  });

  it("sent and unanswered may be placed; refused is not, until it is sent again — the id stays the same", async () => {
    expect(await mayBePlaced(content())).toBe(false);
    const id = await submitIdFor(content(), null);
    await reload();
    expect(await mayBePlaced(content())).toBe(true);
    expect(await mayBePlaced(content({ name: "Ion" }))).toBe(false);
    markRefused(id);
    await reload();
    expect(await mayBePlaced(content())).toBe(false);
    expect(await submitIdFor(content(), null)).toBe(id);
    expect(await mayBePlaced(content())).toBe(true);
  });

  it("a pillow: cover, sides and both files are part of it; «Repetă comanda» is another line", () => {
    const pillow = (q: object = {}, files = ["f", "b"], over: Partial<CartLine> = {}) =>
      content({}, [line({ quote: { kind: "sublimation", variantId: "linen", quantity: 1, sides: 2, ...q } as never, files: files.map((k, i) => ({ fileKey: `uploads/1762250000000-abcdefgh-${k}.png`, fileName: `${k}.png`, zone: i ? "back" : "front" })), ...over })]);
    const all = [pillow(), pillow({ variantId: "satin" }), pillow({ quantity: 2 }), pillow({ sides: undefined }, ["f"]), pillow({}, ["f", "c"]), pillow({}, ["b", "f"]), pillow({}, ["f", "b"], { id: "repeat" })];
    expect(new Set(all).size).toBe(all.length);
    expect(pillow()).toBe(all[0]);
  });

  it("phone and e-mail count as the server saves them", () => {
    for (const phone of ["069111222", "69 111 222", "+37369111222", "00373 69111222"]) expect(content({ phone }), phone).toBe(content());
    expect(content({ email: " ANA@x.md " })).toBe(content());
  });

  it("broken or blocked storage: the id is known on this page only", async () => {
    store.set("anvi_shop_checkout_submit_v1", "{oops");
    expect(await sentSubmitId(content())).toBeNull();
    vi.stubGlobal("window", { get localStorage(): never { throw new Error("blocked"); } });
    const id = await submitIdFor(content(), null);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    // The retry on this very page still finds it.
    expect(await submitIdFor(content(), null)).toBe(id);
    forgetSubmitId();
    expect(await submitIdFor(content(), null)).not.toBe(id);
  });
});

describe("checkout answers", () => {
  it("lost: no JSON of ours; a refusal keeps its own reason", () => {
    for (const status of [201, 500, 502, 503, 504]) expect(checkoutOutcome(status, null)).toEqual({ kind: "lost" });
    expect(checkoutOutcome(503, { error: "payment_unavailable" }).kind).toBe("payment_unavailable");
    expect(checkoutOutcome(500, { error: "checkout_failed" }).kind).toBe("server");
    expect(checkoutOutcome(429, null).kind).toBe("rate_limited");
    expect(checkoutOutcome(409, { error: "submit_conflict" }).kind).toBe("conflict");
  });
});
