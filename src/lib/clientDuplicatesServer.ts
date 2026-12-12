import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  normalizeIdno,
  phoneMatchKey,
  pickDuplicateClient,
  pickRegisterClient,
  type DuplicateClientMatch,
  type RegisterClientDecision,
} from "@/lib/clientDuplicates";

const CANDIDATE_SELECT = {
  id: true,
  kind: true,
  companyName: true,
  personName: true,
  phone: true,
  phoneNormalized: true,
  companyIdno: true,
  isDealer: true,
} satisfies Prisma.StudioCustomerSelect;

/**
 * Existing client with the same IDNO (digits compared, spaces / dashes ignored)
 * or the same phone (local part) on a client of the same kind. `excludeId` = the client
 * being edited. No DB unique constraint exists (prod may already hold dupes),
 * so create / edit routes call this before writing.
 */
export async function findDuplicateClient(input: {
  kind?: string | null;
  phoneNormalized?: string | null;
  companyIdno?: string | null;
  excludeId?: string | null;
}): Promise<DuplicateClientMatch | null> {
  const idno = normalizeIdno(input.companyIdno);
  const phone = phoneMatchKey(input.phoneNormalized);
  const or: Prisma.StudioCustomerWhereInput[] = [];
  // IDNOs are stored as typed: a few hundred legal clients, so compare digits in JS
  // instead of guessing every spacing in SQL.
  if (idno) or.push({ companyIdno: { not: null } });
  if (phone) {
    or.push({
      phoneNormalized: { endsWith: phone },
      ...(input.kind ? { kind: input.kind } : {}),
    });
  }
  if (or.length === 0) return null;

  const candidates = await prisma.studioCustomer.findMany({
    where: {
      OR: or,
      ...(input.excludeId ? { NOT: { id: input.excludeId } } : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: CANDIDATE_SELECT,
  });
  return pickDuplicateClient(candidates, input);
}

const REGISTER_CANDIDATE_SELECT = {
  id: true,
  kind: true,
  phoneNormalized: true,
  companyIdno: true,
  email: true,
} satisfies Prisma.StudioCustomerSelect;

type RegisterCandidateRow = Prisma.StudioCustomerGetPayload<{ select: typeof REGISTER_CANDIDATE_SELECT }>;

/**
 * Existing client a cabinet self-registration should be attached to (see
 * {@link pickRegisterClient}): IDNO and phone in any format, oldest first.
 */
export async function findRegisterClient(input: {
  kind: string;
  phoneNormalized: string | null;
  companyIdno?: string | null;
}): Promise<RegisterClientDecision<RegisterCandidateRow>> {
  const idno = normalizeIdno(input.companyIdno);
  const phone = phoneMatchKey(input.phoneNormalized);
  const or: Prisma.StudioCustomerWhereInput[] = [];
  if (idno) or.push({ companyIdno: { not: null } });
  if (phone) or.push({ phoneNormalized: { endsWith: phone } });
  if (or.length === 0) return { action: "create" };
  const candidates = await prisma.studioCustomer.findMany({
    where: { OR: or },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: REGISTER_CANDIDATE_SELECT,
  });
  return pickRegisterClient(candidates, input);
}

/** A login (any role) whose phone is this one in any format («+373…» = «0…»). */
export async function findUserByPhone(phoneNormalized: string): Promise<{ id: string } | null> {
  const phone = phoneMatchKey(phoneNormalized);
  if (!phone) {
    return prisma.user.findUnique({ where: { phoneNormalized }, select: { id: true } });
  }
  const users = await prisma.user.findMany({
    where: { phoneNormalized: { endsWith: phone } },
    select: { id: true, phoneNormalized: true },
  });
  return users.find((u) => phoneMatchKey(u.phoneNormalized) === phone) ?? null;
}

/** Body of the 409 response the client form understands. */
export function duplicateClientResponseBody(match: DuplicateClientMatch) {
  return { error: "duplicate_client" as const, field: match.field, existing: match.existing };
}
