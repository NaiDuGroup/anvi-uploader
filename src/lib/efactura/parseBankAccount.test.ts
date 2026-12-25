import { describe, expect, it } from "vitest";
import { bankDetailsText, normalizeMdIban, parseSupplierBankAccount, supplierSection } from "./parseBankAccount";
import { parseInvoiceXml } from "./parseInvoiceXml";

/** Shape of a real purchase invoice (trimmed): supplier account first, ours under <Buyer>. */
const XML = `<Document><SupplierInfo><Seria>EBP</Seria><Number>000522616</Number><IssuedDate>2026-12-17T16:19:19.647</IssuedDate>
<Supplier IDNO="1010600007382" isOldIdno="false" Title="I.M. &quot;TEX-PLAST GRUP&quot; S.R.L." Address="SEC.RISCANI" CodTVA="0207671   " NResident="false"><BankAccount BranchTitle="BC'MAIB'S.A. suc.'Miron Costin' Business Centru" BranchCode="AGRNMD2X437" Account="MD52AG000000022512304786"><IsManual>false</IsManual></BankAccount><RiskAnalysisValid xmlns:p3="http://www.w3.org/2001/XMLSchema-instance" p3:nil="true" /><IsRegistered>false</IsRegistered></Supplier>
<Buyer IDNO="1023600000396" isOldIdno="false" Title="&quot;ANVI-STUDIO GROUP&quot; S.R.L." Address="SEC.BUIUCANI"><BankAccount BranchTitle="BC'MAIB'S.A." BranchCode="AGRNMD2X" Account="MD82AG000000022515244995"><IsManual>false</IsManual></BankAccount></Buyer>
<Total>128</Total><TotalTVA>21.34</TotalTVA><Merchandises><Row Name="Intercoat 3822" UnitOfMeasure="M2" Quantity="1.26" UnitPriceWithoutTVA="42.33" TotalPriceWithoutTVA="53.33" TVA="20" TotalTVA="10.67" TotalPrice="64"><Dynamic /></Row></Merchandises></SupplierInfo></Document>`;

describe("supplier bank account from e-Factura XML", () => {
  it("takes the SUPPLIER account, never the buyer's (ours)", () => {
    expect(parseSupplierBankAccount(XML)).toEqual({
      iban: "MD52AG000000022512304786",
      bankName: "BC'MAIB'S.A. suc.'Miron Costin' Business Centru",
      bic: "AGRNMD2X437",
    });
    // The invoice parser still reads the same document.
    expect(parseInvoiceXml(XML).supplierIdno).toBe("1010600007382");
  });

  it("buyer account is not returned even if the supplier has none", () => {
    const noSupplierAccount = XML.replace(/<BankAccount BranchTitle="BC'MAIB'S.A. suc[^>]*>/, '<BankAccount BranchTitle="" BranchCode="" Account="">');
    expect(parseSupplierBankAccount(noSupplierAccount)).toBeNull();
  });

  it("does not mistake <SupplierInfo> for <Supplier>", () => {
    expect(supplierSection("<SupplierInfo><Buyer><BankAccount Account=\"MD82AG000000022515244995\"/></Buyer></SupplierInfo>")).toBe("");
  });

  it("reads hand-typed «IBAN MD…» and entity-encoded bank names", () => {
    const xml = `<Supplier IDNO="1010600022460" Title="MOLDRETAIL GROUP S.R.L."><BankAccount BranchTitle="BC &quot;Moldova-Agroindbank&quot;SA" BranchCode="AGRNMD2X" Account="IBAN MD25AG000000022512341841"><IsManual>true</IsManual></BankAccount></Supplier>`;
    expect(parseSupplierBankAccount(xml)).toEqual({ iban: "MD25AG000000022512341841", bankName: 'BC "Moldova-Agroindbank"SA', bic: "AGRNMD2X" });
  });

  it("self-closing / empty supplier → null", () => {
    expect(parseSupplierBankAccount('<Supplier IDNO="1" Title="X" />')).toBeNull();
    expect(parseSupplierBankAccount('<Supplier IDNO="1"><BankAccount BranchCode="AGRNMD2X" Account="" /></Supplier>')).toBeNull();
    expect(parseSupplierBankAccount(null)).toBeNull();
  });

  it("our own IBAN is skipped even inside <Supplier> (safety net)", () => {
    const xml = `<Supplier IDNO="1"><BankAccount Account="MD82AG000000022515244995"/><BankAccount BranchTitle="B2" Account="md11 ab00 0000 0000 0000 0001"/></Supplier>`;
    expect(parseSupplierBankAccount(xml, ["MD82 AG00 0000 0225 1524 4995"])?.iban).toBe("MD11AB000000000000000001");
  });

  it("normalizes spaces and case; rejects non-MD", () => {
    expect(normalizeMdIban(" md52 ag00 0000 0225 1230 4786 ")).toBe("MD52AG000000022512304786");
    expect(normalizeMdIban("RO49AAAA1B31007593840000")).toBeNull();
    expect(normalizeMdIban("MD52AG")).toBeNull();
  });

  it("builds the text to copy", () => {
    const text = bankDetailsText({
      name: "TEX-PLAST",
      idno: "1010600007382",
      account: { iban: "MD52AG000000022512304786", bankName: "MAIB", bic: "AGRNMD2X437" },
      labels: { recipient: "Получатель", idno: "IDNO", iban: "IBAN", bank: "Банк", bic: "BIC", amount: "Сумма", purpose: "Назначение", noIban: "—" },
      amount: "128.00",
      purpose: "Plata conform facturii EBP000522616",
    });
    expect(text.split("\n")).toEqual([
      "Получатель: TEX-PLAST",
      "IDNO: 1010600007382",
      "IBAN: MD52AG000000022512304786",
      "Банк: MAIB",
      "BIC: AGRNMD2X437",
      "Сумма: 128.00",
      "Назначение: Plata conform facturii EBP000522616",
    ]);
  });
});
