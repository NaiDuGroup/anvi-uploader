import { afterEach, describe, expect, it, vi } from "vitest";
import { submitIdSchema } from "@/lib/validations";
import { SubmitIds, contentSignature, newSubmitId } from "./submitIds";

afterEach(() => vi.unstubAllGlobals());

const file = () => new File(["abc"], "a.pdf", { type: "application/pdf", lastModified: 1 });

describe("submit ids", () => {
  it("the same content keeps its id, built anew for every try", () => {
    const ids = new SubmitIds();
    const f = file();
    const order = (copies = 1) => ({ phone: "069000111", notes: "", files: [{ file: f, copies }] });
    const first = ids.for(order());
    expect(ids.for(order())).toBe(first);
    expect(submitIdSchema.safeParse(first).success).toBe(true);
  });

  it("any change is another order; going back to the first content finds its order again", () => {
    const ids = new SubmitIds();
    const f = file();
    const base = { phone: "069000111", notes: "", copies: 1, color: "bw", file: f as File, design: { text: "Ana", photoUrls: ["blob:1"] } };
    const first = ids.for(base);
    const others = [
      { ...base, phone: "069000112" },
      { ...base, notes: "срочно" },
      { ...base, copies: 2 },
      { ...base, color: "color" },
      { ...base, design: { text: "Ion", photoUrls: ["blob:1"] } },
      { ...base, design: { text: "Ana", photoUrls: ["blob:2"] } },
      // Another file that looks the same: never taken for the first one.
      { ...base, file: file() },
    ].map((o) => ids.for(o));
    expect(new Set([first, ...others]).size).toBe(8);
    expect(ids.for({ ...base })).toBe(first);
  });

  it("a placed order ends it: the same content once more is a new order", () => {
    const ids = new SubmitIds();
    const first = ids.for({ a: 1 });
    ids.clear();
    expect(ids.for({ a: 1 })).not.toBe(first);
  });

  it("nothing of a file but its number is in the signature", () => {
    expect(contentSignature({ f: file() })).toMatch(/^\{"f":\{"file":\d+\}\}$/);
  });

  it("makes a version 4 id without crypto.randomUUID (old browser, plain http)", () => {
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: (b: Uint8Array) => real.getRandomValues(b) });
    const made = Array.from({ length: 50 }, () => newSubmitId());
    expect(new Set(made).size).toBe(50);
    for (const id of made) expect(submitIdSchema.safeParse(id).success, id).toBe(true);
  });

  it("the server takes random ids only", () => {
    for (const bad of ["", "1", "00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff", "018f3b1e-0000-7000-8000-000000000000"]) expect(submitIdSchema.safeParse(bad).success, bad).toBe(false);
  });
});
