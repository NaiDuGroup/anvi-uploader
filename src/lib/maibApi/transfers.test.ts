import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMaibApiConfig } from "./config";
import { resetMaibTokenCache } from "./client";
import {
  buildOrdinaryTransferXml,
  createOrdinaryTransfer,
  formatTransferAmount,
  MAIB_STATE_BATCH,
  parseTransferStates,
  queryTransferStates,
  transferErrorHintRu,
  validateTransfer,
  type OrdinaryTransfer,
} from "./transfers";
import { parseXml } from "./xml";

const CONFIG = getMaibApiConfig({ MAIB_API_CLIENT_ID: "c", MAIB_API_CLIENT_SECRET: "s" })!;
const ORDINARY = "/api/transfers/mdl/ordinary";
const STATE = "/api/transfers/state-queries";
const res = (status: number, body = "") => new Response(body, { status });
const TOKEN = () => res(200, JSON.stringify({ access_token: "t", expires_in: 3600 }));

function bank(handler: (url: string, body: string, n: number) => Response | Promise<Response>) {
  const posts: Array<{ url: string; body: string }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/connect/token")) return TOKEN();
    posts.push({ url: u, body: String(init?.body ?? "") });
    return handler(u, String(init?.body ?? ""), posts.length);
  }) as typeof fetch;
  return { fetchImpl, posts, ordinary: () => posts.filter((p) => p.url.endsWith(ORDINARY)) };
}

const T: OrdinaryTransfer = {
  documentNumber: "261225001",
  paymentDate: "2026-12-25",
  sourceAccount: "MD82AG000000022515244995",
  beneficiaryName: 'I.M. "TEX-PLAST GRUP" S.R.L. & Co',
  fiscalCode: "1010600007382",
  residence: "R",
  paymentType: "NORMAL",
  amountCents: 123450,
  purpose: "Plata pentru factura EBF000580839 din 19.02.2026",
  iban: "MD88FT222450300000565498",
  bic: "FTMDMD2X",
};

