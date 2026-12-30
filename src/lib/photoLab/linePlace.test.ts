import { describe, expect, it } from "vitest";
import { deriveWorkshopOrderStatus } from "@/lib/orderStatusFromLines";
import { canStartWork, defaultLinePlace, labLineState, labPartOf, waitsForLab, type LabPartLine } from "./linePlace";

const photo = (paper: string, magnet = false) => ({
  productType: "paper_print",
  shopLineData: { kind: "print", quote: { kind: "print", mode: "photo", items: [{ size: "10x15", finish: "glossy", copies: 1, ...(magnet ? { magnet: true } : {}) }] } },
  files: [{ paperType: paper }],
});

describe("defaultLinePlace", () => {
  it("photos and photo magnets → lab", () => {
    expect(defaultLinePlace(photo("other:10x15"))).toBe("lab");
    expect(defaultLinePlace(photo("other:10x15", true))).toBe("lab");
  });
  it("documents, photos without a record, photos next to a document, products → workshop", () => {
    expect(defaultLinePlace(photo("A4"))).toBe("workshop");
    expect(defaultLinePlace({ ...photo("other:10x15"), files: [{ paperType: "other:10x15" }, { paperType: "A4" }] })).toBe("workshop");
    expect(defaultLinePlace({ ...photo("other:10x15"), shopLineData: null })).toBe("workshop");
    expect(defaultLinePlace({ productType: "mug", files: [] })).toBe("workshop");
  });
});

/** Every state a line can be in, per place. */
const WORKSHOP = ["WAITING", "NEEDS_LAYOUT", "PRINTING", "DONE"].map((productionStatus): LabPartLine => ({ workPlace: "workshop", productionStatus }));
const LAB: LabPartLine[] = [
  { workPlace: "lab", productionStatus: "WAITING", labStatus: null },
  { workPlace: "lab", productionStatus: "WAITING", labStatus: "QUEUED" },
  { workPlace: "lab", productionStatus: "WAITING", labStatus: "QUEUED", labError: { blocks: [] } },
  { workPlace: "lab", productionStatus: "PRINTING", labStatus: "QUEUED", labShipmentId: "s" },
  { workPlace: "lab", productionStatus: "PRINTING", labStatus: "SENT", labShipmentId: "s" },
  { workPlace: "lab", productionStatus: "DONE", labStatus: "RECEIVED", labShipmentId: "s" },
];
const STUDIO: LabPartLine[] = ["WAITING", "DONE"].map((productionStatus) => ({ workPlace: "studio", productionStatus }));

describe("order status of mixed orders", () => {
  it("is WORKSHOP_READY in exactly the combinations where every line is done", () => {
    let combos = 0;
    for (const w of WORKSHOP) for (const w2 of [null, ...WORKSHOP]) for (const l of LAB) for (const l2 of [null, ...LAB]) for (const s of [null, ...STUDIO]) {
      const lines = [w, w2, l, l2, s].filter((x): x is LabPartLine => x !== null);
      const status = deriveWorkshopOrderStatus(lines as { productionStatus: string }[]);
      expect(status === "WORKSHOP_READY", JSON.stringify(lines)).toBe(lines.every((x) => x.productionStatus === "DONE"));
      combos += 1;
    }
    expect(combos).toBe(4 * 5 * 6 * 7 * 3);
  });
  it("photos do not start the workshop's part", () => {
    expect(deriveWorkshopOrderStatus([WORKSHOP[0], LAB[5]] as { productionStatus: string }[])).toBe("SENT_TO_WORKSHOP");
  });
  it("without workshop lines there is no workshop status", () => {
    expect(deriveWorkshopOrderStatus([LAB[5]] as { productionStatus: string }[])).toBeNull();
  });
  it("an old order (no places) is derived as before", () => {
    expect(deriveWorkshopOrderStatus([{ productionStatus: "DONE" }, { productionStatus: "DONE" }])).toBe("WORKSHOP_READY");
    expect(deriveWorkshopOrderStatus([{ productionStatus: "DONE" }, { productionStatus: "WAITING" }])).toBe("WORKSHOP_PRINTING");
  });
});

describe("«Ждём лабораторию»", () => {
  const order = (status: string, ...orderLines: LabPartLine[]) => ({ status, orderLines });
  it("workshop done, photos out", () => {
    expect(waitsForLab(order("WORKSHOP_PRINTING", WORKSHOP[3]!, LAB[4]!))).toBe(true);
    expect(waitsForLab(order("WORKSHOP_PRINTING", WORKSHOP[3]!, LAB[0]!))).toBe(true);
  });
  it("not while the workshop or the studio still works, nor when all is back", () => {
    expect(waitsForLab(order("WORKSHOP_PRINTING", WORKSHOP[2]!, LAB[4]!))).toBe(false);
    expect(waitsForLab(order("WORKSHOP_PRINTING", WORKSHOP[3]!, STUDIO[0]!, LAB[4]!))).toBe(false);
    expect(waitsForLab(order("WORKSHOP_READY", WORKSHOP[3]!, LAB[5]!))).toBe(false);
  });
  it("photos only: once they have left", () => {
    expect(waitsForLab(order("IN_PROGRESS", LAB[1]!))).toBe(false);
    expect(waitsForLab(order("IN_PROGRESS", LAB[4]!))).toBe(true);
    expect(waitsForLab(order("ISSUE", LAB[4]!))).toBe(false);
  });
});

describe("lab part of an order", () => {
  it("names every state", () => {
    expect(LAB.map(labLineState)).toEqual(["not_handed", "queued", "problem", "sending", "at_lab", "received"]);
  });
  it("the least advanced line speaks; photos out and the latest date are counted", () => {
    const at = (readyAt: string, copies: number): LabPartLine => ({ ...LAB[4]!, labShipment: { readyAt }, files: [{ copies }] });
    expect(labPartOf([at("2027-01-04T10:00:00Z", 3), at("2027-01-05T10:00:00Z", 4), { ...LAB[5]!, files: [{ copies: 9 }] }])).toEqual({
      state: "at_lab",
      photos: 7,
      readyAt: "2027-01-05T10:00:00Z",
    });
    expect(labPartOf([LAB[4]!, LAB[2]!])?.state).toBe("problem");
    expect(labPartOf([WORKSHOP[0]!])).toBeNull();
  });
});

describe("canStartWork", () => {
  it("new orders, and orders in work with photos never handed over", () => {
    expect(canStartWork({ status: "NEW", orderLines: [LAB[0]!] })).toBe(true);
    expect(canStartWork({ status: "IN_PROGRESS", orderLines: [LAB[1]!] })).toBe(false);
    expect(canStartWork({ status: "WORKSHOP_PRINTING", orderLines: [WORKSHOP[2]!, LAB[0]!] })).toBe(true);
    expect(canStartWork({ status: "WORKSHOP_PRINTING", orderLines: [WORKSHOP[2]!, LAB[4]!] })).toBe(false);
    expect(canStartWork({ status: "DELIVERED", orderLines: [LAB[0]!] })).toBe(false);
  });
});
