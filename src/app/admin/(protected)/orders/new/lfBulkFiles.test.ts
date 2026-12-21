import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import SevenZip from "7z-wasm";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import {
  expandLfBulkSelection,
  isLfBulkArtworkName,
  LF_BULK_INPUT_ACCEPT,
  LF_BULK_MAX_FILES,
  lfBulkErrorText,
  naturalCompare,
  runUploadPool,
  sevenZipExtractWith,
  STICKER_BULK_INPUT_ACCEPT,
} from "./lfBulkFiles";

type Factory = Parameters<typeof sevenZipExtractWith>[0];
const factory = SevenZip as unknown as Factory;

/** A real .7z built with 7-Zip (WASM) from `path → text` entries. */
async function sevenZipFile(name: string, entries: Record<string, string>, extraArgs: string[] = []): Promise<File> {
  const sz = (await SevenZip({ print: () => {}, printErr: () => {} })) as unknown as {
    FS: { mkdir(p: string): void; writeFile(p: string, d: Uint8Array): void; readFile(p: string): Uint8Array; chdir(p: string): void };
    callMain(args: string[]): void;
  };
  sz.FS.mkdir("/src");
  for (const [p, text] of Object.entries(entries)) {
    const parts = p.split("/");
    for (let i = 1; i < parts.length; i++) {
      try {
        sz.FS.mkdir(`/src/${parts.slice(0, i).join("/")}`);
      } catch {
        // exists
      }
    }
    sz.FS.writeFile(`/src/${p}`, strToU8(text));
  }
  sz.FS.chdir("/src");
  sz.callMain(["a", "-t7z", "/out.7z", ".", "-bd", ...extraArgs]);
  return new File([new Uint8Array(sz.FS.readFile("/out.7z"))], name, { type: "application/x-7z-compressed" });
}
const sevenZipBytes = (b: Uint8Array, ext: "7z" | "rar") => sevenZipExtractWith(factory, b, ext);

/** CRC-32 of a RAR5 header (`fflate` does not export its own). */
function crc32(bytes: readonly number[]): number {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
const vint = (n: number): number[] => {
  const out: number[] = [];
  for (; n > 0x7f; n >>>= 7) out.push((n & 0x7f) | 0x80);
  return [...out, n];
};
const le32 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const rarHeader = (body: number[]): number[] => {
  const sized = [...vint(body.length), ...body];
  return [...le32(crc32(sized)), ...sized];
};

/** A real RAR5 archive of stored files (nothing here can write a .rar, 7-Zip only reads them). */
function rarFile(name: string, entries: Record<string, string>): File {
  const out = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00, ...rarHeader([1, 0, 0])];
  for (const [p, text] of Object.entries(entries)) {
    const data = [...strToU8(text)];
    const n = [...strToU8(p)];
    // File header with a data area: size, attributes, CRC of the data, method «store», Unix.
    const body = [2, 2, ...vint(data.length), 4, ...vint(data.length), ...vint(0o100644), ...le32(crc32(data)), 0, 1, ...vint(n.length), ...n];
    out.push(...rarHeader(body), ...data);
  }
  out.push(...rarHeader([5, 0, 0]));
  return new File([new Uint8Array(out)], name);
}

const f = (name: string, type = "image/png"): File => new File(["x"], name, { type });

function zipFile(name: string, entries: Record<string, string>): File {
  const data: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(entries)) data[k] = strToU8(v);
  return new File([zipSync(data)], name, { type: "application/zip" });
}

describe("naturalCompare", () => {
  it("orders numbers by value, not by character", () => {
    const names = ["sticker10.png", "sticker2.png", "sticker1.png", "Sticker100.png", "sticker20.png"];
    expect([...names].sort(naturalCompare)).toEqual([
      "sticker1.png",
      "sticker2.png",
      "sticker10.png",
      "sticker20.png",
      "Sticker100.png",
    ]);
  });

  it("handles zero-padded and plain numbers together", () => {
    expect(["9.png", "010.png", "1.png"].sort(naturalCompare)).toEqual(["1.png", "9.png", "010.png"]);
  });
});

describe("isLfBulkArtworkName", () => {
  it("takes PNG / JPG / PDF only", () => {
    expect(isLfBulkArtworkName("a.PNG")).toBe(true);
    expect(isLfBulkArtworkName("a.jpeg")).toBe(true);
    expect(isLfBulkArtworkName("dir/a.pdf")).toBe(true);
    expect(isLfBulkArtworkName("a.tif")).toBe(false);
    expect(isLfBulkArtworkName("a")).toBe(false);
  });
});

