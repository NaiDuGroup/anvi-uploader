import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EFacturaInvoice } from "./types";

const db = vi.hoisted(() => ({
  studioCustomer: { findFirst: vi.fn() },
  fiscalInvoice: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    count: vi.fn(),
  },
}));
const client = vi.hoisted(() => ({
  listSupplierInvoices: vi.fn(),
  searchInvoices: vi.fn(),
  listArchivedInvoices: vi.fn(),
  getInvoiceBySeriaNumber: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("./index", () => ({
  getEFacturaClient: () => client,
  isEFacturaLive: () => true,
}));

import { enrichFiscalInvoiceDetails, syncFiscalInvoices } from "./sync";
import { createSoapEFacturaClient } from "./soapClient";

const identity = (number: string): EFacturaInvoice => ({
  seria: "EBJ",
  number,
  status: 8,
  issueDate: null,
  totalAmount: null,
  vatAmount: null,
  currency: "MDL",
  buyerName: null,
  buyerIdno: null,
  raw: null,
});

/** shouldStop that turns true once `calls()` reaches `n` SOAP calls. */
const stopAfter = (n: number, calls: () => number) => () => calls() >= n;

beforeEach(() => {
  vi.clearAllMocks();
  db.fiscalInvoice.findUnique.mockResolvedValue(null);
  db.fiscalInvoice.count.mockResolvedValue(7);
});

describe("enrichFiscalInvoiceDetails time budget", () => {
  it("stops starting SOAP calls after the deadline, keeps what it saved", async () => {
    db.fiscalInvoice.findMany.mockResolvedValue([
      { id: "a", seria: "EBJ", number: "000000001", issueDate: null },
      { id: "b", seria: "EBJ", number: "000000002", issueDate: null },
      { id: "c", seria: "EBJ", number: "000000003", issueDate: null },
    ]);
    client.getInvoiceBySeriaNumber.mockImplementation(async (seria: string, number: string) => ({ ...identity(number), seria, totalAmount: 10 }));

    const res = await enrichFiscalInvoiceDetails({
      delayMs: 0,
      shouldStop: stopAfter(1, () => client.getInvoiceBySeriaNumber.mock.calls.length),
    });

    expect(client.getInvoiceBySeriaNumber).toHaveBeenCalledTimes(1);
    expect(db.fiscalInvoice.update).toHaveBeenCalledTimes(1);
    expect(db.fiscalInvoice.update.mock.calls[0]![0]).toMatchObject({ where: { id: "a" }, data: { totalAmount: 10 } });
    expect(res).toEqual({ processed: 1, settledFound: 0, retryLater: 0, remaining: 7, stoppedByTime: true });
  });

  it("an invoice whose padded number was not tried yet is not marked fetched", async () => {
    db.fiscalInvoice.findMany.mockResolvedValue([{ id: "a", seria: "EBJ", number: "123", issueDate: null }]);
    client.getInvoiceBySeriaNumber.mockResolvedValue(null);

    const res = await enrichFiscalInvoiceDetails({
      delayMs: 0,
      shouldStop: stopAfter(1, () => client.getInvoiceBySeriaNumber.mock.calls.length),
    });

    expect(client.getInvoiceBySeriaNumber).toHaveBeenCalledTimes(1);
    expect(db.fiscalInvoice.update).not.toHaveBeenCalled();
    expect(res).toMatchObject({ processed: 0, stoppedByTime: true });
  });

  it("without a budget it works through the chunk as before", async () => {
    db.fiscalInvoice.findMany.mockResolvedValue([
      { id: "a", seria: "EBJ", number: "000000001", issueDate: null },
      { id: "b", seria: "EBJ", number: "000000002", issueDate: null },
    ]);
    client.getInvoiceBySeriaNumber.mockImplementation(async (_s: string, number: string) => identity(number));
    const res = await enrichFiscalInvoiceDetails({ delayMs: 0 });
    expect(res).toMatchObject({ processed: 2, stoppedByTime: false });
  });
});

describe("syncFiscalInvoices time budget", () => {
  it("archive pages are saved as they arrive; a stop skips the status refresh", async () => {
    client.listSupplierInvoices.mockResolvedValue([identity("000000100")]);
    let soapCalls = 0;
    client.searchInvoices.mockImplementation(async () => {
      soapCalls++;
      return [];
    });
    // Fake SFS archive with 5 pages that honours shouldStop / onPage like the SOAP client.
    client.listArchivedInvoices.mockImplementation(
      async (opts: { shouldStop?: () => boolean; onPage?: (l: EFacturaInvoice[]) => Promise<void> }) => {
        const out: EFacturaInvoice[] = [];
        for (let page = 1; page <= 5; page++) {
          if (opts.shouldStop?.()) break;
          soapCalls++;
          const list = [identity(`00000${page}001`), identity(`00000${page}002`)];
          out.push(...list);
          await opts.onPage?.(list);
        }
        return out;
      },
    );

    // 4 searches + 2 archive pages, then the budget is spent.
    const res = await syncFiscalInvoices({ shouldStop: () => soapCalls >= 6 });

    expect(res.stoppedByTime).toBe(true);
    expect(res.archivedListed).toBe(4);
    expect(res.archivedCreated).toBe(4);
    expect(db.fiscalInvoice.create).toHaveBeenCalledTimes(4);
    expect(res.upserted).toBe(1);
    // Unfinished discovery: no «missing invoice» status pass (and no more SOAP calls).
    expect(res.statusChecked).toBe(0);
    expect(db.fiscalInvoice.findMany).not.toHaveBeenCalled();
    expect(client.getInvoiceBySeriaNumber).not.toHaveBeenCalled();
  });

  it("budget spent during the searches: no archive call at all", async () => {
    client.listSupplierInvoices.mockResolvedValue([]);
    let searches = 0;
    client.searchInvoices.mockImplementation(async () => {
      searches++;
      return [identity(`00000000${searches}`)];
    });
    client.listArchivedInvoices.mockImplementation(async (opts: { shouldStop?: () => boolean }) => {
      if (opts.shouldStop?.()) return [];
      throw new Error("archive should not be called");
    });

    const res = await syncFiscalInvoices({ shouldStop: () => searches >= 2 });
    expect(searches).toBe(2);
    expect(res).toMatchObject({ searchedListed: 2, searchedUpserted: 2, archivedListed: 0, stoppedByTime: true });
    expect(db.fiscalInvoice.upsert).toHaveBeenCalledTimes(2);
  });
});

describe("syncFiscalInvoices when a list does not answer", () => {
  const aborted = () => new Error("This operation was aborted");
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    client.listSupplierInvoices.mockResolvedValue([]);
    client.searchInvoices.mockResolvedValue([identity("000000001")]);
    client.listArchivedInvoices.mockResolvedValue([identity("000000002")]);
    db.fiscalInvoice.findMany.mockResolvedValue([]);
  });

  it("accepted list times out: search, archive and the status refresh still run", async () => {
    client.listSupplierInvoices.mockRejectedValue(aborted());
    const res = await syncFiscalInvoices();
    expect(res).toMatchObject({ fetched: 0, searchedListed: 4, archivedListed: 1, stoppedByTime: false, failedLists: ["accepted"] });
    expect(db.fiscalInvoice.findMany).toHaveBeenCalled();
  });

  it("one search fails: the rest is saved, the status refresh is skipped", async () => {
    client.searchInvoices.mockRejectedValueOnce(aborted());
    const res = await syncFiscalInvoices();
    expect(res).toMatchObject({ searchedListed: 3, archivedListed: 1, stoppedByTime: false, failedLists: ["search"] });
    expect(db.fiscalInvoice.findMany).not.toHaveBeenCalled();
  });

  it("archive fails: searches are kept, the status refresh is skipped", async () => {
    client.listArchivedInvoices.mockRejectedValue(aborted());
    const res = await syncFiscalInvoices();
    expect(res).toMatchObject({ searchedListed: 4, archivedListed: 0, failedLists: ["archive"] });
    expect(db.fiscalInvoice.findMany).not.toHaveBeenCalled();
  });

  it("every search fails: an error, even when the archive answered (its rows are saved)", async () => {
    client.searchInvoices.mockRejectedValue(aborted());
    await expect(syncFiscalInvoices()).rejects.toThrow("e-Factura не отдала списки продаж: нет ответа вовремя");
    expect(db.fiscalInvoice.create).toHaveBeenCalledTimes(1);
  });

  it("nothing answers: an error", async () => {
    client.listSupplierInvoices.mockRejectedValue(aborted());
    client.searchInvoices.mockRejectedValue(new Error("HTTP 500"));
    client.listArchivedInvoices.mockRejectedValue(aborted());
    await expect(syncFiscalInvoices()).rejects.toThrow("HTTP 500");
  });
});

describe("SOAP archive paging", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("hands each page to onPage and starts no page after shouldStop", async () => {
    let page = 0;
    const fetchMock = vi.fn(async () => {
      page++;
      const xml = `<GetArchivedInvoicesResult><Results><Invoice><Seria>EBJ</Seria><Number>${page}</Number><InvoiceStatus>8</InvoiceStatus></Invoice></Results></GetArchivedInvoicesResult>`;
      return new Response(xml, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const soap = createSoapEFacturaClient({ endpoint: "http://sfs.test/invalid", username: "u", password: "p" });
    const pages: string[][] = [];

    const all = await soap.listArchivedInvoices({
      shouldStop: () => fetchMock.mock.calls.length >= 2,
      onPage: async (list) => {
        pages.push(list.map((i) => i.number));
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(pages).toEqual([["1"], ["2"]]);
    expect(all.map((i) => i.number)).toEqual(["1", "2"]);
  });
});