beforeEach(() => {
  resetMaibTokenCache();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("amount + XML", () => {
  it("amounts: dot, two decimals, no thousands separator", () => {
    expect(formatTransferAmount(123450)).toBe("1234.50");
    expect(formatTransferAmount(1)).toBe("0.01");
    expect(formatTransferAmount(100000000)).toBe("1000000.00");
    expect(() => formatTransferAmount(0)).toThrow();
    expect(() => formatTransferAmount(12.5)).toThrow();
  });

  it("XML: <root> without namespace, every field, & escaped, date yyyyMMdd", () => {
    const xml = buildOrdinaryTransferXml(T);
    expect(xml.startsWith("<root><DOCUMENT_NUMBER>261225001</DOCUMENT_NUMBER><PAYMENT_DATE>20261225</PAYMENT_DATE>")).toBe(true);
    expect(xml).toContain("<BENEFICIARY_NAME>I.M. &quot;TEX-PLAST GRUP&quot; S.R.L. &amp; Co</BENEFICIARY_NAME>");
    expect(xml).toContain("<TRANSACTION_AMOUNT>1234.50</TRANSACTION_AMOUNT>");
    expect(xml).toContain("<DESTINATION_BANK_SWIFT_BIC>FTMDMD2X</DESTINATION_BANK_SWIFT_BIC>");
    expect(xml).not.toContain("xmlns");
    const root = parseXml(xml);
    expect(root.children.map((c) => c.name)).toEqual([
      "DOCUMENT_NUMBER",
      "PAYMENT_DATE",
      "SOURCE_ACCOUNT_NUMBER",
      "BENEFICIARY_NAME",
      "BENEFICIARY_FISCAL_CODE",
      "BENEFICIARY_RESIDENCE_INDICATOR",
      "PAYMENT_TYPE",
      "TRANSACTION_AMOUNT",
      "INSTRUCTION_TO_BANK",
      "DESTINATION_ACCOUNT_NUMBER",
      "DESTINATION_BANK_SWIFT_BIC",
    ]);
  });
});

describe("validation before sending", () => {
  it("a good transfer passes", () => expect(validateTransfer(T, "2026-12-25")).toEqual([]));

  it("payment date in the past is refused; today and later pass", () => {
    expect(validateTransfer({ ...T, paymentDate: "2026-12-24" }, "2026-12-25")).toEqual([{ field: "paymentDate", code: "past_date" }]);
    expect(validateTransfer({ ...T, paymentDate: "2026-12-31" }, "2026-12-25")).toEqual([]);
  });

  it("characters, lengths, IBAN check digits, BIC, IDNO, document number, amount", () => {
    const fields = (t: Partial<OrdinaryTransfer>) => validateTransfer({ ...T, ...t }, "2026-12-25").map((p) => `${p.field}:${p.code}`);
    expect(fields({ purpose: "Оплата" })).toEqual(["purpose:bad_chars"]);
    expect(fields({ purpose: "x".repeat(421) })).toEqual(["purpose:too_long"]);
    expect(fields({ beneficiaryName: "x".repeat(147) })).toEqual(["beneficiaryName:too_long"]);
    expect(fields({ beneficiaryName: "Firma №1" })).toEqual(["beneficiaryName:bad_chars"]);
    expect(fields({ iban: "MD88FT222450300000565499" })).toEqual(["iban:checksum"]);
    expect(fields({ bic: "FTMD12X" })).toEqual(["bic:format"]);
    expect(fields({ fiscalCode: "10106000073821" })).toEqual(["fiscalCode:format"]);
    expect(fields({ documentNumber: "1234567890123" })).toEqual(["documentNumber:format"]);
    expect(fields({ amountCents: 0 })).toEqual(["amount:not_positive"]);
    expect(fields({ sourceAccount: "MD82AG000000022515244996" })).toEqual(["sourceAccount:format"]);
  });
});

describe("createOrdinaryTransfer: one POST, never re-sent", () => {
  it("200 with INSTRUCTION_ID → sent", async () => {
    const b = bank(() => res(200, "<root><INSTRUCTION_ID>202611180000123</INSTRUCTION_ID></root>"));
    expect(await createOrdinaryTransfer({ config: CONFIG, fetchImpl: b.fetchImpl }, T)).toEqual({ kind: "sent", instructionId: "202611180000123" });
    expect(b.ordinary()).toHaveLength(1);
    expect(b.ordinary()[0]!.body).toContain("<TRANSACTION_AMOUNT>1234.50</TRANSACTION_AMOUNT>");
  });

  it("GUID instruction id is accepted", async () => {
    const id = "3f2b8c1e-9d4a-4b7e-8f00-1a2b3c4d5e6f";
    const b = bank(() => res(200, `<root><INSTRUCTION_ID>${id}</INSTRUCTION_ID></root>`));
    expect(await createOrdinaryTransfer({ config: CONFIG, fetchImpl: b.fetchImpl }, T)).toEqual({ kind: "sent", instructionId: id });
  });

  it.each([500, 502, 503, 504, 408, 409, 429])("HTTP %i → unknown, exactly one POST", async (status) => {
    const b = bank(() => res(status, "<root><Error><ErrorCode>X</ErrorCode><ErrorMessage>busy</ErrorMessage></Error></root>"));
    const r = await createOrdinaryTransfer({ config: CONFIG, fetchImpl: b.fetchImpl }, T);
    expect(r.kind).toBe("unknown");
    expect(b.ordinary()).toHaveLength(1);
  });

  it("timeout → unknown, exactly one POST", async () => {
    const b = bank(() => res(500));
    // AbortController fires after timeoutMs; the hanging fetch rejects on abort.
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/connect/token")) return TOKEN();
      b.posts.push({ url: String(url), body: String(init?.body ?? "") });
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    }) as typeof fetch;
    const r = await createOrdinaryTransfer({ config: CONFIG, fetchImpl, timeoutMs: 20 }, T);
    expect(r.kind).toBe("unknown");
    expect(b.ordinary()).toHaveLength(1);
  });

  it("network error → unknown, exactly one POST", async () => {
    const posts: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      if (String(url).endsWith("/connect/token")) return TOKEN();
      posts.push(String(url));
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect((await createOrdinaryTransfer({ config: CONFIG, fetchImpl }, T)).kind).toBe("unknown");
    expect(posts).toHaveLength(1);
  });

  it("200 without an id → unknown (it may exist)", async () => {
    const b = bank(() => res(200, "not xml"));
    expect((await createOrdinaryTransfer({ config: CONFIG, fetchImpl: b.fetchImpl }, T)).kind).toBe("unknown");
    expect(b.ordinary()).toHaveLength(1);
  });

  it("400 validation → rejected with a Russian hint naming the field", async () => {
    const b = bank(() =>
      res(400, "<root><Error><ErrorCode>400</ErrorCode><ErrorMessage>DESTINATION_ACCOUNT_NUMBER is not a valid IBAN</ErrorMessage></Error></root>"),
    );
    const r = await createOrdinaryTransfer({ config: CONFIG, fetchImpl: b.fetchImpl }, T);
    expect(r).toMatchObject({ kind: "rejected", status: 400 });
    expect(r.kind === "rejected" && r.hintRu).toContain("IBAN получателя");
    expect(b.ordinary()).toHaveLength(1);
  });

  it("401 / 403 → rejected (not created), no retry", async () => {
    for (const status of [401, 403]) {
      resetMaibTokenCache();
      const b = bank(() => res(status));
      expect((await createOrdinaryTransfer({ config: CONFIG, fetchImpl: b.fetchImpl }, T)).kind).toBe("rejected");
      expect(b.ordinary()).toHaveLength(1);
    }
  });

  it("no token → rejected and nothing posted", async () => {
    const posts: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      posts.push(String(url));
      return res(400, JSON.stringify({ error: "invalid_client" }));
    }) as typeof fetch;
    expect((await createOrdinaryTransfer({ config: CONFIG, fetchImpl }, T)).kind).toBe("rejected");
    expect(posts.filter((p) => p.endsWith(ORDINARY))).toHaveLength(0);
  });

  it("hint: field names → Russian; other text kept", () => {
    expect(transferErrorHintRu("SOURCE_ACCOUNT_NUMBER invalid")).toBe("Банк не принял поле: наш счёт (SOURCE_ACCOUNT_NUMBER invalid)");
    expect(transferErrorHintRu("INSTRUCTION_TO_BANK contains invalid characters")).toContain("назначение платежа");
    expect(transferErrorHintRu("Something else")).toBe("Банк не принял платёжку: Something else");
  });
});

