/**
 * «Кто создал» / «Клиент / дилер» filters of the admin orders list: query-param
 * parsing shared by the API routes and the client store. No Prisma here, so
 * the browser bundle can import it; the SQL lives in `orderOwnerFilterSql.ts`.
 *
 * `createdBy` param: `mine` | `dealers` | `shop` | `guests` | <user uuid>.
 * `client` param:    `dealers` | <client uuid>.
 * Anything else is ignored (= no filter).
 */

export type OrderCreatedByFilter =
  | { kind: "mine" }
  | { kind: "user"; userId: string }
  /** Orders placed in the cabinet by a dealer portal user. */
  | { kind: "dealers" }
  /** Storefront (anvi.md) orders: `source = 'shop'`. */
  | { kind: "shop" }
  /** Walk-in uploader: no author (`created_by IS NULL`) and not a storefront order. */
  | { kind: "guests" };

export type OrderClientFilter =
  | { kind: "dealers" }
  | { kind: "client"; clientId: string };

/** `users.id` / `clients.id` are Prisma `uuid()` strings. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

const CREATED_BY_KEYWORDS = ["mine", "dealers", "shop", "guests"] as const;

/**
 * `createdBy` query param → filter. The legacy `onlyMine=true` (old clients,
 * old bookmarks) maps to «Мои» when no `createdBy` is given.
 */
export function parseCreatedByParam(
  raw: string | null | undefined,
  legacyOnlyMine = false,
): OrderCreatedByFilter | null {
  const value = raw?.trim() ?? "";
  if (value) {
    if ((CREATED_BY_KEYWORDS as readonly string[]).includes(value)) {
      return { kind: value as "mine" | "dealers" | "shop" | "guests" };
    }
    if (isUuid(value)) return { kind: "user", userId: value.toLowerCase() };
  }
  return legacyOnlyMine ? { kind: "mine" } : null;
}

export function parseClientParam(raw: string | null | undefined): OrderClientFilter | null {
  const value = raw?.trim() ?? "";
  if (!value) return null;
  if (value === "dealers") return { kind: "dealers" };
  if (isUuid(value)) return { kind: "client", clientId: value.toLowerCase() };
  return null;
}

/** Normalised param value ("" = no filter) — what the store keeps and puts in the URL. */
export function normalizeCreatedByParam(raw: string | null | undefined): string {
  const f = parseCreatedByParam(raw);
  if (!f) return "";
  return f.kind === "user" ? f.userId : f.kind;
}

export function normalizeClientParam(raw: string | null | undefined): string {
  const f = parseClientParam(raw);
  if (!f) return "";
  return f.kind === "client" ? f.clientId : f.kind;
}
