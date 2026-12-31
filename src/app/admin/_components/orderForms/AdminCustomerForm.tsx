"use client";

import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { LargeFormatCustomerType } from "@/lib/largeFormat/types";
import ClientPicker, { type ClientPickerValue } from "../ClientPicker";
import { parseAmountMdl, sanitizeMoneyInput } from "@/lib/money";
import { ORDER_STAFF_NOTES_MAX } from "@/lib/orderNotesLimit";
import { PriceApartHint } from "./PriceApartHint";

export interface CustomerFormValue {
  phone: string;
  clientName: string;
  notes: string;
  /**
   * Stored as the raw input string (digits + optional `.`/`,` decimal
   * separator with up to 2 fractional digits). Converted to a 2-decimal
   * number at submit time via `parseAmountMdl`.
   */
  priceStr: string;
  /** What the page itself last put in `priceStr`; another value was typed by the staff. */
  autoPriceStr?: string;
  selectedClient: ClientPickerValue | null;
  /**
   * Order-wide price tier for large-format lines. Auto-derived from the
   * picked client's `isDealer` flag; admin can still override manually.
   * A single tier per order guarantees group billing invariants
   * (see `computeLargeFormatLineGroupBilling`).
   */
  customerType: LargeFormatCustomerType;
}

export const EMPTY_CUSTOMER_VALUE: CustomerFormValue = {
  phone: "",
  clientName: "",
  notes: "",
  priceStr: "",
  selectedClient: null,
  customerType: "retail",
};

/**
 * Derive the order-wide tier from a picked client. Used both here and by
 * edit-mode hydration in the wizard.
 */
export function customerTypeFromClient(
  c: ClientPickerValue | null,
): LargeFormatCustomerType {
  return c?.isDealer ? "dealer" : "retail";
}

export interface AdminCustomerFormProps {
  value: CustomerFormValue;
  /**
   * Receives an updater (like a React state setter): patches merge into the
   * LATEST value, not the one of this render, so they never undo a write the
   * parent made in between (e.g. the effect that fills «Цена (MDL)»).
   */
  onChange: (update: (prev: CustomerFormValue) => CustomerFormValue) => void;
  t: TranslationDictionary;
  /** When true, the picker is hidden (e.g. during layout edits). */
  hideClientPicker?: boolean;
  /**
   * Dealer urgency fee still charged on the edited order: the price field is
   * the goods price and the server adds this fee (hint «+N лей срочность = итог M»).
   */
  urgencyFeeMdl?: number;
  /** Some lines have no price yet («Цену назначит студия»): «Сумма неполная» under the price. */
  partialPrice?: boolean;
  /**
   * «Без цены» (`orderPriceGuard.ts`): a line has no price and the order is a dealer's or a
   * staff goods one — with the price field empty the order cannot be handed over
   * («Без цены — заказ нельзя будет выдать…» instead of «Сумма неполная»).
   */
  noPriceGuard?: boolean;
  /**
   * Storefront order edit: the price field is the lines' price; the server adds
   * the delivery and takes the promo off (hint «+ доставка … = к оплате …»).
   */
  shopPrice?: { extrasMdl: number; deliveryMdl: number; discountMdl: number; promoCode: string | null } | null;
  /** The lines add up to this, another amount than the price field: said under it, with a button to take it. */
  lineSumApartMdl?: number | null;
  onUseLineSum?: () => void;
}

/**
 * Reusable customer block for the admin order create/edit flows.
 * Owns no state — pure controlled component over `CustomerFormValue`.
 */
