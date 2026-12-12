# QA 2026-12-12 — GA4 + Meta Pixel, re-check after fixes (Chrome, manual)

- Branch `feat/ga4-meta-pixel` @ `1ea6b93c`. No code changes. First round: `2026-12-12-chrome-ga4-pixel.md`.
- Fresh `next build --webpack` with `G-TEST123` / `1234567890` / `NEXT_PUBLIC_META_MDL_PER_EUR=19.6`,
  `next start -p 3456`, `SHOP_PAYMENT_MODE=test`. Throwaway DB `printupload_ga4`; migration
  `20261212180000_client_extra_contacts` applied there only.
- Owner's Chrome, own tab. Evidence: network log, Performance API, and a page hook on `fetch` / `sendBeacon` /
  XHR / image `src` that kept URLs and bodies in sessionStorage across navigations.

**Result: 0 FAIL. All 10 areas PASS; F1, F2, F3 from round one are fixed. 6 low notes.**

Test orders (throwaway DB): 12430 (refused, courier, 435), 12431 (accepted, pay on delivery, courier, 435),
12432 (accepted, test online payment, paid, 130), 12433 (accepted, test online payment, left unpaid, 260),
12434 (after Accept → Refuz, pickup, 130).

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | F1 `/shop/cont/verifica?token=…` | PASS | no Pixel hit; token in no Google/Meta URL or body; GA `dl=/shop/cont/verifica` |
| 1 | F1 `/shop/tester?token=…` | PASS | server redirects (303) to `/shop`; Pixel fires there with clean `dl`, empty `rl`. Tested with an invalid token |
| 1 | F1 `/shop/cont/comenzi/<n>` → `/shop/cont?next=…` | PASS | no Pixel; GA `dl=/shop/cont`; number not sent |
| 1 | Unknown query `?foo=SECRETFOO` | PASS | no Pixel; GA without the parameter |
| 1 | `?utm_source=qa&fbclid=FB123` | PASS | PageView + page_view, both keep the attribution parameters |
| 2 | F2 order page → full load `/shop` | PASS | `document.referrer` = origin only; `rl=http://localhost:3456/`; no token |
| 2 | F2 client navigation to order page → full load `/shop/cani` | PASS | same |
| 2 | F2 order page → Back (full load and in-app history) | PASS | no token in any URL or body |
| 2 | Order page itself | PASS | no Pixel; GA `dl=/shop/comanda/:token` |
| 3 | F3 AddToCart / InitiateCheckout | PASS | 390 MDL → 19.9 EUR; 130 → 6.63 EUR |
| 3 | F3 Purchase | PASS | 435 → 22.19; 130 → 6.63; 260 → 13.27 EUR; GA stays MDL |
| 3 | Meta currency warning | PASS | none for real events. Control: a hand-made `Purchase` in MDL did raise the warning, so the check works |
| 4 | Pay on delivery (12431): one Purchase, one `purchase` | PASS | GA `en=purchase`, `transaction_id=12431`, `value=435`, `cu=MDL`; Pixel `eid=12431` |
| 4 | Reload / Back / Forward after the order | PASS | no second purchase |
| 4 | Online test payment (12432) | PASS | add_payment_info, then one purchase (130 MDL); nothing extra after payment |
| 5 | One PageView + one page_view per navigation | PASS | full load, client navigation, Back, Forward |
| 5 | Language switch | PASS / NOTE | no reload and no address change, so 0 page views (N1) |
| 5 | Pixel silent on sensitive pages | PASS | order, account, login link, `/pay/test`, `/comenzi` |
| 6 | Quantity 3 | PASS | price 130 × 3 = value 390 |
| 6 | view_cart, begin_checkout | PASS | value 390, items, MDL; InitiateCheckout `num_items=3` |
| 6 | Empty checkout (direct and Back after an order) | PASS | page views only |
| 7 | Desktop size (1440×900 iframe) | PASS | 380×130 px, 3.8 % of the screen; all 14 footer controls clear of it at page end |
| 7 | Keyboard | PASS | Tab 1 skip link, 2 Details, 3 Accept, 4 Refuz; Enter works on both; focus moves to `#shop-main`; focus ring visible |
| 7 | Mobile 375×667 (iframe) | PASS | banner y 420–587; sticky bar from 594, bottom nav from 608; buttons 155×44 |
| 7 | RO / RU / EN | PASS | all three texts shown, no raw keys |
| 8 | Refuz through the funnel, order 12430 | PASS | 0 Google / Meta requests |
| 8 | Accept → «Setări cookie» → Refuz, then order 12434 | PASS | page reloads, `_ga*` cookies gone, 0 requests |
| 9 | Name, phone, e-mail, address | PASS | in no captured URL or body |
| 10 | `/`, `/admin/login`, `/cabinet/login`, `/mug` | PASS | no banner, 0 third-party requests (consent granted and unknown) |
| 10 | Referrer-Policy (curl) | PASS | app pages, incl. `Host: print.anvi.md`: `strict-origin-when-cross-origin`; `/shop/**` and everything on `Host: anvi.md`: `strict-origin` |
| 10 | Console | PASS | no errors or hydration warnings while console tracking was on |

Vitest (analytics, storefront, shop components): 476/476.

## Notes (low)

- N1. Switching the language from the header menu sends no page view (same address, no reload).
- N2. GA `purchase` leaves the browser at the moment the page unloads, not before: in 12433 the request was made
  1 ms before `pagehide`, so the checkout waits its full 600 ms limit. It uses `keepalive`. Chrome's extension log does
  not list it. A copy sent to a local listener with the same options arrived complete; Google's own receipt was not observed.
- N3. `transport_type: "beacon"` is passed as an event parameter, so GA receives it as a custom parameter
  `ep.transport_type`. Harmless.
- N4. On mobile the «Adăugat în coș» message covers the banner's two buttons while it is shown.
- N5. After «Setări cookie» focus stays on the footer link while the banner opens near the start of the page, so a
  keyboard user has to go back up to it.
- N6. Links with `?lang=…` (e-mails) keep the Pixel silent on that first page, by design of the query rule.

Still a launch blocker from round one, not re-tested: the privacy policy text (docs/analytics-ga4-meta.md §5).

## Simulated or not tested

- Desktop and mobile sizes: same-origin iframes (window resize has no effect). No real phone.
- File upload and most link / form clicks were done by script; keyboard checks and most add-to-cart clicks were real input.
- `Host: anvi.md`: headers by curl only. Analytics on anvi.md's root paths (`/comanda/…`) was not run in Chrome, only unit tests.
- Fake IDs: no DebugView / Events Manager confirmation, no GA4 enhanced measurement or real Pixel settings.
- Real Paynet redirect, a valid tester link, a signed-in customer account, DNT / GPC: not tested in this round.
