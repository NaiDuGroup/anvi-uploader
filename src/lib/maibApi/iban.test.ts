import { describe, expect, it } from "vitest";
import { compactIban, isValidBic, isValidIbanChecksum, isValidMdIban, mdIbanBankCode, MD_BANKS, resolveBic } from "./iban";

describe("IBAN mod 97", () => {
  it("accepts real Moldovan IBANs (ours + suppliers seen in statements)", () => {
    for (const iban of [
      "MD82AG000000022515244995",
      "MD88FT222450300000565498",
      "MD03PR002251173103001498",
      "MD27MO2224ASV23392727100",
      "MD76VI022511200000520MDL",
      "MD39ML000000022513123155",
      "md82 ag00 0000 0225 1524 4995",
      "IBAN MD82AG000000022515244995",
    ]) {
      expect(isValidIbanChecksum(iban), iban).toBe(true);
      expect(isValidMdIban(iban), iban).toBe(true);
    }
  });

  it("refuses a changed digit, swapped characters and wrong shapes", () => {
    expect(isValidIbanChecksum("MD82AG000000022515244996")).toBe(false);
    expect(isValidIbanChecksum("MD28AG000000022515244995")).toBe(false);
    expect(isValidIbanChecksum("MD82AG00000002251524499")).toBe(false);
    expect(isValidMdIban("MD82AG0000000225152449951")).toBe(false);
    expect(isValidMdIban("")).toBe(false);
    expect(isValidMdIban(null)).toBe(false);
    // A valid foreign IBAN is not a Moldovan one.
    expect(isValidIbanChecksum("DE89370400440532013000")).toBe(true);
    expect(isValidMdIban("DE89370400440532013000")).toBe(false);
  });

  it("bank code = letters 5–6", () => {
    expect(mdIbanBankCode("MD82AG000000022515244995")).toBe("AG");
    expect(compactIban(" md82 ag00 0000 0225 1524 4995 ")).toBe("MD82AG000000022515244995");
    expect(mdIbanBankCode("DE89370400440532013000")).toBeNull();
  });
});

describe("BIC", () => {
  it("shape: 8 or 11, letters at 5–6", () => {
    expect(isValidBic("AGRNMD2X")).toBe(true);
    expect(isValidBic("AGRNMD2X437")).toBe(true);
    expect(isValidBic("AGRN12X")).toBe(false);
    expect(isValidBic("AGRN1D2X")).toBe(false);
    expect(isValidBic("AGRNMD2X43")).toBe(false);
  });

  it("table: reviewed codes, every BIC is 8 characters of Moldova", () => {
    expect(Object.fromEntries(Object.entries(MD_BANKS).map(([k, v]) => [k, v.bic]))).toEqual({
      AG: "AGRNMD2X",
      ML: "MOLDMD2X",
      MO: "MOBBMD22",
      VI: "VICBMD2X",
      FT: "FTMDMD2X",
      PR: "PRCBMD22",
      EX: "EXMMMD22",
      EN: "ENEGMD22",
      EC: "ECBMMD2X",
      TR: "TREZMD2X",
      CM: "CMTBMD2X",
      RN: "RNCBMD2X",
    });
    for (const b of Object.values(MD_BANKS)) {
      expect(isValidBic(b.bic)).toBe(true);
      expect(b.bic).toHaveLength(8);
      expect(b.bic.slice(4, 6)).toBe("MD");
    }
  });

  it("resolve: manual → XML head office (when it agrees with the IBAN) → table → unknown", () => {
    const iban = "MD88FT222450300000565498";
    expect(resolveBic({ iban })).toEqual({ bic: "FTMDMD2X", source: "table", xmlMismatch: false });
    expect(resolveBic({ iban, xmlBic: "FTMDMD2X437" })).toEqual({ bic: "FTMDMD2X", source: "xml", xmlMismatch: false });
    // XML names another bank than the IBAN: the IBAN's bank wins, flagged.
    expect(resolveBic({ iban, xmlBic: "AGRNMD2X" })).toEqual({ bic: "FTMDMD2X", source: "table", xmlMismatch: true });
    expect(resolveBic({ iban, xmlBic: "AGRNMD2X", manualBic: "ftmdmd2x" })).toEqual({ bic: "FTMDMD2X", source: "manual", xmlMismatch: false });
    // Unknown bank code: only the XML (Moldovan BIC) or a manual BIC helps.
    const unknown = "MD24ZZ000000022515244995";
    expect(resolveBic({ iban: unknown }).bic).toBeNull();
    expect(resolveBic({ iban: unknown, xmlBic: "ZZZZMD22" }).bic).toBe("ZZZZMD22");
    expect(resolveBic({ iban: unknown, xmlBic: "28010170" }).bic).toBeNull();
    expect(resolveBic({ iban: unknown, xmlBic: "ZZZZRO22" }).bic).toBeNull();
    // A garbage manual value is ignored.
    expect(resolveBic({ iban, manualBic: "xx" }).source).toBe("table");
  });
});