export function AdminCustomerForm({
  value,
  onChange,
  t,
  hideClientPicker = false,
  urgencyFeeMdl = 0,
  partialPrice = false,
  noPriceGuard = false,
  shopPrice = null,
  lineSumApartMdl = null,
  onUseLineSum,
}: AdminCustomerFormProps) {
  const registryClientLocked = value.selectedClient != null;

  function patch(patch: Partial<CustomerFormValue> | ((prev: CustomerFormValue) => Partial<CustomerFormValue>)): void {
    onChange((prev) => ({ ...prev, ...(typeof patch === "function" ? patch(prev) : patch) }));
  }

  function handlePickClient(c: ClientPickerValue | null): void {
    if (!c) {
      // Preserve the current tier when clearing the client — admins may have
      // switched from a dealer client to a walk-in but still want dealer pricing.
      patch({ selectedClient: null });
      return;
    }
    const derivedTier = customerTypeFromClient(c);
    if (c.kind === "INDIVIDUAL") {
      patch((prev) => ({
        selectedClient: c,
        phone: c.phone ?? prev.phone,
        clientName: c.personName ?? prev.clientName,
        customerType: derivedTier,
      }));
      return;
    }
    const nm =
      c.companyName && c.personName
        ? `${c.companyName} — ${c.personName}`
        : c.companyName || c.personName || "";
    patch((prev) => ({
      selectedClient: c,
      phone: c.phone ?? prev.phone,
      clientName: nm,
      customerType: derivedTier,
    }));
  }

  return (
    <div className="space-y-5">
      {!hideClientPicker && (
        <ClientPicker
          value={value.selectedClient}
          onChange={handlePickClient}
          t={t.admin}
        />
      )}

      {registryClientLocked && (
        <p className="text-xs text-gray-600 leading-snug">
          {t.admin.orderClientFromRegistryLockedHint}
        </p>
      )}

      <div className="max-w-xs">
        <label className="block text-sm font-medium mb-1.5">
          {t.admin.newOrderPage.lfCustomerType}
        </label>
        <MenuSelect<LargeFormatCustomerType>
          ariaLabel={t.admin.newOrderPage.lfCustomerType}
          className="w-full"
          value={value.customerType}
          options={[
            { value: "retail", label: t.admin.newOrderPage.lfRetail },
            { value: "dealer", label: t.admin.newOrderPage.lfDealer },
          ]}
          onChange={(v) => patch({ customerType: v })}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
        <div className="min-w-0">
          <label className="block text-sm font-medium mb-1.5">
            {t.common.phone} *
          </label>
          <Input
            value={value.phone}
            onChange={(e) => patch({ phone: e.target.value })}
            readOnly={registryClientLocked}
            type="tel"
            placeholder={t.admin.clientPhonePlaceholder}
            className={cn(
              registryClientLocked &&
                "cursor-not-allowed bg-gray-50 text-gray-800",
            )}
          />
        </div>

        <div className="min-w-0">
          <label className="block text-sm font-medium mb-1.5">
            {t.admin.clientName}
          </label>
          <Input
            value={value.clientName}
            onChange={(e) => patch({ clientName: e.target.value })}
            readOnly={registryClientLocked}
            placeholder={t.admin.clientNamePlaceholder}
            className={cn(
              registryClientLocked &&
                "cursor-not-allowed bg-gray-50 text-gray-800",
            )}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 items-start sm:grid-cols-12 sm:gap-5">
        <div className="min-w-0 sm:col-span-4 lg:col-span-3">
          <label className="block text-sm font-medium mb-1.5">
            {t.admin.price} ({t.admin.currency})
          </label>
          <Input
            value={value.priceStr}
            onChange={(e) =>
              patch({
                priceStr: sanitizeMoneyInput(e.target.value, {
                  maxIntegerDigits: 7,
                }),
              })
            }
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder={t.admin.pricePlaceholder}
            title={
              shopPrice ? t.shopOrderEdit.priceFieldIsLines : urgencyFeeMdl ? t.dealerUrgency.priceFieldIsGoods : undefined
            }
          />
          {shopPrice ? (
            <p data-testid="wizard-shop-price-hint" className="mt-1 text-xs text-gray-600">
              {t.shopOrderEdit.priceHint({
                deliveryMdl: shopPrice.deliveryMdl,
                discountMdl: shopPrice.discountMdl,
                promoCode: shopPrice.promoCode,
                totalMdl: Math.round(((parseAmountMdl(value.priceStr) ?? 0) + shopPrice.extrasMdl) * 100) / 100,
              })}
            </p>
          ) : null}
          {urgencyFeeMdl && urgencyFeeMdl > 0 ? (
            <p data-testid="wizard-urgency-price-hint" className="mt-1 text-xs text-gray-600">
              {t.dealerUrgency.priceHint(
                urgencyFeeMdl,
                Math.round(((parseAmountMdl(value.priceStr) ?? 0) + urgencyFeeMdl) * 100) / 100,
              )}
            </p>
          ) : null}
          {noPriceGuard && value.priceStr.trim() === "" ? (
            <p data-testid="wizard-no-price-hint" className="mt-1 text-xs font-medium text-amber-700">
              {t.pricePending.staffNoPrice}
            </p>
          ) : partialPrice ? (
            <p data-testid="wizard-partial-price-hint" className="mt-1 text-xs text-amber-700">
              {t.pricePending.partialTotal}
            </p>
          ) : null}
          {lineSumApartMdl != null && onUseLineSum ? (
            <PriceApartHint value={value} lineSumMdl={lineSumApartMdl} onUse={onUseLineSum} t={t} />
          ) : null}
        </div>

        <div className="min-w-0 sm:col-span-8 lg:col-span-9">
          <label className="block text-sm font-medium mb-1.5">
            {/* Order.notes — the same field the dealer fills in the cabinet, the same name. */}
            {t.cabinet.newOrder.wizardNotesTitle}
          </label>
          <textarea
            value={value.notes}
            onChange={(e) => patch({ notes: e.target.value })}
            placeholder={t.upload.notesPlaceholder}
            maxLength={ORDER_STAFF_NOTES_MAX}
            rows={3}
            className="flex w-full rounded-md border border-gray-200 bg-transparent px-3 py-2 text-base sm:text-sm shadow-sm placeholder:text-gray-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950 resize-y min-h-[4.75rem]"
          />
        </div>
      </div>
    </div>
  );
}
