import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  duplicateClientLabel,
  normalizeIdno,
  phoneMatchKey,
  pickDuplicateClient,
  pickRegisterClient,
  type DuplicateCandidate,
} from "./clientDuplicates";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({ studioCustomer: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { findDuplicateClient } from "./clientDuplicatesServer";

const lastory: DuplicateCandidate = {
  id: "c-lastory",
  kind: "LEGAL",
  companyName: "LASTORY BRAND S.R.L.",
  personName: "Ion",
  phone: "+373 69 123 456",
  phoneNormalized: "37369123456",
  companyIdno: "1024600059715",
  isDealer: false,
};
const person: DuplicateCandidate = {
  id: "c-person",
  kind: "INDIVIDUAL",
  companyName: null,
  personName: "Maria",
  phone: "078 000 111",
  phoneNormalized: "078000111",
  companyIdno: null,
  isDealer: false,
};

describe("normalizeIdno", () => {
  it("keeps digits only", () => {
    expect(normalizeIdno(" 1024 600-059 715 ")).toBe("1024600059715");
  });
  it("is null for empty / too short", () => {
    expect(normalizeIdno("")).toBeNull();
    expect(normalizeIdno(null)).toBeNull();
    expect(normalizeIdno("-")).toBeNull();
    expect(normalizeIdno("12")).toBeNull();
  });
});

describe("phoneMatchKey", () => {
  it("drops one 373 or 0 prefix", () => {
    expect(phoneMatchKey("37369123456")).toBe("69123456");
    expect(phoneMatchKey("069123456")).toBe("69123456");
    expect(phoneMatchKey("69123456")).toBe("69123456");
  });
  it("is null for empty / too short", () => {
    expect(phoneMatchKey(null)).toBeNull();
    expect(phoneMatchKey("0123")).toBeNull();
  });
});

describe("pickDuplicateClient", () => {
  const pool = [person, lastory];

  it("matches IDNO regardless of spacing", () => {
    const m = pickDuplicateClient(pool, { companyIdno: "1024 6000 5971 5" });
    expect(m?.field).toBe("idno");
    expect(m?.existing.id).toBe("c-lastory");
    expect(m?.existing).not.toHaveProperty("phoneNormalized");
  });

  it("matches phone only within the same kind", () => {
    expect(pickDuplicateClient(pool, { kind: "LEGAL", phoneNormalized: "078000111" })).toBeNull();
    expect(pickDuplicateClient(pool, { kind: "INDIVIDUAL", phoneNormalized: "069123456" })).toBeNull();
    expect(pickDuplicateClient(pool, { kind: "INDIVIDUAL", phoneNormalized: "37378000111" })).toMatchObject({
      field: "phone",
      existing: { id: "c-person" },
    });
    expect(pickDuplicateClient(pool, { kind: "LEGAL", phoneNormalized: "069123456" })).toMatchObject({
      field: "phone",
      existing: { id: "c-lastory" },
    });
  });

  it("without kind matches phone across kinds and prefixes", () => {
    expect(pickDuplicateClient(pool, { phoneNormalized: "069123456" })).toMatchObject({
      field: "phone",
      existing: { id: "c-lastory" },
    });
    expect(pickDuplicateClient(pool, { phoneNormalized: "37378000111" })).toMatchObject({
      field: "phone",
      existing: { id: "c-person" },
    });
  });

  it("prefers IDNO over phone", () => {
    const m = pickDuplicateClient(pool, { phoneNormalized: "078000111", companyIdno: "1024600059715" });
    expect(m).toMatchObject({ field: "idno", existing: { id: "c-lastory" } });
  });

  it("skips the record being edited", () => {
    expect(
      pickDuplicateClient(pool, { companyIdno: "1024600059715", phoneNormalized: "37369123456", excludeId: "c-lastory" }),
    ).toBeNull();
  });

  it("returns null without a match or without input", () => {
    expect(pickDuplicateClient(pool, { companyIdno: "1003600000001", phoneNormalized: "060999888" })).toBeNull();
    expect(pickDuplicateClient(pool, {})).toBeNull();
  });
});

describe("duplicateClientLabel", () => {
  it("shows company for legal, person for individual", () => {
    expect(duplicateClientLabel(lastory)).toBe("LASTORY BRAND S.R.L.");
    expect(duplicateClientLabel(person)).toBe("Maria");
  });
});

describe("findDuplicateClient", () => {
  beforeEach(() => db.studioCustomer.findMany.mockReset());

  it("does not query without phone or IDNO", async () => {
    expect(await findDuplicateClient({ phoneNormalized: null, companyIdno: "  " })).toBeNull();
    expect(db.studioCustomer.findMany).not.toHaveBeenCalled();
  });

  it("queries IDNO holders + phone suffix, excluding self", async () => {
    db.studioCustomer.findMany.mockResolvedValue([lastory]);
    const m = await findDuplicateClient({
      phoneNormalized: "069123456",
      companyIdno: "1024600059715",
      excludeId: "c-new",
    });
    expect(m).toMatchObject({ field: "idno", existing: { id: "c-lastory" } });
    const arg = db.studioCustomer.findMany.mock.calls[0][0];
    expect(arg.where.OR).toEqual([
      { companyIdno: { not: null } },
      { phoneNormalized: { endsWith: "69123456" } },
    ]);
    expect(arg.where.NOT).toEqual({ id: "c-new" });
  });
});

describe("pickRegisterClient (cabinet self-registration)", () => {
  const dealer = { id: "d", kind: "LEGAL", phoneNormalized: "061199436", companyIdno: "1018600041520" };
  const person = { id: "p", kind: "INDIVIDUAL", phoneNormalized: "37369123456", companyIdno: null };
  const pool = [dealer, person];

  it("links by phone in another format (+373 vs 0) within the same kind", () => {
    expect(pickRegisterClient(pool, { kind: "LEGAL", phoneNormalized: "37361199436" })).toEqual({ action: "link", client: dealer });
    expect(pickRegisterClient(pool, { kind: "INDIVIDUAL", phoneNormalized: "069123456" })).toEqual({ action: "link", client: person });
  });

  it("links by IDNO + phone, IDNO typed with spaces", () => {
    expect(
      pickRegisterClient(pool, { kind: "LEGAL", phoneNormalized: "+37361199436".replace(/\D/g, ""), companyIdno: "1018 600 041 520" }),
    ).toEqual({ action: "link", client: dealer });
  });

  it("IDNO alone (other phone) never links: conflict", () => {
    expect(pickRegisterClient(pool, { kind: "LEGAL", phoneNormalized: "060000111", companyIdno: "1018600041520" })).toEqual({
      action: "idno_conflict",
      client: dealer,
    });
  });

  it("a dealer company card registered as a person still links by phone", () => {
    expect(pickRegisterClient(pool, { kind: "INDIVIDUAL", phoneNormalized: "37361199436" })).toEqual({ action: "link", client: dealer });
  });

  it("other-kind phone match with a different IDNO creates a new card", () => {
    expect(pickRegisterClient(pool, { kind: "INDIVIDUAL", phoneNormalized: "061199436", companyIdno: "1003600000001" })).toEqual({
      action: "create",
    });
  });

  it("prefers the same kind and the oldest card; nothing matching → create", () => {
    const older = { ...person, id: "p-old" };
    expect(pickRegisterClient([dealer, older, person], { kind: "INDIVIDUAL", phoneNormalized: "69123456" })).toEqual({
      action: "link",
      client: older,
    });
    expect(pickRegisterClient(pool, { kind: "INDIVIDUAL", phoneNormalized: "060999888" })).toEqual({ action: "create" });
  });
});
