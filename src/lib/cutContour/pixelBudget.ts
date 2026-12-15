/**
 * Memory guard for cut-by-shape work (PRINT / CUT / previews): decoding and
 * tracing a huge raster takes ~4 bytes per source pixel plus ~40 bytes per
 * traced pixel, so eight 11339 × 2362 PNGs at once peaked at ~1.7 GB. Every
 * raster job declares its pixels and waits until the total in flight fits
 * the budget (FIFO; a job larger than the budget runs alone).
 */

/** Total pixels decoded / traced at once (per server instance); env `CUT_PIXEL_BUDGET_MP` overrides (megapixels). */
export const CUT_PIXEL_BUDGET = 60_000_000;

function budgetFromEnv(): number {
  const mp = Number(process.env.CUT_PIXEL_BUDGET_MP);
  return Number.isFinite(mp) && mp > 0 ? mp * 1_000_000 : CUT_PIXEL_BUDGET;
}

export interface PixelBudget {
  run<T>(pixels: number, fn: () => Promise<T>): Promise<T>;
  /** Pixels currently in flight (tests). */
  inFlight(): number;
  /** Peak pixels in flight since creation (tests). */
  peak(): number;
}

export function createPixelBudget(limit: number): PixelBudget {
  let inFlight = 0;
  let peak = 0;
  const queue: Array<{ cost: number; start: () => void }> = [];
  const pump = () => {
    while (queue.length > 0) {
      const head = queue[0]!;
      if (inFlight > 0 && inFlight + head.cost > limit) return;
      queue.shift();
      inFlight += head.cost;
      peak = Math.max(peak, inFlight);
      head.start();
    }
  };
  return {
    async run<T>(pixels: number, fn: () => Promise<T>): Promise<T> {
      const cost = Math.min(limit, Math.max(1, Number.isFinite(pixels) ? Math.round(pixels) : limit));
      await new Promise<void>((resolve) => {
        queue.push({ cost, start: resolve });
        pump();
      });
      try {
        return await fn();
      } finally {
        inFlight -= cost;
        pump();
      }
    },
    inFlight: () => inFlight,
    peak: () => peak,
  };
}

/** The shared budget of this server instance. */
export const cutPixelBudget: PixelBudget = createPixelBudget(budgetFromEnv());
