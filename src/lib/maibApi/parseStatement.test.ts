import { describe, expect, it } from "vitest";
import { parseMaibCsv } from "@/lib/bankStatement/parseMaibCsv";
import { buildBankTxDedupeKey } from "@/lib/bankStatement/dedupeKey";
import { mergeAccountStatements, parseApiAmount, parseMaibApiStatement } from "./parseStatement";
import { parseXml } from "./xml";

const OUR_IBAN = "MD82AG000000022515244995";
const OUR = "1023600000396";

function tx(fields: {
  doc?: string | null;
  name?: string;
  idno?: string | null;
  purpose?: string;
  cd: string;
  id?: string;
  amount: string;
}): string {
  const contra =
    fields.idno === null
      ? `<ContraParty value="${fields.name ?? ""}" />`
      : `<ContraParty value="${fields.name ?? ""}"><FiscalCode>${fields.idno ?? ""}</FiscalCode></ContraParty>`;
  return [
    "<Transaction>",
    fields.doc === null ? "" : `<DocumentNumber>${fields.doc ?? ""}</DocumentNumber>`,
    contra,
    `<PaymentDestination>${fields.purpose ?? ""}</PaymentDestination>`,
    `<CreditOrDebit>${fields.cd}</CreditOrDebit>`,
    `<TransactionId>${fields.id ?? ""}</TransactionId>`,
    `<TransactionAmount>${fields.amount}</TransactionAmount>`,
    "</Transaction>",
  ].join("");
}

const STATEMENT = `<?xml version="1.0" encoding="utf-8"?>
<root xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <Operational>
    <Account value="22516850000">
      <Currency>MDL</Currency>
      <Balance>
        <Initial><Date>20261101</Date><Value>143494.24</Value></Initial>
        <Final><Date>20261130</Date><Value>150000.00</Value></Final>
      </Balance>
      <Date value="20261103">
        <InitialBalance>143494.24</InitialBalance>
        <FinalBalance>144065.84</FinalBalance>
        ${tx({ doc: "284", name: "(R) 'KONSTAOIL' SRL", idno: "1002600012266", purpose: "SERVICII IMPRIMARE  CONF.FACTURA EBJ 000662654", cd: "C", id: "T-1", amount: "584.00" })}
        ${tx({ doc: "1822000", name: "BC 'MAIB' S.A.", idno: "1002600003778", purpose: "Retinerea comisionului", cd: "D", id: "T-2", amount: "12,40" })}
      </Date>
      <Date value="20261104">
        ${tx({ doc: null, name: "POS TERMINAL", idno: null, purpose: "Comision POS  12345", cd: "D", amount: "1.5" })}
        ${tx({ doc: "", name: "SOME BUYER &amp; CO", idno: "", purpose: "plata", cd: "C", id: "T-4", amount: "1 234,50" })}
      </Date>
      <Message />
    </Account>
  </Operational>
  <Card>
    <Account value="22586568000">
      <Currency>MDL</Currency>
      <Balance><Initial><Date>20261101</Date><Value>-10.00</Value></Initial></Balance>
      <Date value="20261105">
        ${tx({ doc: "9001", name: "OMV PETROM", idno: null, purpose: "Fuel", cd: "D", id: "C-1", amount: "350.00" })}
      </Date>
    </Account>
  </Card>
</root>`;

