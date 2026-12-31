import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

vi.mock("server-only", () => ({}));

const db = vi.hoisted(() => ({ file: { findUnique: vi.fn() } }));
const getSessionUser = vi.hoisted(() => vi.fn());
const readOrderFileBuffer = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ getSessionUser }));
vi.mock("@/lib/largeFormat/readOrderFileBuffer", () => ({ readOrderFileBuffer }));

import { GET } from "./route";

const get = (query = "", id = "f1") =>
  GET(new NextRequest(`http://localhost/api/download/${id}/clean${query}`), { params: Promise.resolve({ fileId: id }) });

/** 60×40 dots at 200 dpi: solid left half, haze on the right. */
function hazy(): Promise<Buffer> {
  const rgba = Buffer.alloc(60 * 40 * 4);
  for (let i = 0; i < 60 * 40; i++) rgba.set([10, 20, 30, i % 60 < 30 ? 255 : 7], i * 4);
  return sharp(rgba, { raw: { width: 60, height: 40, channels: 4 } }).withMetadata({ density: 200 }).png().toBuffer();
}

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue({ id: "u", role: "workshop" });
  db.file.findUnique.mockReset().mockResolvedValue({ fileName: "Логотип.png", fileUrl: "uploads/a.png" });
  readOrderFileBuffer.mockReset().mockImplementation(hazy);
});

describe("GET /api/download/[fileId]/clean", () => {
  it("401 without a staff session, before the file is looked up", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(db.file.findUnique).not.toHaveBeenCalled();
    expect(readOrderFileBuffer).not.toHaveBeenCalled();
  });

  it("404 for an unknown file, 400 for an unknown strength", async () => {
    expect((await get("?strength=max")).status).toBe(400);
    db.file.findUnique.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });

  it("never fetches a link to another site, nor files without transparency", async () => {
    db.file.findUnique.mockResolvedValue({ fileName: "a.png", fileUrl: "https://example.com/a.png" });
    expect((await get()).status).toBe(422);
    db.file.findUnique.mockResolvedValue({ fileName: "a.jpg", fileUrl: "uploads/a.jpg" });
    expect((await get()).status).toBe(422);
    expect(readOrderFileBuffer).not.toHaveBeenCalled();
  });

  it("gives a clean PNG of the same pixels and dpi", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Content-Disposition")).toContain(encodeURIComponent("Логотип_print.png"));
    const png = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(png).metadata();
    expect([meta.width, meta.height, meta.density]).toEqual([60, 40, 200]);
    const data = await sharp(png).raw().toBuffer();
    expect([...data.subarray(0, 4)]).toEqual([10, 20, 30, 255]);
    expect(data[59 * 4 + 3]).toBe(0);
  });

  it("does not invent a dpi for a file without one", async () => {
    readOrderFileBuffer.mockImplementation(async () => {
      const b = await hazy();
      const at = b.indexOf("pHYs", 0, "latin1") - 4;
      return Buffer.concat([b.subarray(0, at), b.subarray(at + 21)]);
    });
    const { parsePngHead } = await import("@/lib/files/localFileMeta");
    const res = await get();
    expect(parsePngHead(new Uint8Array(await res.arrayBuffer()))?.dpi).toBeNull();
  });

  it("compare: both pictures and what was found", async () => {
    const body = await (await get("?view=compare&strength=strong")).json();
    expect(body.report).toEqual({ semiTransparent: true, haze: true, ghosts: false, soft: false, faint: false });
    expect(body.before).toMatch(/^data:image\/webp;base64,/);
    expect(body.after).toMatch(/^data:image\/webp;base64,/);
  });

  it("502 when the storage has no file, 422 for broken bytes", async () => {
    readOrderFileBuffer.mockResolvedValue(null);
    expect((await get()).status).toBe(502);
    readOrderFileBuffer.mockResolvedValue(Buffer.from("not a picture"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await get()).status).toBe(422);
    quiet.mockRestore();
  });
});
