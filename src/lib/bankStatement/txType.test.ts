import { describe, expect, it } from "vitest";
import { effectiveTxTypeCode, inferTxTypeCode, isTransferRow, TRANSFER_TX_TYPE } from "./txType";

const MAIB = "1002600003778";
const OWN = "1023600000396";
const FIRM = "1004600016671";

describe("maib TD for rows without one (API import)", () => {
  it("a firm or person other than maib and us is a transfer", () => {
    expect(inferTxTypeCode({ counterpartyIdno: FIRM })).toBe(TRANSFER_TX_TYPE);
    expect(inferTxTypeCode({ counterpartyIdno: ` ${FIRM} ` })).toBe("1");
    expect(inferTxTypeCode({ counterpartyIdno: "0971903893715" })).toBe("1");
  });

  it("maib, our IDNO (constant or profile) and no IDNO stay unknown", () => {
    expect(inferTxTypeCode({ counterpartyIdno: MAIB })).toBeNull();
    expect(inferTxTypeCode({ counterpartyIdno: OWN })).toBeNull();
    expect(inferTxTypeCode({ counterpartyIdno: FIRM }, FIRM)).toBeNull();
    expect(inferTxTypeCode({ counterpartyIdno: null })).toBeNull();
    expect(inferTxTypeCode({ counterpartyIdno: "  " })).toBeNull();
  });

  it("a stored TD always wins", () => {
    expect(effectiveTxTypeCode({ txTypeCode: "6", counterpartyIdno: FIRM })).toBe("6");
    expect(effectiveTxTypeCode({ txTypeCode: "1", counterpartyIdno: MAIB })).toBe("1");
    expect(effectiveTxTypeCode({ txTypeCode: "", counterpartyIdno: FIRM })).toBe("1");
    expect(isTransferRow({ txTypeCode: "6", counterpartyIdno: FIRM })).toBe(false);
    expect(isTransferRow({ txTypeCode: null, counterpartyIdno: FIRM })).toBe(true);
    expect(isTransferRow({ txTypeCode: null, counterpartyIdno: MAIB })).toBe(false);
  });
});
