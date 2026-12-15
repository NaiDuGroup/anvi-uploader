import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const store = new Map<string, Buffer>();
const files = new Map<string, Buffer>();
vi.mock("./storeRollLayoutPdf", () => ({
  storeLayoutFile: vi.fn(async (bytes: Uint8Array, _name: string, _type: string, opts?: { key?: string }) => {
    store.set(opts!.key!, Buffer.from(bytes));
    return { key: opts!.key! };
  }),
  readStoredLayoutFile: vi.fn(async (key: string) => store.get(key) ?? null),
  storedLayoutFileExists: vi.fn(async (key: string) => store.has(key)),
}));
vi.mock("./readOrderFileBuffer", () => ({
  readOrderFileBuffer: vi.fn(async (url: string) => files.get(url) ?? null),
}));

import { clearCutTraceCache } from "@/lib/cutContour/artwork";
import { ensureCutFramePrint } from "./cutFramePrintServer";
import type { CutFrameServerLine } from "./cutFramePlanServer";
import type { CutFramePlan } from "./lfCutFrames";

beforeEach(() => {
  store.clear();
  clearCutTraceCache();
});

describe("cut frame PRINT cache keeps the file warnings", () => {
  it("a cached PRINT reports the same fallback / stretched files as a fresh one", async () => {
    // Opaque one-colour JPEG on a «traced» line: no shape to trace → fallback; 2:1 art on a 50×50 piece → stretched.
    files.set("u/a.jpg", await sharp({ create: { width: 200, height: 100, channels: 3, background: { r: 30, g: 60, b: 90 } } }).jpeg().toBuffer());
    const line: CutFrameServerLine = {
      id: "l1",
      orderNumber: 7,
      widthMm: 50,
      heightMm: 50,
      cut: { enabled: true, shape: "traced", outline: false },
      files: new Map([["f1", { id: "f1", fileName: "a.jpg", fileUrl: "u/a.jpg" }]]),
    };
    const plan: CutFramePlan = {
      frameWidthMm: 370,
      frameLengthMm: 200,
      keepOutMm: 20,
      gapMm: 3,
      unplacedTileIds: [],
      frames: [
        {
          index: 0,
          lengthMm: 200,
          groups: [],
          fileIds: ["f1"],
          placements: [{ tileId: "t", fileId: "f1", orderLineId: "l1", orderNumber: 7, xMm: 30, yMm: 30, widthMm: 50, heightMm: 50, rotated: false }],
        },
      ],
    };
    const lines = new Map([["l1", line]]);
    const fresh = await ensureCutFramePrint(plan, lines, 0);
    expect(fresh.cached).toBe(false);
    expect(fresh.tracedFallbackFiles).toBe(1);
    expect(fresh.aspectMismatchFiles).toBe(1);
    const again = await ensureCutFramePrint(plan, lines, 0);
    expect(again.cached).toBe(true);
    expect(again.tracedFallbackFiles).toBe(1);
    expect(again.aspectMismatchFiles).toBe(1);
  });
});
