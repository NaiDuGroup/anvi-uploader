import { describe, expect, it } from "vitest";
import {
  BANK_IN_KINDS,
  BANK_OUT_KINDS,
  COST_KINDS,
  EVS_IDNO,
  MAIB_IDNO,
  OWN_IDNO,
  REVENUE_KINDS,
  TREASURY_IDNO,
  classifyBankRow,
  isCostKind,
  isPersonalCode,
  isRevenueKind,
  squash,
  taxKindOf,
  type BankKindContext,
  type BankRowInput,
} from "./bankKinds";

const ctx: BankKindContext = {
  ownIdno: OWN_IDNO,
  ownIbans: ["MD24 AG00 0000 0225 1234 5678"],
  supplierIdnos: new Set(["1003600099999"]),
};

const debit = (o: Partial<BankRowInput>): BankRowInput => ({ direction: "DEBIT", txTypeCode: "1", matchStatus: "UNMATCHED", ...o });
const credit = (o: Partial<BankRowInput>): BankRowInput => ({ direction: "CREDIT", txTypeCode: "1", matchStatus: "UNMATCHED", ...o });
const k = (tx: BankRowInput, c: BankKindContext = ctx) => classifyBankRow(tx, c);

describe("squash", () => {
  it("removes the bank's line-wrap spaces, case and diacritics", () => {
    expect(squash("ANVI-STUDIO GRO UP")).toBe("anvi-studiogroup");
    expect(squash("Servici i comunale")).toBe("serviciicomunale");
    expect(squash("Dobînda achitată")).toBe("dobindaachitata");
    expect(squash(null)).toBe("");
  });

  it("personal codes start with 0 or 2", () => {
    expect(isPersonalCode("2007002016402")).toBe(true);
    expect(isPersonalCode("0981207123456")).toBe(true);
    expect(isPersonalCode("1003600099999")).toBe(false);
    expect(isPersonalCode("200700201640")).toBe(false);
  });
});

describe("own company and loans", () => {
  it("own transfers", () => {
    expect(k(debit({ counterpartyIdno: OWN_IDNO, counterpartyName: "ANVI-STUDIO GRO UP SRL", purpose: "Alimentare cont" }))).toBe("out_own");
    expect(k(credit({ counterpartyIdno: OWN_IDNO, purpose: "Alimen tare cont" }))).toBe("in_own");
    expect(k(credit({ counterpartyIdno: OWN_IDNO, txTypeCode: "6", purpose: "Transfer intre conturi" }))).toBe("in_own");
  });

  it("own transfer by our IBAN when the IDNO is missing", () => {
    expect(k(debit({ counterpartyIban: "md24ag000000022512345678", purpose: "Transfer" }))).toBe("out_own");
  });

  it("interest, repayment, drawdown", () => {
    expect(
      k(debit({ counterpartyIdno: OWN_IDNO, txTypeCode: "6", purpose: "Dobinda achi tata pentru credit nr. 123 din 01.02.2025" })),
    ).toBe("out_loan_interest");
    expect(k(debit({ counterpartyIdno: OWN_IDNO, txTypeCode: "6", purpose: "Achitare Cre dit conform grafic" }))).toBe("out_loan_repay");
    expect(k(credit({ counterpartyIdno: OWN_IDNO, txTypeCode: "6", purpose: "Acordare credit conform contract 45" }))).toBe("in_loan");
  });

  it("a supplier purpose mentioning «credit» is not a loan", () => {
    expect(
      k(debit({ counterpartyIdno: "1003600099999", purpose: "Plata pentru Marfuri, achitare credit comercial f-ra 77" })),
    ).toBe("out_supplier");
  });
});

describe("treasury", () => {
  const tre = (purpose: string) =>
    k(debit({ counterpartyIdno: TREASURY_IDNO, counterpartyName: "MF - Trezoreria de Stat", purpose }));

  it("reads the tax after «//»", () => {
    expect(tre("Achitare TVA trim //Taxa pe valoarea  adaugata")).toBe("out_tax_vat");
    expect(tre("Plata //Contributii de asigur ari sociale de stat obligatorii")).toBe("out_tax_payroll");
    expect(tre("Plata //Prime de asigurare obligatorie de asistenta medi cala")).toBe("out_tax_payroll");
    expect(tre("Plata //Impozit pe venitul retinut din sala riu")).toBe("out_tax_payroll");
    expect(tre("Plata //Impozit pe venitul retinut la sursa de plata")).toBe("out_tax_other");
    expect(tre("Plata //Taxa pentru unitatile comerciale")).toBe("out_tax_other");
    expect(tre("Plata //Taxa pentru amenajarea teritoriului")).toBe("out_tax_other");
    expect(tre("DV 123 //Import achitare in avans")).toBe("out_customs");
  });

  it("finds the treasury by name too", () => {
    expect(
      k(debit({ counterpartyName: "Ministerul finantelor - trezore rie", purpose: "//Taxa pe valoarea adaugata" })),
    ).toBe("out_tax_vat");
    expect(taxKindOf("Impozit pe venitul retinut din salariu")).toBe("out_tax_payroll");
  });

  it("money back from the treasury is «прочее»", () => {
    expect(k(credit({ counterpartyIdno: TREASURY_IDNO, purpose: "Restituire TVA" }))).toBe("in_other");
  });
});

