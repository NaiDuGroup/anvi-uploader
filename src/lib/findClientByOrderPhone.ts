import { prisma } from "@/lib/prisma";
import { phoneAccountVariants } from "@/lib/phoneNormalize";
import { normalizedPhoneForDb } from "@/lib/studioClient";

/** A number of another country: 8 digits of it are no Moldovan local number. */
const FOREIGN = /^\s*\+(?!\s*373)/;

/** Digit forms the phone of an order may be stored under on a client, as typed first. «+40…» is matched as typed only. */
export function orderPhoneVariants(phone: string): string[] {
  const digits = normalizedPhoneForDb(phone);
  if (!digits) return [];
  return FOREIGN.test(phone) ? [digits] : phoneAccountVariants(digits);
}

/** The studio client an order is linked to by its phone: stored as typed, else in another form of the same number; the oldest first. */
export async function findClientIdByOrderPhone(phone: string): Promise<string | null> {
  const variants = orderPhoneVariants(phone);
  if (variants.length === 0) return null;
  const rows = await prisma.studioCustomer.findMany({
    where: { phoneNormalized: { in: variants } },
    select: { id: true, phone: true, phoneNormalized: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return (rows.find((r) => r.phoneNormalized === variants[0]) ?? rows.find((r) => !FOREIGN.test(r.phone ?? "")))?.id ?? null;
}
