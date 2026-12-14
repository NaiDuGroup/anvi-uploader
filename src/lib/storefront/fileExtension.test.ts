import { describe, expect, it } from "vitest";
import { withFileExtension } from "./fileExtension";

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 16];
const bytes = (text: string) => [...text].map((c) => c.charCodeAt(0));
const file = (name: string, head: number[], type = "") => new File([new Uint8Array(head)], name, { type });

describe("withFileExtension", () => {
  it.each([
    ["IMG_0001", JPEG, "IMG_0001.jpg", "image/jpeg"],
    ["scan", [0x89, ...bytes("PNG\r\n")], "scan.png", "image/png"],
    ["web", bytes("RIFF0000WEBPVP8 "), "web.webp", "image/webp"],
    ["oferta 12.2026", bytes("%PDF-1.7"), "oferta 12.2026.pdf", "application/pdf"],
    ["foto.final", JPEG, "foto.final.jpg", "image/jpeg"],
  ])("%s gets its extension and type", async (name, head, expected, type) => {
    const out = await withFileExtension(file(name, head));
    expect([out.name, out.type, out.size]).toEqual([expected, type, head.length]);
  });
  it("a named file or an unknown one stays as it is", async () => {
    for (const f of [file("a.JPG", JPEG), file("a.pdf", JPEG), file("a.tif", bytes("II*")), file("logo", bytes("hello"))]) expect(await withFileExtension(f)).toBe(f);
  });
});