describe("expandLfBulkSelection", () => {
  it("keeps picked artworks, skips others, sorts naturally", async () => {
    const res = await expandLfBulkSelection([f("10.png"), f("2.jpg", "image/jpeg"), f("notes.txt", "text/plain"), f("1.pdf")]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.map((x) => x.name)).toEqual(["1.pdf", "2.jpg", "10.png"]);
    expect(res.skipped).toBe(1);
  });

  it("unpacks a zip: flattens folders, drops __MACOSX / hidden / non-artwork entries", async () => {
    const zip = zipFile("batch.zip", {
      "stickers/s10.png": "a",
      "stickers/s2.png": "b",
      "stickers/s1.JPG": "c",
      "stickers/readme.txt": "d",
      "__MACOSX/stickers/._s1.JPG": "e",
      "stickers/.DS_Store": "f",
      "stickers/s3.pdf": "g",
    });
    const res = await expandLfBulkSelection([zip]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.map((x) => x.name)).toEqual(["s1.JPG", "s2.png", "s3.pdf", "s10.png"]);
    expect(res.files.map((x) => x.type)).toEqual(["image/jpeg", "image/png", "application/pdf", "image/png"]);
    expect(res.skipped).toBe(1);
    expect(await res.files[1]!.text()).toBe("b");
  });

  it("merges a zip with loose files", async () => {
    const res = await expandLfBulkSelection([f("b3.png"), zipFile("x.zip", { "b1.png": "1", "b2.png": "2" })]);
    expect(res.ok && res.files.map((x) => x.name)).toEqual(["b1.png", "b2.png", "b3.png"]);
  });

  it("keeps the zip entry paths (folders carry the copies) parallel to the files", async () => {
    const zip = zipFile("batch.zip", {
      "10x9cm, 2 buc de fiecare/b.jpg": "b",
      "10x9cm, 1 buc fiecare/a.jpg": "a",
      "10x9cm, 1 buc fiecare/Thumbs.db": "t",
      "desktop.ini": "d",
    });
    const res = await expandLfBulkSelection([zip, f("loose.png")]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.paths).toEqual(["10x9cm, 1 buc fiecare/a.jpg", "10x9cm, 2 buc de fiecare/b.jpg", "loose.png"]);
    expect(res.files.map((x) => x.name)).toEqual(["a.jpg", "b.jpg", "loose.png"]);
    expect(res.skipped).toBe(0);
  });

  it("unpacks a .7z with folders, skipping junk (prod #11669 layout)", async () => {
    const archive = await sevenZipFile("comanda.7z", {
      "10x9cm, 1 buc fiecare, 15 modele/m10.jpg": "10",
      "10x9cm, 1 buc fiecare, 15 modele/m2.jpg": "2",
      "10x9cm, 4 buc fiecare/z.png": "z",
      "10x9cm, 4 buc fiecare/Thumbs.db": "t",
      "__MACOSX/10x9cm, 4 buc fiecare/._z.png": "x",
      ".hidden.png": "h",
      "notes.txt": "n",
      "Desktop.ini": "d",
    });
    const res = await expandLfBulkSelection([archive], { sevenZipBytes, extraImages: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.paths).toEqual([
      "10x9cm, 1 buc fiecare, 15 modele/m2.jpg",
      "10x9cm, 1 buc fiecare, 15 modele/m10.jpg",
      "10x9cm, 4 buc fiecare/z.png",
    ]);
    expect(res.files.map((x) => [x.name, x.type])).toEqual([
      ["m2.jpg", "image/jpeg"],
      ["m10.jpg", "image/jpeg"],
      ["z.png", "image/png"],
    ]);
    expect(await res.files[1]!.text()).toBe("10");
    expect(res.skipped).toBe(1);
  });

  it("unpacks a .rar with its folders and bytes", async () => {
    const archive = rarFile("5,5x8cm, 4 seturi.rar", { "set 2/10.jpg": "ten", "set 2/2.png": "two", "set 1/1.jpg": "one", "note.txt": "n" });
    const res = await expandLfBulkSelection([archive, f("loose.png")], { sevenZipBytes });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.paths).toEqual(["set 1/1.jpg", "set 2/2.png", "set 2/10.jpg", "loose.png"]);
    expect(await Promise.all(res.files.slice(0, 3).map((x) => x.text()))).toEqual(["one", "two", "ten"]);
    expect(res.archives).toEqual(["5,5x8cm, 4 seturi.rar", "5,5x8cm, 4 seturi.rar", "5,5x8cm, 4 seturi.rar", null]);
    expect(res.skipped).toBe(1);
    for (const accept of [LF_BULK_INPUT_ACCEPT, STICKER_BULK_INPUT_ACCEPT]) expect(accept).toContain(".rar");
  });

  it("reports a .7z / .rar it cannot unpack", async () => {
    for (const name of ["pack.7z", "pack.rar"]) {
      const res = await expandLfBulkSelection([new File(["not an archive"], name)], { sevenZipBytes });
      expect(res).toEqual({ ok: false, code: "sevenZip" });
    }
    expect(lfBulkErrorText("sevenZip", ru.admin.newOrderPage.lfBulk)).toContain("повреждён или закрыт паролем");
  });

  it("refuses an archive cut off in the middle instead of taking the files it could read", async () => {
    const whole = new Uint8Array(await rarFile("a.rar", { "1.jpg": "one", "2.jpg": "x".repeat(4000) }).arrayBuffer());
    const cut = new File([whole.slice(0, whole.length - 2000)], "a.rar");
    expect(await expandLfBulkSelection([cut], { sevenZipBytes })).toEqual({ ok: false, code: "sevenZip" });
  });

  it("refuses password-protected archives (contents, names and zip)", async () => {
    const files = { "1.jpg": "one", "2.jpg": "two" };
    for (const args of [["-psecret"], ["-psecret", "-mhe=on"]]) {
      const locked = await sevenZipFile("a.7z", files, args);
      expect(await expandLfBulkSelection([locked], { sevenZipBytes })).toEqual({ ok: false, code: "sevenZip" });
    }
    const zip = zipSync({ "1.jpg": strToU8("one") }, { level: 0 });
    zip[6]! |= 1;
    expect(await expandLfBulkSelection([new File([new Uint8Array(zip)], "a.zip")])).toEqual({ ok: false, code: "badZip" });
  });

  it("sticker picks also take WebP / TIFF; large format does not", async () => {
    const picked = [f("a.webp", "image/webp"), f("b.tif", "image/tiff"), f("c.png")];
    const lf = await expandLfBulkSelection(picked);
    expect(lf.ok && lf.files.map((x) => x.name)).toEqual(["c.png"]);
    const st = await expandLfBulkSelection(picked, { extraImages: true });
    expect(st.ok && st.files.map((x) => x.name)).toEqual(["a.webp", "b.tif", "c.png"]);
    expect(STICKER_BULK_INPUT_ACCEPT).toContain(".7z");
  });

  it("uses the picked folder path of loose files", async () => {
    const a = f("a.png");
    Object.defineProperty(a, "webkitRelativePath", { value: "pack/3 шт/a.png" });
    const res = await expandLfBulkSelection([a]);
    expect(res.ok && res.paths).toEqual(["pack/3 шт/a.png"]);
  });

  it("reports a broken zip and an empty pick", async () => {
    expect(await expandLfBulkSelection([new File(["not a zip"], "bad.zip")])).toEqual({ ok: false, code: "badZip" });
    expect(await expandLfBulkSelection([f("a.txt", "text/plain")])).toEqual({ ok: false, code: "empty" });
  });

  it("caps the number of files", async () => {
    const many = Array.from({ length: LF_BULK_MAX_FILES + 1 }, (_, i) => f(`${i}.png`));
    expect(await expandLfBulkSelection(many)).toEqual({ ok: false, code: "tooMany" });
  });
});