describe("parseMaibApiStatement", () => {
  const parsed = parseMaibApiStatement(parseXml(STATEMENT), {
    ourIban: OUR_IBAN,
    periodFrom: "2026-11-01",
    periodTo: "2026-11-30",
  });
  const op = parsed.find((p) => p.group === "Operational")!;
  const card = parsed.find((p) => p.group === "Card")!;

  it("reads both groups, currency, opening balance and requested period", () => {
    expect(parsed.map((p) => [p.group, p.accountNumber])).toEqual([
      ["Operational", "22516850000"],
      ["Card", "22586568000"],
    ]);
    expect(op.statement.currency).toBe("MDL");
    expect(op.statement.openingBalance).toBe("143494.24");
    expect(card.statement.openingBalance).toBe("-10.00");
    expect(op.statement.periodFrom?.toISOString().slice(0, 10)).toBe("2026-11-01");
    expect(op.statement.periodTo?.toISOString().slice(0, 10)).toBe("2026-11-30");
    expect(op.statement.accountIban).toBe(OUR_IBAN);
    expect(card.statement.accountIban).toBe(OUR_IBAN);
  });

  it("credit: direction, amount, cleaned name, IDNO, purpose, doc, bankRef", () => {
    const t = op.statement.transactions[0]!;
    expect(t.direction).toBe("CREDIT");
    expect(t.amount).toBe("584.00");
    expect(t.counterpartyName).toBe("'KONSTAOIL' SRL");
    expect(t.counterpartyIdno).toBe("1002600012266");
    expect(t.purpose).toBe("SERVICII IMPRIMARE CONF.FACTURA EBJ 000662654");
    expect(t.documentNumber).toBe("284");
    expect(t.bankRef).toBe("T-1");
    expect(t.counterpartyIban).toBeNull();
    expect(t.bookingDate.toISOString().slice(0, 10)).toBe("2026-11-03");
  });

  it("debit with comma decimals", () => {
    const t = op.statement.transactions[1]!;
    expect(t.direction).toBe("DEBIT");
    expect(t.amount).toBe("12.40");
  });

  it("second date; missing FiscalCode / DocumentNumber become null", () => {
    const [pos, buyer] = op.statement.transactions.slice(2);
    expect(pos!.bookingDate.toISOString().slice(0, 10)).toBe("2026-11-04");
    expect(pos!.documentNumber).toBeNull();
    expect(pos!.counterpartyIdno).toBeNull();
    expect(pos!.amount).toBe("1.50");
    expect(pos!.bankRef).toBeNull();
    expect(buyer!.documentNumber).toBeNull();
    expect(buyer!.counterpartyIdno).toBeNull();
    expect(buyer!.counterpartyName).toBe("SOME BUYER & CO");
    expect(buyer!.amount).toBe("1234.50");
  });

  it("TD: a firm other than maib/us gets the transfer code «1», bank / IDNO-less rows none", () => {
    const codes = op.statement.transactions.map((t) => t.txTypeCode);
    // KONSTAOIL credit → 1; maib fee → null; POS without IDNO → null; empty IDNO → null.
    expect(codes).toEqual(["1", null, null, null]);
    expect(card.statement.transactions[0]!.txTypeCode).toBeNull();
    const own = parseMaibApiStatement(
      parseXml(STATEMENT.replace("1002600012266", "1009999999999")),
      { ourIban: OUR_IBAN, ownIdno: "1009999999999" },
    );
    expect(own[0]!.statement.transactions[0]!.txTypeCode).toBeNull();
  });

  it("card section is parsed like the current account", () => {
    expect(card.statement.transactions).toHaveLength(1);
    expect(card.statement.transactions[0]).toMatchObject({ direction: "DEBIT", amount: "350.00", documentNumber: "9001" });
  });

  it("dedupe key uses the profile IBAN and the shared key builder (purpose only without doc no.)", () => {
    const t = op.statement.transactions[0]!;
    expect(t.dedupeKey).toBe(
      buildBankTxDedupeKey({
        accountIban: OUR_IBAN,
        bookingDate: new Date("2026-11-03T00:00:00Z"),
        direction: "CREDIT",
        amount: "584.00",
        documentNumber: "284",
        counterpartyIban: "anything — not part of the key",
        counterpartyIdno: "1002600012266",
        purpose: "different purpose text — ignored when a doc number exists",
      }),
    );
  });

  it("Message-only answer and empty groups give no statements", () => {
    expect(parseMaibApiStatement(parseXml("<root><Message>No Account Statements exist.</Message></root>"), { ourIban: OUR_IBAN })).toEqual([]);
    expect(parseMaibApiStatement(parseXml("<root><Operational /><Card></Card></root>"), { ourIban: OUR_IBAN })).toEqual([]);
  });

  it("account with no Date elements → empty statement, period from the request", () => {
    const res = parseMaibApiStatement(
      parseXml('<root><Operational><Account value="1"><Currency>MDL</Currency><Message>No data</Message></Account></Operational></root>'),
      { ourIban: OUR_IBAN, periodFrom: "2026-12-01", periodTo: "2026-12-07" },
    );
    expect(res).toHaveLength(1);
    expect(res[0]!.statement.transactions).toEqual([]);
    expect(res[0]!.statement.openingBalance).toBeNull();
  });

  it("skips rows without amount or direction and reports a warning", () => {
    const xml = `<root><Operational><Account value="1"><Date value="20261201">
      ${tx({ doc: "1", cd: "X", amount: "5.00" })}
      ${tx({ doc: "2", cd: "C", amount: "abc" })}
      ${tx({ doc: "3", cd: "", amount: "-7.00" })}
    </Date></Account></Operational></root>`;
    const res = parseMaibApiStatement(parseXml(xml), { ourIban: OUR_IBAN })[0]!;
    expect(res.statement.transactions.map((t) => [t.documentNumber, t.direction, t.amount])).toEqual([["3", "DEBIT", "7.00"]]);
    expect(res.statement.warnings).toHaveLength(2);
  });
});

