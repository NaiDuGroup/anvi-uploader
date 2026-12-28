import type { ShopStringKey } from "./i18n";
import type { ShopLeadTime } from "./leadTime";

/** Answer of `GET /api/shop/order/[token]` (public, by the order's secret token). */
export interface ShopOrderView {
  orderNumber: string | number;
  createdAt: string;
  status: "pending_payment" | "accepted" | "paid" | "in_production" | "shipped" | "delivered" | "issue";
  paymentStatus: string;
  total: number;
  subtotal: number;
  deliveryPrice: number;
  /** Promo code discount already taken off `total` (absent on older answers). */
  discount?: number;
  promoCode?: string;
  promoFreeDelivery?: boolean;
  delivery: {
    method: "pickup" | "courier_chisinau" | "courier_moldova";
    city?: string | null;
    address?: string | null;
    note?: string | null;
  };
  trackingNumber?: string | null;
  /** Pickup order waiting in the studio (absent on older answers). */
  readyForPickup?: boolean;
  customerName: string;
  /** Not paid yet: the page offers «Plătește acum» (absent on older answers). */
  canPay?: boolean;
  /** `?check=1` saw a payment of it at the bank (Paynet status 3): no «Plătește acum», a «check again» button instead. */
  paymentPending?: boolean;
  /** Not paid yet, paid at hand-over (cash / card): no online payment (absent on older answers). */
  payOnDelivery?: boolean;
  /** Placed to be paid online, unpaid, and online payment is off now: the studio agrees the payment with the buyer. */
  paymentToAgree?: true;
  /** Files may still be added to DTF lines (absent on older answers). */
  canAddFiles?: boolean;
  /** Until it ships: the longest lead time of its lines, working days after payment. */
  leadTime?: ShopLeadTime;
  lines: {
    title: string;
    optionsText?: string | null;
    quantity: number;
    total: number;
    /** DTF: print zones without an artwork file yet. */
    missingFileZones?: string[];
    /** Photo / document printing: no « × N» after the options. */
    noQty?: boolean;
  }[];
}

export interface OrderStep {
  label: ShopStringKey;
  state: "done" | "current" | "todo";
}

/** Last step already reached per status; the next one is «in progress». */
const REACHED: Record<ShopOrderView["status"], number> = {
  pending_payment: -1,
  accepted: 0,
  paid: 0,
  in_production: 0,
  issue: 0,
  shipped: 2,
  delivered: 3,
};

/**
 * Four progress steps (paid → in work → handed over → delivered) for a
 * status; a pay-on-delivery order starts with «received» instead of «paid».
 * Until the studio starts, no step is «in progress» (as in the account).
 */
export function orderSteps(
  status: ShopOrderView["status"],
  method: ShopOrderView["delivery"]["method"],
  opts: { payOnDelivery?: boolean; readyForPickup?: boolean } = {},
): OrderStep[] {
  const pickup: boolean = method === "pickup";
  const labels: ShopStringKey[] = [
    opts.payOnDelivery ? "stAccepted" : "stPaid",
    "accStin_production",
    pickup ? "stPickupReady" : "stShipped",
    pickup ? "stPickedUp" : "stDelivered",
  ];
  const reached: number = pickup && opts.readyForPickup ? 1 : (REACHED[status] ?? -1);
  const started: boolean = reached >= 0 && status !== "accepted" && status !== "paid";
  return labels.map((label, i) => ({
    label,
    state: i <= reached ? "done" : started && i === reached + 1 ? "current" : "todo",
  }));
}

export function isPaid(order: Pick<ShopOrderView, "status" | "paymentStatus" | "payOnDelivery">): boolean {
  if (order.paymentStatus === "paid") return true;
  if (order.payOnDelivery) return false;
  return order.status !== "pending_payment" && order.status !== "accepted";
}
