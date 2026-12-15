import { describe, expect, it } from "vitest";
import { CUT_PIXEL_BUDGET, createPixelBudget } from "./pixelBudget";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("cut pixel budget", () => {
  it("the shared budget is ~60 MP", () => {
    expect(CUT_PIXEL_BUDGET).toBe(60_000_000);
  });

  it("never lets more than the budget run at once; FIFO; all jobs finish", async () => {
    const b = createPixelBudget(100);
    const order: number[] = [];
    const jobs = [60, 60, 30, 30, 90, 10].map((cost, i) =>
      b.run(cost, async () => {
        order.push(i);
        expect(b.inFlight()).toBeLessThanOrEqual(100);
        await tick(5);
        return i;
      }),
    );
    expect(await Promise.all(jobs)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(b.peak()).toBeLessThanOrEqual(100);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(b.inFlight()).toBe(0);
  });

  it("8 huge rasters (11339 × 2362) run at most 2 at a time within 60 MP", async () => {
    const b = createPixelBudget(60_000_000);
    let running = 0;
    let maxRunning = 0;
    await Promise.all(
      Array.from({ length: 8 }, () =>
        b.run(11339 * 2362, async () => {
          running++;
          maxRunning = Math.max(maxRunning, running);
          await tick(2);
          running--;
        }),
      ),
    );
    expect(maxRunning).toBe(2);
  });

  it("a job larger than the budget runs alone; a failing job frees its pixels", async () => {
    const b = createPixelBudget(10);
    await expect(b.run(5, async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(b.inFlight()).toBe(0);
    expect(await b.run(1000, async () => b.inFlight())).toBe(10);
  });
});
