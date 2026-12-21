/**
 * «Would leaving this page lose something?» — for links that appear by
 * themselves (the notice's «Ответить»), not for ones the user went to click.
 *
 * Two answers together:
 * - {@link isEditorPage}: pages that are a form, a wizard or an editor. Their
 *   work is not only in text fields (steps already left, files, drawings), so
 *   they count from the start;
 * - {@link pageHoldsInput}: anywhere else, a field the user changed that is
 *   still on the page, or an open dialog (receipts, stock cards, layouts…).
 */

const EDITOR_PAGES: readonly RegExp[] = [
  // Order wizard and invoices.
  /^\/admin\/(orders|invoices)\/(new|[^/]+\/edit)$/,
  // Stock: stocktake, sale prices, an incoming invoice, an import, print prices and norms, reference lists.
  /^\/admin\/stock\/(stocktake|prices|categories|printers|dtf|ink)$/,
  /^\/admin\/stock\/(incoming-invoices|imports|print|c)\/[^/]+$/,
  /^\/admin\/(mug|notebook|pen)-catalog$/,
  /^\/admin\/(large-format-materials|sheet-papers)$/,
  // Bookkeeping: a purchase, matching, reconciliation, a settlement card.
  /^\/admin\/bookkeeping\/purchases\/[^/]+$/,
  /^\/admin\/bookkeeping\/(reconciliation|questions)$/,
  /^\/admin\/bookkeeping\/settlements\/[^/]+$/,
  // Design editor (a drawing on a canvas) and its library of pictures.
  /^\/admin\/design-studio\/[^/]+$/,
  /^\/admin\/workshop-batches$/,
  /^\/admin\/settings$/,
  /^\/admin\/shop\/promo$/,
  /^\/admin\/(shop\/)?corporate-requests\/[^/]+$/,
];

export function isEditorPage(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "");
  return EDITOR_PAGES.some((re) => re.test(path));
}

/** Fields that lose nothing: searches and filters, and the discussion composer (its draft is kept). */
const IGNORED = '[type="search"], [data-unsaved="ignore"], [data-unsaved="ignore"] *';

type TextField = HTMLInputElement | HTMLTextAreaElement;

function textValueOf(el: EventTarget | null): string | null {
  if (!(el instanceof HTMLElement)) return null;
  if (el instanceof HTMLTextAreaElement) return el.value;
  if (el instanceof HTMLInputElement) {
    return ["button", "submit", "checkbox", "radio", "file", "hidden", "range", "image", "reset"].includes(el.type) ? null : el.value;
  }
  return el.isContentEditable ? (el.textContent ?? "") : null;
}

/** Changed fields → what they held before the user's first key. */
const changed = new Map<HTMLElement, string>();
let atFocus: { el: EventTarget | null; value: string } | null = null;
let installed = false;

/** Start noticing changed fields (once per page load; called by the admin shell). */
export function watchPageInput(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener(
    "focusin",
    (e) => {
      const value = textValueOf(e.target);
      atFocus = value === null ? null : { el: e.target, value };
    },
    true,
  );
  document.addEventListener(
    "input",
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || textValueOf(el) === null || changed.has(el)) return;
      changed.set(el, atFocus?.el === el ? atFocus.value : "");
    },
    true,
  );
}

/** A changed field still on the page, or an open dialog of the page. */
export function pageHoldsInput(): boolean {
  for (const [el, before] of [...changed]) {
    if (!el.isConnected) {
      changed.delete(el);
      continue;
    }
    const value = textValueOf(el as TextField);
    if (value !== null && value.trim() !== "" && value !== before && !el.matches(IGNORED)) return true;
  }
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')].some(
    (d) => !d.closest('[data-unsaved="ignore"]') && d.getClientRects().length > 0,
  );
}
