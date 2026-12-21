/**
 * Host routing for the storefront domain (edge-safe: no Node APIs).
 *
 * The same deployment serves two kinds of host:
 * - shop hosts (`SHOP_HOSTS`, default `anvi.md,www.anvi.md`): the storefront
 *   at the root (`/cani` is served by `/shop/cani`), staff / uploader pages
 *   redirect to print.anvi.md, `www.` redirects to the bare domain;
 * - every other host (print.anvi.md, previews, localhost): unchanged, the
 *   storefront stays under `/shop`.
 */

type Env = Readonly<Record<string, string | undefined>>;

export const DEFAULT_SHOP_HOSTS = "anvi.md,www.anvi.md";

/** Staff, cabinet and uploader pages: they live on print.anvi.md only. */
export const PRINT_ORIGIN = "https://print.anvi.md";

/**
 * First path segments that belong to print.anvi.md (admin, client cabinet,
 * walk-in uploader product pages, `/thermos`, `/pillow`, `/puzzle` and `/mousepad` too, approval / tracking links). The bare
 * editor paths (`/mug`, `/notebook`, `/pen`) are the exception on a shop
 * host: they open the storefront's own editor (`SHOP_EDITOR_PATHS`).
 */
export const PRINT_ONLY_SEGMENTS: ReadonlySet<string> = new Set([
  "admin",
  "cabinet",
  "approve",
  "track",
  "mug",
  "notebook",
  "pen",
  "thermos",
  "pillow",
  "puzzle",
  "mousepad",
]);

/**
 * Studio editor paths that a shop host serves with the storefront's
 * shop-mode editor (`/shop/editor/<kind>`: storefront cart, header and
 * language) instead of sending the visitor to print.anvi.md and its own
 * order flow. Only the bare path; anything below it still redirects.
 */
export const SHOP_EDITOR_PATHS: Readonly<Record<string, string>> = {
  "/mug": "/shop/editor/mug",
  "/notebook": "/shop/editor/notebook",
  "/pen": "/shop/editor/pen",
};

