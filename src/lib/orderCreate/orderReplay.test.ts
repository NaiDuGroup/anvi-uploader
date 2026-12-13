import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { OrderSubmission, isPublicTokenTaken, orderPublicToken } from "./orderReplay";

describe("order token of a submission", () => {
  const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
  it("is the same for the same id, unrelated to it by sight, and random without one", () => {
    const token = orderPublicToken(id);
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(orderPublicToken(id.toUpperCase())).toBe(token);
    expect(orderPublicToken("7c9e6679-7425-40de-944b-e07fc1f90ae8")).not.toBe(token);
    expect(token).not.toContain(id.slice(0, 8));
    // Every attempt of one submission has its own; the first is as it always was.
    expect(orderPublicToken(id, 0)).toBe(token);
    expect(new Set(Array.from({ length: 50 }, (_, n) => orderPublicToken(id, n))).size).toBe(50);
    expect(new OrderSubmission().publicToken).not.toBe(new OrderSubmission().publicToken);
  });
  it("knows only the token's unique index", () => {
    const err = (code: string, target: unknown) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "6", meta: { target } });
    expect(isPublicTokenTaken(err("P2002", ["public_token"]))).toBe(true);
    expect(isPublicTokenTaken(err("P2002", "orders_public_token_key"))).toBe(true);
    expect(isPublicTokenTaken(err("P2002", ["order_number"]))).toBe(false);
    expect(isPublicTokenTaken(err("P2003", ["public_token"]))).toBe(false);
    expect(isPublicTokenTaken(new Error("public_token"))).toBe(false);
  });
});
