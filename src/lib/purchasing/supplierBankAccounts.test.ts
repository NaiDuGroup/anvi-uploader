/**
 * Supplier accounts from the invoice XML: EVS EXPRESS (courier) is listed in
 * «Кому мы должны» now, so its account is taken from its newest invoice like any
 * supplier's (it was never cached while the courier was a service party).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  queryRaw: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    supplierBankAccount: { findMany: db.findMany, findUnique: db.findUnique, upsert: db.upsert },
    $queryRaw: db.queryRaw,
  },
}));
vi.mock("@/lib/invoice/companyProfile", () => ({
  getOrCreateCompanyProfile: vi.fn(async () => ({ iban: "MD82AG000000022511111111" })),
}));

import { parseSupplierBankAccount } from "@/lib/efactura/parseBankAccount";
import { loadSupplierBankAccounts, rememberSupplierBankAccount } from "./supplierBankAccounts";

const EVS = "1022600043213";
/** `<Supplier>` of EBP000160163 (prod, trimmed). */
const EVS_SECTION =
  '<Supplier IDNO="1022600043213" isOldIdno="false" Title="&quot;EVS EXPRESS&quot; S.R.L." Address="OR.CRICOVA Ion Creanga nr.24" CodTVA="0612394   ">' +
  '<BankAccount BranchTitle="BC\'Moldindconbank\'S.A." BranchCode="MOLDMD2X" Account="MD39ML000000022513123155"><IsManual>false</IsManual></BankAccount>' +
  "<IsLegalPerson>true</IsLegalPerson></Supplier>";
const EVS_XML = `<Documents><Document>${EVS_SECTION}<Buyer IDNO="1023600000396"><BankAccount BranchCode="AGRNMD2X" Account="MD82AG000000022511111111"/></Buyer></Document></Documents>`;
const ACCOUNT = { iban: "MD39ML000000022513123155", bankName: "BC'Moldindconbank'S.A.", bic: "MOLDMD2X" };

beforeEach(() => {
  vi.clearAllMocks();
  db.findMany.mockResolvedValue([]);
  db.findUnique.mockResolvedValue(null);
  db.upsert.mockResolvedValue({});
});

describe("EVS EXPRESS bank account", () => {
  it("is parsed from the invoice XML (IBAN + BIC + bank)", () => {
    expect(parseSupplierBankAccount(EVS_XML)).toEqual(ACCOUNT);
  });

  it("is taken from the newest invoice and cached when not known yet", async () => {
    db.queryRaw.mockResolvedValue([{ supplier_idno: EVS, id: "inv-160163", issue_date: new Date("2026-12-08"), section: EVS_SECTION }]);
    const out = await loadSupplierBankAccounts([EVS], new Map([[EVS, new Date("2026-12-08")]]));
    expect(out.get(EVS)).toEqual({ ...ACCOUNT, manualBic: null });
    expect(db.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { supplierIdno: EVS },
        create: expect.objectContaining({ supplierIdno: EVS, ...ACCOUNT, sourceInvoiceId: "inv-160163" }),
      }),
    );
  });

  it("is remembered by the purchase sync like any supplier's", async () => {
    await rememberSupplierBankAccount({ invoiceId: "inv-160163", supplierIdno: EVS, issueDate: new Date("2026-12-08"), xml: EVS_XML });
    expect(db.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ supplierIdno: EVS, ...ACCOUNT }) }),
    );
  });
});
