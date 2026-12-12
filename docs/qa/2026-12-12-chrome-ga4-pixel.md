# QA 2026-12-12 — GA4 + Meta Pixel behind cookie banner (Chrome, manual)

- Branch `feat/ga4-meta-pixel` @ `0f398690`, worktree `wt-analytics`. No code changes made.
- Build: `NEXT_PUBLIC_GA4_ID=G-TEST123 NEXT_PUBLIC_META_PIXEL_ID=1234567890 npm run build`, `next start -p 3456`.
- DB: throwaway `printupload_ga4` (localhost:5436). R2 = `local-dev`, e-Factura off, no Telegram/e-mail env.
- For the online-payment cases the server was restarted with `SHOP_PAYMENT_MODE=test` and
  `company_profiles.shop_pay_on_delivery` was set to `false` in the throwaway DB (restored to `true` afterwards).
- Owner's Chrome, one new tab (closed at the end). Requests seen with `read_network_requests` / Performance API;
  `dataLayer`, `fbq` calls captured by hooking `dataLayer.push` / `fbq.callMethod`.
- Vitest: `src/lib/shop/analytics`, `thirdPartyAnalytics.test.ts`, `englishShop.test.ts` — 81/81 pass.

Test orders created (throwaway DB): **12424** (no consent, pickup, 520 lei), **12425** (consent, courier Chișinău,
1 267 lei), **12426** (consent, pickup, 280 lei), **12427** (consent, online test payment, 280 lei, paid via the
local test-pay stub). Name «QA Test», phone 060000000, e-mail qa@example.test.

