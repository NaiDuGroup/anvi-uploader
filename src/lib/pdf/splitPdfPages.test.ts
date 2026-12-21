import { PDFDocument, PDFName, degrees, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { splitPageName, splitPdfPages } from "./splitPdfPages";

async function pdf(pages: number, each?: (page: ReturnType<PDFDocument["addPage"]>, i: number) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([600 + i, 850]);
    page.drawRectangle({ x: 10, y: 10, width: 50, height: 50, color: rgb(1, 0, 0) });
    each?.(page, i);
  }
  return doc.save();
}

describe("splitPdfPages", () => {
  it("one file per page, in order, boxes and rotation kept", async () => {
    const res = await splitPdfPages(
      await pdf(13, (p, i) => {
        p.setTrimBox(6, 6, 588, 838);
        p.setBleedBox(1, 1, 598, 848);
        if (i === 2) p.setRotation(degrees(90));
      }),
      300,
    );
    if (res.kind !== "pages") throw new Error(res.kind);
    expect(res.pages).toHaveLength(13);
    for (const [i, bytes] of res.pages.entries()) {
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      expect(page.getWidth()).toBe(600 + i);
      expect(page.getRotation().angle).toBe(i === 2 ? 90 : 0);
      expect(page.getTrimBox()).toEqual({ x: 6, y: 6, width: 588, height: 838 });
      expect(page.getBleedBox()).toEqual({ x: 1, y: 1, width: 598, height: 848 });
    }
  });

  it("one page stays as it is; too many, locked and broken files are named, never cut to page 1", async () => {
    expect(await splitPdfPages(await pdf(1), 300)).toEqual({ kind: "single" });
    expect(await splitPdfPages(await pdf(5), 4)).toEqual({ kind: "tooMany", pageCount: 5 });
    expect(await splitPdfPages(new TextEncoder().encode("not a pdf"), 300)).toEqual({ kind: "unreadable" });
    const locked = async (n: number) => {
      const doc = await PDFDocument.load(await pdf(n));
      doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: PDFName.of("Standard"), V: 1, R: 2 });
      return doc.save({ useObjectStreams: false });
    };
    expect(await splitPdfPages(await locked(3), 300)).toEqual({ kind: "locked" });
    expect(await splitPdfPages(await locked(1), 300)).toEqual({ kind: "single" });
  });

  it("page names sort in page order", () => {
    expect(splitPageName("Calendar cats.pdf", 1, 13)).toBe("Calendar cats - 01.pdf");
    expect(splitPageName("a.PDF", 7, 120)).toBe("a - 007.pdf");
    expect(splitPageName("a.pdf", 2, 2)).toBe("a - 2.pdf");
  });
});
