import { describe, expect, it } from "vitest";
import { createImageElement, createTextElement } from "./defaults";
import {
  DESIGN_PHOTO_PREFIX,
  designPhotoKeyFor,
  expiringDesignPhotoKeys,
  isDesignPhotoKey,
  isExpiringUploadKey,
  rewriteDesignPhotoKeys,
} from "./designPhotos";
import { emptyDesignDoc, type DesignDoc } from "./doc";
import { isDesignRenderKey, supersededDesignRenderKeys } from "./renderCleanup";

const canvas = { width: 1000, height: 800 };
const up1 = "uploads/1765000000000-abcdefgh-photo.jpg";
const up2 = "uploads/1765000000001-ijklmnop-logo.png";

function docWith(...keys: Array<[string, "upload" | "asset"]>): DesignDoc {
  return {
    ...emptyDesignDoc(),
    elements: [
      createTextElement(canvas, { text: "Hi" }),
      ...keys.map(([k, kind]) => createImageElement(canvas, k, kind)),
    ],
  };
}

describe("design photo keys", () => {
  it("maps an uploads/ key to a permanent designs/photos/ key, deterministically", () => {
    expect(designPhotoKeyFor(up1)).toBe("designs/photos/1765000000000-abcdefgh-photo.jpg");
    expect(designPhotoKeyFor(`/${up1}`)).toBe(designPhotoKeyFor(up1));
    expect(isDesignPhotoKey(designPhotoKeyFor(up1))).toBe(true);
    expect(designPhotoKeyFor(up1).startsWith(DESIGN_PHOTO_PREFIX)).toBe(true);
    expect(() => designPhotoKeyFor("library/common/x.png")).toThrow();
    expect(() => designPhotoKeyFor("uploads/")).toThrow();
  });

  it("only uploads/ keys are expiring", () => {
    expect(isExpiringUploadKey(up1)).toBe(true);
    for (const k of ["designs/photos/1-a-x.jpg", "catalog/design-assets/a.png", "library/common/a.png", "layouts/a.pdf", "", null]) {
      expect(isExpiringUploadKey(k)).toBe(false);
    }
  });

  it("lists distinct uploads/ image keys and ignores assets, text and permanent keys", () => {
    const doc = docWith([up1, "upload"], ["catalog/design-assets/star.png", "asset"], [up1, "upload"], [up2, "upload"], [designPhotoKeyFor(up1), "upload"]);
    expect(expiringDesignPhotoKeys(doc)).toEqual([up1, up2]);
    expect(expiringDesignPhotoKeys(emptyDesignDoc())).toEqual([]);
  });

  it("tolerates malformed stored documents", () => {
    expect(expiringDesignPhotoKeys(null)).toEqual([]);
    expect(expiringDesignPhotoKeys({} as never)).toEqual([]);
    expect(expiringDesignPhotoKeys({ elements: "x" } as never)).toEqual([]);
    expect(expiringDesignPhotoKeys({ elements: [null, { kind: "image" }] } as never)).toEqual([]);
  });

  it("rewrites only the moved keys and keeps everything else", () => {
    const doc = docWith([up1, "upload"], [up2, "upload"], ["catalog/design-assets/star.png", "asset"]);
    const moved = new Map([[up1, designPhotoKeyFor(up1)]]);
    const next = rewriteDesignPhotoKeys(doc, moved);
    expect(next).not.toBe(doc);
    const keys = next.elements.filter((e) => e.kind === "image").map((e) => (e as { fileKey: string }).fileKey);
    // up2 is missing from storage (not in the map): it keeps its old key.
    expect(keys).toEqual([designPhotoKeyFor(up1), up2, "catalog/design-assets/star.png"]);
    expect(next.elements[0]).toBe(doc.elements[0]);
    // The input is not mutated.
    expect((doc.elements[1] as { fileKey: string }).fileKey).toBe(up1);
  });

  it("returns the same document when nothing moves", () => {
    const doc = docWith([up1, "upload"]);
    expect(rewriteDesignPhotoKeys(doc, new Map())).toBe(doc);
    expect(rewriteDesignPhotoKeys(doc, new Map([[up2, designPhotoKeyFor(up2)]]))).toBe(doc);
  });

  it("the render cleanup never treats a design photo as a render", () => {
    const photo = designPhotoKeyFor(up1);
    expect(isDesignRenderKey(photo)).toBe(false);
    expect(isDesignRenderKey("designs/1765-abcdefgh-render.png")).toBe(true);
    expect(supersededDesignRenderKeys({ renderKey: photo, thumbKey: null }, { renderKey: "designs/new.png" })).toEqual([]);
  });
});