Totals: **51 PASS, 3 FAIL, 7 NOTE** (61 cases; #35 DNT/GPC is a simulated PASS).

## FAILs

| # | Severity | What | Steps |
|---|---|---|---|
| F1 | **High** (privacy) | Meta Pixel sends the **login magic-link token** to facebook.com. `pixelBlockedPath` only checks the path, and the Pixel's `dl` is the raw URL with query. `/shop/cont/verifica?token=…` (e-mail login link, token still valid while the page is shown: «one click trades the token») → `facebook.com/tr?ev=PageView&dl=…verifica?token=<TOKEN>`. Same mechanism for `/shop/tester?token=…` (admin tester link, by code) and `/shop/cont?next=/cont/comenzi/<n>` (account order number, low). GA is clean (query dropped by `safePageLocation`). | Accept cookies → open `/shop/cont/verifica?token=QAFAKELOGINTOKEN999` → facebook.com/tr PageView request contains the token in `dl`. |
| F2 | **Medium** (privacy) | Meta Pixel `rl` (referrer) carries the **order token**. `/comanda/<token>` itself is blocked, but the *next* full page load has `document.referrer = …/comanda/<token>` and fbevents sends it as `rl`. Happens on any full navigation away from the order page (reload of another page, open-in-new-tab, language switch that reloads, back from Paynet etc.). GA is clean (`safeReferrer` → `/comanda/:token`). | Accept → open an order page `/shop/comanda/<token>` → `location.href='/shop'` → facebook.com/tr PageView has `rl=http://…/shop/comanda/<TOKEN>`. Fix idea: `Referrer-Policy: origin` (or `<meta name="referrer" content="origin">`) on `/comanda/*`, `/cont/*`, `/pay/*`, `/tester`; and skip the Pixel when the URL has a query with `token` (or send no Pixel on any URL with an unknown query). |
| F3 | **Medium** (ads data) | **Meta rejects currency MDL.** fbevents logs `[Meta Pixel] - Parameter 'currency' is invalid for event 'Purchase'.` for every Purchase (same call with `EUR` → no warning). The purchase value in Meta will be ignored / flagged, so ROAS and value optimisation do not work. AddToCart/InitiateCheckout do not warn but the value is equally unusable. | Accept → place an order → console warning from fbevents.js. Fix needs an owner decision: convert to EUR/USD (fixed or daily rate) for the Pixel only, keep MDL in GA4 (GA4 accepts ISO codes; verify in DebugView). |

## Case table

| # | Area | Case | Result | Evidence / note |
|---|---|---|---|---|
| 1 | Banner | Shows on `/shop` (fresh storage) | PASS | `[data-cookie-banner]`, bottom-left |
| 2 | Banner | Shows on category `/shop/cani` | PASS | |
| 3 | Banner | Shows on product `/shop/p/cana-alba`, `/shop/p/carti-de-vizita` | PASS | |
| 4 | Banner | Shows on `/shop/cos` | PASS | |
| 5 | Banner | Shows on `/shop/checkout` | PASS | |
| 6 | Banner | Shows on `/shop/companii` | PASS | |
| 7 | Banner | Shows on `/shop/confidentialitate` | PASS | |
| 8 | Banner | Not on `/` (uploader) | PASS | no banner, 0 third-party requests |
| 9 | Banner | Not on `/admin/login` | PASS | |
| 10 | Banner | Not on `/cabinet` (→ `/cabinet/login`) | PASS | |
| 11 | Banner | Not on `/mug` | PASS | |
| 12 | Banner | Not on `/track/abc` | PASS | |
| 13 | Banner | No hydration errors / console errors (shop pages, unknown + granted) | PASS | console clean except F3 warning |
| 14 | Banner | No layout shift from banner | PASS | `position:fixed`; CLS 0.025 on product page, sources are page DIVs, not the banner |
| 15 | i18n | RO texts | PASS | «Cookie-uri» / «Accept» / «Refuz» / «Detalii» / «Setări cookie» |
| 16 | i18n | RU texts (header language menu) | PASS | «Принять» / «Отказаться» / «Подробнее» / «Настройки cookie» |
| 17 | i18n | EN texts | PASS | «Accept» / «Decline» / «Details» / «Cookie settings» |
| 18 | i18n | No raw keys visible | PASS | |
| 19 | UI | Both buttons equal weight | PASS | same style, 189×44 desktop, 155×44 mobile, white/ink, bold |
| 20 | UI | Banner covers footer links on desktop | NOTE | at page bottom (1728×913) it covers footer «Despre noi», «Livrare și plată» and the RO/RU/EN footer switch until a choice is made; header language menu still works. Low. |
| 21 | UI | Banner covers part of hero / first CTA on `/shop` desktop | NOTE | expected for a corner banner; low |
| 22 | A11y | Tab reaches «Detalii» → «Accept» → «Refuz», focus ring visible | PASS | `:focus-visible`, 2px solid outline |
| 23 | A11y | Enter on «Refuz» works | PASS | stored `denied`, banner gone |
| 24 | A11y | Banner is last in DOM; focus after choice | NOTE | keyboard user tabs through ~36 controls before reaching it; after a choice focus drops to `<body>`. Low. |
| 25 | Link | «Detalii» opens `/shop/confidentialitate` | PASS | |
| 26 | Legal | Privacy page vs. banner | NOTE | page still says «Nu folosim cookie-uri de analiză sau publicitate și nici servicii de analiză ale terților.» — **launch blocker**, already listed in `docs/analytics-ga4-meta.md` §5 |
| 27 | Consent | «Refuz» persists across reload / pages | PASS | |
| 28 | Consent | «Accept» persists in a new tab | PASS | new tab: no banner, gtag defined, page_view sent |
| 29 | Consent | «Setări cookie» reopens banner | PASS | |
| 30 | Consent | Accept → «Setări cookie» → Refuz: page reloads, no scripts, GA cookies removed | PASS | nav type `reload`, 0 scripts, 2 → 0 `_ga*` cookies, no google/facebook requests on next pages |
| 31 | Consent | Refuz → zero requests to googletagmanager / google-analytics / facebook.net / facebook.com | PASS | across home, product, add to cart, cart, checkout, order 12424, order page |
| 32 | Consent | Accept → scripts load once; consent default denied → update granted in dataLayer | PASS | `consent default` (denied, wait 500) → `consent update` granted → `js` → `config send_page_view:false, allow_google_signals:false` |
| 33 | Consent | Scripts not duplicated on client navigation / re-accept via settings | PASS | 1× gtag.js, 1× fbevents.js; re-accept sends no extra page_view |
| 34 | Consent | Accept on a page replays that page's view | PASS | page_view + view_item / PageView + ViewContent right after Accept |
| 35 | DNT/GPC | GPC on + stored «granted» → optout, no banner, no «Setări cookie», no scripts | PASS (simulated) | `navigator.globalPrivacyControl` forced via JS + store emit; Chrome has no GPC toggle. Unit tests cover DNT path. |
| 36 | Events | Product page: GA `page_view` + `view_item` (item_id = slug, MDL) | PASS | no `value` / `item_category` on `/p/<slug>` pages (category unknown from path) — see N-events |
| 37 | Events | Product page: Pixel `PageView` + `ViewContent` (content_ids, content_type) | PASS | |
| 38 | Events | `/shop/printare`, `/shop/carti-de-vizita` view_item | PASS | item_category = slug |
| 39 | Events | Client navigation: exactly one page_view / PageView per navigation | PASS | /shop → /cani → product → /cos: 1 each in dataLayer and 1 tr request each |
| 40 | Events | add_to_cart T-shirt (DTF) | PASS | value 280 = «Total 280 lei», MDL; Pixel AddToCart value 280 MDL |
| 41 | Events | add_to_cart business cards 200 pcs matte | PASS | value 900 = shown 900 lei |
| 42 | Events | add_to_cart wide format banner 200×100 | PASS | value 42 = shown 42 lei |
| 43 | Events | `items[].price` = line total, `quantity` 1 | NOTE | for multi-piece lines price is the line total, not unit price; fine for revenue, odd for GA item reports. Low. |
| 44 | Events | view_cart on `/shop/cos` | PASS | currency only, no value/items (NOTE-level) |
| 45 | Events | begin_checkout / InitiateCheckout on `/shop/checkout` | PASS | currency only, no value |
| 46 | Events | begin_checkout also fires on an **empty** checkout (back button after an order) | NOTE | inflates funnel; same as first-party funnel. Low. |
| 47 | Events | Purchase, pay on delivery (order 12425) | PASS | GA `purchase` transaction_id 12425, value 1267 (incl. 45 courier) = shown total, MDL; Pixel `Purchase` value 1267, eventID 12425 |
| 48 | Events | GA purchase hit really leaves the browser (order 12426) | PASS | captured fetch to GA: `en=purchase`, `ep.transaction_id=12426`, `epn.value=280`, `cu=MDL`, no PII |
| 49 | Events | Reload order page / back to checkout → no second purchase | PASS | `anvi_tp_purchases` unchanged, no tr Purchase |
| 50 | Events | Online payment: add_payment_info / AddPaymentInfo (order 12427) | PASS | then purchase 12427 value 280 before redirect to pay page |
| 51 | Events | Paid on test pay page → back on order page, no extra purchase | PASS | |
| 52 | Events | Meta currency MDL | **FAIL F3** | |
| 53 | Privacy | `/shop/comanda/<token>`: no Pixel request; GA page_location `/shop/comanda/:token` | PASS | |
| 54 | Privacy | `/shop/pay/test?token=…`: no Pixel; GA page_location without query | PASS | |
| 55 | Privacy | `/shop/cont/comenzi/<n>` (redirects to `/shop/cont?next=…`) | NOTE (part of F1) | GA clean; Pixel `dl` holds `next=/cont/comenzi/12426` |
| 56 | Privacy | Login link token to Meta | **FAIL F1** | |
| 57 | Privacy | Order token in Pixel referrer | **FAIL F2** | |
| 58 | Privacy | Name / phone / e-mail / address in any GA or Meta request | PASS | none in tr URLs or GA payloads; no `ud[]` (autoConfig false); `dt` titles contain no names |
| 59 | Mobile | 375×812 (iframe; window resize had no effect): banner above sticky «Adaugă în coș» bar and bottom nav, buttons 155×44 | PASS | banner 565–732 px, bottom nav from 753 px; banner covers ~20% of the screen incl. size steppers until a choice |
| 60 | Regression | Uploader `/` loads normally, no banner, no third-party requests | PASS | |
| 61 | Regression | Storefront without consent: add to cart + checkout + order 12424 work | PASS | |


## Other notes / could not test

- **Enhanced measurement / SPA auto-tracking with real IDs.** With fake IDs Google/Meta return generic configs, so I could
  not see whether GA4 «page changes based on browser history» (docs already say to turn it off) or Meta's automatic
  PageView on `pushState` add duplicate page views. No duplicates were observed with the fake IDs. With a real Pixel,
  consider `fbq.disablePushState = true` before `init`, otherwise Meta may also auto-fire PageView on client navigation
  to `/cont/comenzi/<n>`, bypassing `pixelBlockedPath`.
- GA4 acceptance of `MDL`: not verifiable with a fake ID — check in DebugView after launch.
- Real Paynet sandbox redirect not tested (no Paynet env locally); the local `test` provider was used instead.
- DNT/GPC tested by forcing `navigator.globalPrivacyControl` at runtime (Chrome has no GPC switch); DNT path covered by unit tests.
- Mobile tested in a 375 px iframe (desktop UA); real phone UA/touch not tested.