/** Lower-case host without the port. */
export function normalizeHost(host: string | null | undefined): string {
  return (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
}

export function parseShopHosts(env: Env = process.env): string[] {
  const raw = env.SHOP_HOSTS?.trim() ? env.SHOP_HOSTS : DEFAULT_SHOP_HOSTS;
  return raw
    .split(",")
    .map((h) => normalizeHost(h))
    .filter(Boolean);
}

export function isShopHost(host: string | null | undefined, env: Env = process.env): boolean {
  const h = normalizeHost(host);
  return h !== "" && parseShopHosts(env).includes(h);
}

/** The canonical shop host: the first configured one that is not `www.` (anvi.md). */
export function primaryShopHost(env: Env = process.env): string {
  const hosts = parseShopHosts(env);
  return hosts.find((h) => !h.startsWith("www.")) ?? hosts[0] ?? "anvi.md";
}

/** Canonical storefront origin, e.g. `https://anvi.md`. */
export function shopOrigin(env: Env = process.env): string {
  return `https://${primaryShopHost(env)}`;
}

/** Closed test: noindex + test banner, until `SHOP_LAUNCHED=1`. */
export function isShopLaunched(env: Env = process.env): boolean {
  return env.SHOP_LAUNCHED?.trim() === "1";
}

/** Base prefix of storefront links on a host: "" on a shop host, "/shop" elsewhere. */
export function shopBaseForHost(host: string | null | undefined, env: Env = process.env): "" | "/shop" {
  return isShopHost(host, env) ? "" : "/shop";
}

/**
 * A storefront link for a base. `path` is written the storefront way
 * (`/shop`, `/shop/cos`, `/shop#catalog`); on a shop host the `/shop` prefix
 * is dropped (`/`, `/cos`, `/#catalog`).
 */
export function shopHref(base: "" | "/shop", path: string): string {
  if (base === "/shop") return path;
  if (path === "/shop") return "/";
  if (path.startsWith("/shop/")) return path.slice(5);
  if (path.startsWith("/shop#") || path.startsWith("/shop?")) return `/${path.slice(5)}`;
  return path;
}

/** Storefront-relative pathname (`/shop/cos` and `/cos` → `/cos`; `/shop` → `/`). */
export function shopRelPath(pathname: string): string {
  if (pathname === "/shop") return "/";
  if (pathname.startsWith("/shop/")) return pathname.slice(5);
  return pathname || "/";
}

/** Request header (set by the middleware on shop hosts) with the clean storefront path, for the canonical URL. */
export const SHOP_PATH_HEADER = "x-shop-path";

/** Request header (shop hosts) with the `?lang=` of the address, for the canonical of that language version. */
export const SHOP_URL_LANG_HEADER = "x-shop-url-lang";

/**
 * Request header the middleware sets on `/shop/*` pages of the other hosts
 * (print.anvi.md/shop), so the root layout knows a storefront page is rendering.
 */
export const SHOP_REQUEST_HEADER = "x-shop-request";

/** Whether the request renders a storefront page (shop host, or `/shop` on another host). */
export function isShopRequest(h: { get(name: string): string | null }): boolean {
  return h.get(SHOP_PATH_HEADER) != null || h.get(SHOP_REQUEST_HEADER) === "1";
}

/** robots.txt of a shop host during the closed test. */
export const SHOP_ROBOTS_TXT = "User-agent: *\nDisallow: /\n";

/**
 * Private storefront pages kept out of crawling once launched (cart, checkout,
 * account, order pages, payment, tester link, editor). Same list as
 * `SHOP_PRIVATE_PATHS` in shopSeo.ts (those pages are also noindex; tested).
 */
export const SHOP_ROBOTS_DISALLOW: readonly string[] = ["/cos", "/checkout", "/cont", "/comenzi", "/comanda/", "/pay/", "/tester", "/editor/", "/studio/"];

/**
 * robots.txt of a shop host: everything disallowed during the closed test;
 * once launched (`SHOP_LAUNCHED=1`) the storefront is allowed and the sitemap listed.
 */
export function shopRobotsTxt(env: Env = process.env): string {
  if (!isShopLaunched(env)) return SHOP_ROBOTS_TXT;
  return [
    "User-agent: *",
    "Allow: /",
    ...SHOP_ROBOTS_DISALLOW.map((p) => `Disallow: ${p}`),
    "",
    `Sitemap: ${shopOrigin(env)}/sitemap.xml`,
    "",
  ].join("\n");
}

/**
 * Retired storefront paths → where they live now (308). The stock «Calendare»
 * category held only the MEDUS desk calendar, now in Tipografie's calendar group.
 */
export const SHOP_LEGACY_REDIRECTS: Readonly<Record<string, string>> = {
  "/calendare": "/tipografie",
};

/** The new path of a retired storefront path (`/calendare`, `/calendare/`), or null. */
export function shopLegacyRedirect(pathname: string): string | null {
  const p: string = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return SHOP_LEGACY_REDIRECTS[p] ?? null;
}

export type ShopRoute =
  | { kind: "pass" }
  | { kind: "redirect"; location: string; status: 301 | 302 | 307 | 308 }
  | { kind: "robots" }
  | { kind: "rewrite"; pathname: string }
  | { kind: "next" };

/** Paths a shop host serves as-is (API, Next assets, public files). */
function isPassThroughPath(pathname: string): boolean {
  if (pathname === "/api" || pathname.startsWith("/api/")) return true;
  if (pathname.startsWith("/_next/")) return true;
  if (pathname.startsWith("/favicon")) return true;
  // The shop sitemap is a storefront route (`/shop/sitemap.xml`, 404 until launched).
  if (pathname === "/sitemap.xml") return false;
  // Files from /public (logo.png, icon-192.png, fonts/*.woff2, *.glb, …).
  const last = pathname.slice(pathname.lastIndexOf("/") + 1);
  return last.includes(".");
}

/**
 * What a shop-host request should do. Only called for shop hosts; other
 * hosts never reach it. `search` includes the leading `?` (or is "").
 */
export function routeShopRequest(
  host: string,
  pathname: string,
  search: string,
  env: Env = process.env,
): ShopRoute {
  const h = normalizeHost(host);
  const primary = primaryShopHost(env);
  if (h !== primary && h === `www.${primary}`) {
    return { kind: "redirect", location: `https://${primary}${pathname}${search}`, status: 308 };
  }
  if (pathname === "/robots.txt") return { kind: "robots" };
  if (isPassThroughPath(pathname)) return { kind: "pass" };

  const legacy: string | null = shopLegacyRedirect(pathname);
  if (legacy) return { kind: "redirect", location: `${legacy}${search}`, status: 308 };
  const editor: string | undefined = SHOP_EDITOR_PATHS[pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname];
  if (editor) return { kind: "rewrite", pathname: editor };
  const first = pathname.split("/")[1] ?? "";
  if (PRINT_ONLY_SEGMENTS.has(first)) {
    return { kind: "redirect", location: `${PRINT_ORIGIN}${pathname}${search}`, status: 307 };
  }
  if (first === "shop") return { kind: "next" };
  return { kind: "rewrite", pathname: pathname === "/" ? "/shop" : `/shop${pathname}` };
}
