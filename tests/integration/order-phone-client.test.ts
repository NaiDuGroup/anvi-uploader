/**
 * The client an order is linked to by its phone, however it is typed
 * (`findClientByOrderPhone.ts`). Against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { findClientIdByOrderPhone } from "@/lib/findClientByOrderPhone";

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(path.resolve(__dirname, "../../.env"), "utf8"))?.[1] ?? "";
  } catch {
    return "";
  }
}
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl());
const STAMP = `${Date.now()}`.slice(-6);

describe.skipIf(!isLocalDb)("client of an order by phone", () => {
  const ids: string[] = [];
  let age = 0;
  const client = async (phone: string): Promise<string> => {
    const createdAt = new Date(Date.UTC(2020, 0, (age += 1)));
    const c = await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone, phoneNormalized: phone.replace(/\D/g, ""), personName: `it phone ${STAMP}`, createdAt } });
    ids.push(c.id);
    return c.id;
  };
  afterAll(async () => void (await prisma.studioCustomer.deleteMany({ where: { id: { in: ids } } })));

  it("a Moldovan number in any form finds the client, however it is stored", async () => {
    for (const [i, stored] of ["+373", "0", ""].entries()) {
      const local = `6${i}${STAMP}`;
      const id = await client(`${stored}${local}`);
      const spaced = `${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}`;
      for (const typed of [`+373${local}`, `373${local}`, `0${local}`, local, `0 ${spaced}`, `00373${local}`, `+373 0${spaced}`]) {
        expect([stored, typed, await findClientIdByOrderPhone(typed)]).toEqual([stored, typed, id]);
      }
    }
  });

  it("the number as typed first, then the oldest of the other forms", async () => {
    const local = `65${STAMP}`;
    const older = await client(`+373${local}`);
    const exact = await client(`0${local}`);
    expect(await findClientIdByOrderPhone(`0${local}`)).toBe(exact);
    expect(await findClientIdByOrderPhone(local)).toBe(older);
  });

  it("a number of another country only as it is, and no digits at all find nobody", async () => {
    const local = `66${STAMP}`;
    const here = await client(`+373${local}`);
    const abroad = await client(`+40 7${local}`);
    const short = await client(`+67${STAMP}`);
    expect(await findClientIdByOrderPhone(`+407${local}`)).toBe(abroad);
    expect(await findClientIdByOrderPhone(`07${local}`)).toBeNull();
    expect(await findClientIdByOrderPhone(`+${local}`)).toBeNull();
    expect(await findClientIdByOrderPhone(`067${STAMP}`)).toBeNull();
    expect(await findClientIdByOrderPhone(`+67${STAMP}`)).toBe(short);
    expect(await findClientIdByOrderPhone(`0${local}`)).toBe(here);
    expect(await findClientIdByOrderPhone("нет")).toBeNull();
  });
});
