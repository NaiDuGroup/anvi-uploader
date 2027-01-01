import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { expect, it, vi } from "vitest";
import { tiff } from "@/lib/photoCrop/tiffTestKit";
import type { WalkInPrintFile } from "@/lib/walkIn/printPrice";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/shop/shopFiles", () => ({ readShopFileIfSmall: vi.fn() }));
const { withCountedPages } = await import("./walkInPrintPages");

const pdf = async (pages: number) => {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage();
  return { bytes: await d.save() };
};
const file = (fileName: string, more: Partial<WalkInPrintFile> = {}) => ({ fileName, fileUrl: `uploads/1700000000000-abcdefgh-${fileName}`, copies: 1, color: "bw" as const, paperType: "A4", print: { kind: "doc" as const, sides: "one" as const }, ...more });

it("the pages are the file's own; a PDF that cannot be read has none", async () => {
  const read = vi.fn(async (key: string) => (key.endsWith("long.pdf") ? await pdf(7) : key.endsWith("broken.pdf") ? { bytes: new Uint8Array([1, 2]) } : key.endsWith("big.pdf") ? { tooBig: true as const } : null));
  const out = await withCountedPages([file("long.pdf", { pageCount: 1 }), file("broken.pdf", { pageCount: 1 }), file("big.pdf", { pageCount: 1 }), file("gone.pdf", { pageCount: 1 })], read);
  expect(out.map((f) => f.pageCount)).toEqual([7, undefined, undefined, undefined]);
});

it("a PDF that asks for a password has no pages, one with the owner's restrictions only keeps them", async () => {
  const read = async (key: string) => ({ bytes: new Uint8Array(readFileSync(path.resolve(__dirname, "../../../tests/fixtures/pdf", key.split("-abcdefgh-")[1]!))) });
  const names = ["password-40.pdf", "password-128.pdf", "owner-only-40.pdf", "owner-only-128.pdf"];
  const out = await withCountedPages(names.map((n) => file(n, { pageCount: 2 })), read);
  expect(out.map((f) => f.pageCount)).toEqual([undefined, undefined, 2, 2]);
});

it("reads only what would get a price", async () => {
  const read = vi.fn();
  await withCountedPages([file("a.jpg"), file("a.docx"), file("a.pdf"), file("a5.pdf", { pageCount: 2, paperType: "A5" })], read);
  expect(read).not.toHaveBeenCalled();
});

it("a TIFF is counted too; the stored key tells a PDF named as a picture", async () => {
  const read = vi.fn(async (key: string) => (key.endsWith(".tif") ? { bytes: tiff([0, 0, 0]) } : key.endsWith("bad.tiff") ? { bytes: new Uint8Array(8) } : await pdf(100)));
  const out = await withCountedPages(
    [
      file("scan.tif", { pageCount: 1 }),
      file("bad.tiff", { pageCount: 1 }),
      file("photo.tif", { pageCount: 1, paperType: "other:10x15", print: { kind: "photo", size: "10x15", finish: "glossy" } }),
      { ...file("scan.jpg", { pageCount: 1 }), fileUrl: "uploads/1700000000000-abcdefgh-scan.pdf" },
    ],
    read,
  );
  expect(out.map((f) => f.pageCount)).toEqual([3, undefined, 3, 100]);
});
