/** «#12322», «#0042»: an order number as the lists print it. */
export const orderHash = (n: number): string => `#${String(n).padStart(4, "0")}`;