describe("states", () => {
  it("parses states whatever the wrapper element is called", () => {
    const root = parseXml(
      "<root><Transfer><INSTRUCTION_ID>1</INSTRUCTION_ID><INSTRUCTION_STATUS>RequiresConfirmation</INSTRUCTION_STATUS></Transfer>" +
        "<Item><INSTRUCTION_ID>2</INSTRUCTION_ID><INSTRUCTION_STATUS>Succeeded</INSTRUCTION_STATUS><INSTRUCTION_UPDATE_DATE>20261226</INSTRUCTION_UPDATE_DATE><INSTRUCTION_UPDATE_TIME>101530</INSTRUCTION_UPDATE_TIME></Item></root>",
    );
    expect(parseTransferStates(root)).toEqual([
      { instructionId: "1", status: "RequiresConfirmation", updatedAt: null },
      { instructionId: "2", status: "Succeeded", updatedAt: "2026-12-26T10:15:30" },
    ]);
    // A single answer directly in <root>.
    expect(parseTransferStates(parseXml("<root><INSTRUCTION_ID>9</INSTRUCTION_ID><INSTRUCTION_STATUS>Processing</INSTRUCTION_STATUS></root>"))).toHaveLength(1);
  });

  it("one unknown id spoils the batch (404) → asked one by one", async () => {
    const known: Record<string, string> = { A: "Succeeded", C: "RequiresConfirmation" };
    const b = bank((url, body) => {
      expect(url.endsWith(STATE)).toBe(true);
      const ids = [...body.matchAll(/<INSTRUCTION_ID>([^<]+)<\/INSTRUCTION_ID>/g)].map((m) => m[1]!);
      if (ids.some((id) => !known[id])) return res(404, "<root><Error><ErrorCode>404</ErrorCode><ErrorMessage>Not found</ErrorMessage></Error></root>");
      return res(200, `<root>${ids.map((id) => `<Transfer><INSTRUCTION_ID>${id}</INSTRUCTION_ID><INSTRUCTION_STATUS>${known[id]}</INSTRUCTION_STATUS></Transfer>`).join("")}</root>`);
    });
    const out = await queryTransferStates({ config: CONFIG, fetchImpl: b.fetchImpl }, ["A", "B", "C"]);
    expect(out.get("A")).toMatchObject({ kind: "found", state: { status: "Succeeded" } });
    expect(out.get("B")).toEqual({ kind: "not_found" });
    expect(out.get("C")).toMatchObject({ kind: "found", state: { status: "RequiresConfirmation" } });
    expect(b.posts).toHaveLength(4); // the batch + 3 single queries
    expect(b.ordinary()).toHaveLength(0);
  });

  it("batches of at most 100 ids", async () => {
    const b = bank((_u, body) => {
      const ids = [...body.matchAll(/<INSTRUCTION_ID>([^<]+)<\/INSTRUCTION_ID>/g)].map((m) => m[1]!);
      expect(ids.length).toBeLessThanOrEqual(MAIB_STATE_BATCH);
      return res(200, `<root>${ids.map((id) => `<T><INSTRUCTION_ID>${id}</INSTRUCTION_ID><INSTRUCTION_STATUS>Processing</INSTRUCTION_STATUS></T>`).join("")}</root>`);
    });
    const ids = Array.from({ length: 205 }, (_, i) => `id${i}`);
    const out = await queryTransferStates({ config: CONFIG, fetchImpl: b.fetchImpl }, ids);
    expect(b.posts).toHaveLength(3);
    expect([...out.values()].every((r) => r.kind === "found")).toBe(true);
  });

  it("bank down → error per id (status kept by the caller)", async () => {
    const b = bank(() => res(503));
    const out = await queryTransferStates({ config: CONFIG, fetchImpl: b.fetchImpl }, ["A"]);
    expect(out.get("A")?.kind).toBe("error");
  });
});
