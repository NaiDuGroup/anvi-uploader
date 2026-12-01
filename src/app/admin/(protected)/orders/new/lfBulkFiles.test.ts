import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import {
  expandLfBulkSelection,
  isLfBulkArtworkName,
  LF_BULK_MAX_FILES,
  lfBulkErrorText,
  naturalCompare,
  runUploadPool,
} from "./lfBulkFiles";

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

  it("refuses .7z with the explanation", async () => {
    const res = await expandLfBulkSelection([f("a.png"), f("pack.7z", "application/x-7z-compressed")]);
    expect(res).toEqual({ ok: false, code: "sevenZip" });
    expect(lfBulkErrorText("sevenZip", ru.admin.newOrderPage.lfBulk)).toBe("Архив .7z не поддерживается — загрузите .zip или выберите файлы");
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