describe("maib", () => {
  it("card purchases", () => {
    expect(
      k(debit({ counterpartyIdno: MAIB_IDNO, counterpartyName: "BC 'MAIB' S.A.", purpose: "Cumparaturi la Comercianti LINELLA 4567" })),
    ).toBe("out_card");
    expect(k(debit({ counterpartyIdno: null, purpose: "Cumpara turi la Comercianti OMV" }))).toBe("out_card");
  });

  it("a card purchase attributed to a supplier is a supplier payment", () => {
    expect(
      k(debit({ id: "c1", counterpartyIdno: MAIB_IDNO, purpose: "Cumparaturi la Comercianti BIROTICA" }), {
        ...ctx,
        cardToSupplierIds: new Set(["c1"]),
      }),
    ).toBe("out_supplier");
  });

  it("fees with any counterparty", () => {
    expect(k(debit({ counterpartyIdno: MAIB_IDNO, txTypeCode: "6", purpose: "Retinerea comisionului pentru deservire" }))).toBe(
      "out_bank_fee",
    );
    expect(k(debit({ counterpartyIdno: OWN_IDNO, txTypeCode: "6", purpose: "Incasare comisio ane pentru transfer" }))).toBe(
      "out_bank_fee",
    );
    expect(k(debit({ counterpartyIdno: null, txTypeCode: "6", purpose: "Comision transfer SEPA" }))).toBe("out_bank_fee");
    // Many tiny ones: 3 lei per transfer.
    expect(k(debit({ counterpartyIdno: OWN_IDNO, txTypeCode: "6", purpose: "Comis ion p/u op. 554" }))).toBe("out_bank_fee");
  });

  it("other bank-internal debits from maib are fees", () => {
    expect(k(debit({ counterpartyIdno: MAIB_IDNO, txTypeCode: "6", purpose: "Deservirea contului lunar" }))).toBe("out_bank_fee");
  });

  it("incoming from maib = retail card / P2B", () => {
    expect(k(credit({ counterpartyIdno: MAIB_IDNO, matchStatus: "IGNORED", purpose: "Decontare tranzactii POS 12.03" }))).toBe(
      "in_retail_card",
    );
    expect(k(credit({ counterpartyIdno: MAIB_IDNO, purpose: "Transfer P2B de la IVANOV I." }))).toBe("in_retail_card");
  });
});

describe("EVS EXPRESS", () => {
  it("credit = cash on delivery, debit = courier supplier", () => {
    expect(k(credit({ counterpartyIdno: EVS_IDNO, counterpartyName: "SRL EVS EXPRESS", purpose: "Ramburs colete 01-07.03" }))).toBe(
      "in_cod",
    );
    expect(k(debit({ counterpartyIdno: EVS_IDNO, purpose: "Plata pentru servicii de curierat" }))).toBe("out_supplier");
  });
});

describe("people, suppliers, clients", () => {
  it("personal codes are payments to individuals", () => {
    expect(
      k(debit({ counterpartyIdno: "0982207123456", counterpartyName: "POPESCU ION", purpose: "Plata pentru Servici i comunale conform Act" })),
    ).toBe("out_people");
    expect(k(debit({ counterpartyIdno: "2007002016402", purpose: "Chirie martie" }))).toBe("out_people");
  });

  it("salary by bank", () => {
    expect(k(debit({ counterpartyIdno: MAIB_IDNO, purpose: "Transfer salari u conform listei" }))).toBe("out_salary");
  });

  it("supplier: purpose or purchase invoices", () => {
    expect(k(debit({ counterpartyIdno: "1009600011111", purpose: "Plata pentru Marf uri cf f-ra AB123" }))).toBe("out_supplier");
    expect(k(debit({ counterpartyIdno: "1003600099999", purpose: "cf cont 15" }))).toBe("out_supplier");
    expect(k(debit({ counterpartyIdno: "1009600022222", purpose: "Donatie" }))).toBe("out_other");
  });

  it("manual categories", () => {
    const c = { ...ctx, categories: new Map([["1009600033333", "no_efactura" as const], ["1009600044444", "tax" as const]]) };
    expect(k(debit({ counterpartyIdno: "1009600033333", purpose: "Chirie conform contract" }), c)).toBe("out_no_invoice");
    expect(k(debit({ counterpartyIdno: "1009600044444", purpose: "Taxa locala" }), c)).toBe("out_tax_other");
  });

  it("incoming: matched or from a firm = client invoice payment", () => {
    expect(k(credit({ counterpartyIdno: "1009600055555", matchStatus: "MATCHED", purpose: "Plata cf f-ra" }))).toBe("in_client");
    expect(k(credit({ counterpartyIdno: "1009600055555", matchStatus: "UNMATCHED", purpose: "Plata" }))).toBe("in_client");
    expect(k(credit({ counterpartyIdno: "0982207123456", matchStatus: "ACT_SETTLED" }))).toBe("in_client");
    expect(k(credit({ counterpartyIdno: EVS_IDNO, matchStatus: "MATCHED" }))).toBe("in_client");
    expect(k(credit({ counterpartyIdno: "0982207123456", purpose: "Transfer" }))).toBe("in_other");
    expect(k(credit({ counterpartyIdno: null, purpose: "?" }))).toBe("in_other");
  });

  it("cash withdrawal is not a cost", () => {
    expect(k(debit({ counterpartyIdno: MAIB_IDNO, purpose: "Retragere numerar ATM 123" }))).toBe("out_cash");
  });
});

describe("profit treatment", () => {
  it("revenue and cost kinds are disjoint and well-formed", () => {
    for (const r of REVENUE_KINDS) expect(BANK_IN_KINDS).toContain(r);
    for (const c of COST_KINDS) expect(BANK_OUT_KINDS).toContain(c);
    expect(isRevenueKind("in_client")).toBe(false);
    expect(isCostKind("out_supplier")).toBe(false);
    expect(isCostKind("out_tax_vat")).toBe(false);
    expect(isCostKind("out_loan_repay")).toBe(false);
    expect(isCostKind("out_own")).toBe(false);
    expect(isCostKind("out_cash")).toBe(false);
    expect(isCostKind("out_bank_fee")).toBe(true);
  });
});
