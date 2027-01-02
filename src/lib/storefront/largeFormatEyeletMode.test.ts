import { describe, expect, it } from "vitest";
import { shopLfInitialEyeletMode } from "./largeFormat";

describe("shopLfInitialEyeletMode", () => {
  it("a new banner starts with eyelets by spacing, other products without", () => {
    expect(shopLfInitialEyeletMode("banner", null)).toBe("spacing");
    expect(shopLfInitialEyeletMode("canvas", null)).toBe("none");
  });

  it("a cart banner saved without eyelets reopens without them", () => {
    expect(shopLfInitialEyeletMode("banner", {})).toBe("none");
    expect(shopLfInitialEyeletMode("banner", { finishing: { hem: true } })).toBe("none");
  });

  it("a cart banner with eyelets keeps its choice", () => {
    expect(shopLfInitialEyeletMode("banner", { finishing: { eyelets: { mode: "corners" } } })).toBe("corners");
    expect(shopLfInitialEyeletMode("banner", { finishing: { eyelets: { mode: "spacing", spacingCm: 30 } } })).toBe("spacing");
  });
});