describe("7-Zip in the browser", () => {
  it("public/vendor/7z holds the installed 7z-wasm (run `npm run vendor:7z` after an upgrade)", () => {
    const root = process.cwd();
    for (const name of ["7zz.es6.js", "7zz.wasm"]) {
      const vendored = readFileSync(path.join(root, "public", "vendor", "7z", name));
      const installed = readFileSync(path.join(root, "node_modules", "7z-wasm", name));
      expect(vendored.equals(installed), name).toBe(true);
    }
  });
});

describe("runUploadPool", () => {
  it("keeps order, limits concurrency and reports progress", async () => {
    let inFlight = 0;
    let peak = 0;
    const progress: number[] = [];
    const out = await runUploadPool(
      Array.from({ length: 20 }, (_, i) => i),
      async (n) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 1 + (n % 3)));
        inFlight--;
        return n * 2;
      },
      { concurrency: 4, onDone: (d) => progress.push(d) },
    );
    expect(out).toEqual(Array.from({ length: 20 }, (_, i) => i * 2));
    expect(peak).toBeLessThanOrEqual(4);
    expect(progress).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("retries a flaky item, then gives up after the attempts", async () => {
    const tries = new Map<number, number>();
    const out = await runUploadPool(
      [1, 2, 3],
      async (n) => {
        const t = (tries.get(n) ?? 0) + 1;
        tries.set(n, t);
        if (n === 2 && t < 3) throw new Error("flaky");
        return n;
      },
      { attempts: 3, retryDelayMs: () => 0 },
    );
    expect(out).toEqual([1, 2, 3]);
    expect(tries.get(2)).toBe(3);

    await expect(
      runUploadPool([1, 2], async (n) => {
        if (n === 2) throw new Error("down");
        return n;
      }, { attempts: 2, retryDelayMs: () => 0 }),
    ).rejects.toThrow("down");
  });
});

describe("labels", () => {
  const ruB = ru.admin.newOrderPage.lfBulk;
  it("formats progress and the row label (ru plural)", () => {
    expect(ruB.progress(312, 1000)).toBe("Загружено 312 / 1000");
    expect(ruB.rowLabel(1000)).toBe("Пакет: 1000 файлов");
    expect(ruB.rowLabel(21)).toBe("Пакет: 21 файл");
    expect(ruB.rowLabel(3)).toBe("Пакет: 3 файла");
    expect(ruB.rowLabel(12)).toBe("Пакет: 12 файлов");
  });
  it("ro / en labels and the too-many error", () => {
    expect(en.admin.newOrderPage.lfBulk.rowLabel(1)).toBe("Batch: 1 file");
    expect(ro.admin.newOrderPage.lfBulk.rowLabel(80)).toBe("Pachet: 80 de fișiere");
    expect(lfBulkErrorText("tooMany", en.admin.newOrderPage.lfBulk)).toContain(String(LF_BULK_MAX_FILES));
  });
});