describe("parseApiAmount", () => {
  it.each([
    ["584.00", "584.00"],
    ["584,5", "584.50"],
    ["1 234,50", "1234.50"],
    ["1,234.50", "1234.50"],
    ["-12", "12.00"],
  ])("%s → %s", (input, out) => {
    expect(parseApiAmount(input)?.amount).toBe(out);
  });
  it("rejects empty / garbage", () => {
    expect(parseApiAmount("")).toBeNull();
    expect(parseApiAmount("x")).toBeNull();
  });
});

describe("mergeAccountStatements", () => {
  it("joins windows of one account, keeps the earliest opening balance, drops repeats", () => {
    const w1 = parseMaibApiStatement(
      parseXml(`<root><Operational><Account value="1"><Balance><Initial><Value>10</Value></Initial></Balance><Date value="20261201">${tx({ doc: "1", cd: "C", amount: "5" })}</Date></Account></Operational></root>`),
      { ourIban: OUR_IBAN, periodFrom: "2026-12-01", periodTo: "2026-12-31" },
    );
    const w2 = parseMaibApiStatement(
      parseXml(`<root><Operational><Account value="1"><Balance><Initial><Value>99</Value></Initial></Balance><Date value="20270101">${tx({ doc: "2", cd: "D", amount: "3" })}</Date><Date value="20261201">${tx({ doc: "1", cd: "C", amount: "5" })}</Date></Account></Operational></root>`),
      { ourIban: OUR_IBAN, periodFrom: "2027-01-01", periodTo: "2027-01-10" },
    );
    const merged = mergeAccountStatements([...w2, ...w1]);
    expect(merged).toHaveLength(1);
    const s = merged[0]!.statement;
    expect(s.openingBalance).toBe("10.00");
    expect(s.transactions.map((t) => t.documentNumber).sort()).toEqual(["1", "2"]);
    expect(s.periodFrom?.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(s.periodTo?.toISOString().slice(0, 10)).toBe("2027-01-10");
  });
});

describe("API rows dedupe against the same CSV rows", () => {
  const HEADER =
    "DATA,NDOC,DC,ST,CCL,CCOR,CCORT,CFC,CFCCOR,CBC,DENC,DENCT,TV,SUMN,SUML,TD,DE1,DE2,DE3,DE4,PRI,DAT_TR,DAT_AC,BIC,COD_TRANZ,URGENT";
  const csv = [
    HEADER,
    "100.00,,,,,,,,,,,,,,,,,,,,,,,,,",
    // incoming payment with NDOC
    "03-11-2026,284,1, ,MD82AG000000022515244995,MD42ML022510000000001018, ,1002600012266,1023600000396, ,(R) 'KONSTAOIL' SRL, ,MDL,584.00,584.00,1,SERVICII IMPRIMARE CONF.FAC,TURA EBJ 000662654, ,, ,,03-11-2026,MOLDMD2X,001,N",
    // fee without NDOC: purpose decides
    "04-11-2026,,0, ,MD82AG000000022515244995,490252250, ,1023600000396,1002600003778, ,BC 'MAIB' S.A., ,MDL,1.50,1.50,6,Comision POS 12345, ,, ,,04-11-2026,AGRNMD2X493, ,N",
  ].join("\n");

  it("same keys when doc no., IDNO, amount, date match (CSV IBAN = profile IBAN)", () => {
    const fromCsv = parseMaibCsv(csv, { ourFiscalCode: OUR, ourIban: OUR_IBAN });
    const api = parseMaibApiStatement(
      parseXml(`<root><Operational><Account value="22516850000">
        <Date value="20261103">${tx({ doc: "284", name: "'KONSTAOIL' SRL", idno: "1002600012266", purpose: "SERVICII IMPRIMARE CONF.FACTURA EBJ 000662654", cd: "C", id: "X1", amount: "584.00" })}</Date>
        <Date value="20261104">${tx({ doc: null, name: "BC 'MAIB' S.A.", idno: "1002600003778", purpose: "Comision POS   12345", cd: "D", amount: "1.50" })}</Date>
      </Account></Operational></root>`),
      { ourIban: OUR_IBAN },
    )[0]!;
    expect(api.statement.transactions.map((t) => t.dedupeKey)).toEqual(fromCsv.transactions.map((t) => t.dedupeKey));
  });
});
