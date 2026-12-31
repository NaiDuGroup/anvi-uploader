import { describe, expect, it } from "vitest";
import {
  editPriceStep,
  lineSumApartFromPrice,
  newOrderPriceField,
  priceIsTyped,
  type EditPriceInput,
  type EditPriceState,
  type PriceField,
} from "./editPriceFill";

/** The action for a price field `price` after the lines go from `from` (null = just opened) to `to`. */
function change(
  price: number | null,
  from: Omit<EditPriceInput, "price"> | null,
  to: Omit<EditPriceInput, "price">,
): "fill" | "clear" | "keep" {
  const before: EditPriceState | null = from ? editPriceStep(null, { ...from, price }).state : null;
  return editPriceStep(before, { ...to, price }).action;
}

const priced = (subtotal: number) => ({ subtotal, allLinesPriced: true });
const unpriced = (subtotal: number) => ({ subtotal, allLinesPriced: false });

describe("editPriceStep (edit mode price field)", () => {
  it("an empty price is filled from the lines once every line has a price", () => {
    expect(change(null, null, priced(520))).toBe("fill");
    // The studio priced the last line: the sum changed, all lines priced.
    expect(change(null, unpriced(120), priced(520))).toBe("fill");
  });

  it("stays empty while a line has no price, or without a line sum", () => {
    expect(change(null, null, unpriced(120))).toBe("keep");
    expect(change(null, null, priced(0))).toBe("keep");
  });

  it("a price equal to the old line sum follows the lines", () => {
    expect(change(120, priced(120), priced(150))).toBe("fill");
  });

  it("a price typed apart from the lines is never replaced", () => {
    expect(change(999, priced(120), priced(150))).toBe("keep");
    // First run after loading: the stored price stays.
    expect(change(999, null, priced(150))).toBe("keep");
    // Also when the lines pass through that very price.
    let state = editPriceStep(null, { price: 200, ...priced(150) }).state;
    for (const sum of [200, 284, 0, 150]) {
      const r = editPriceStep(state, { price: 200, ...priced(sum) });
      expect(r.action, String(sum)).toBe("keep");
      state = r.state;
    }
  });

  it("prices that arrive after the order is opened: the stored price is still the line sum", () => {
    const run = (price: number, settled: number): (string | number)[] => {
      const open = editPriceStep(null, { price, ...priced(0), untouched: true });
      const ready = editPriceStep(open.state, { price, ...priced(settled), untouched: true });
      return [open.action, ready.action, editPriceStep(ready.state, { price, ...priced(284) }).action];
    };
    expect(run(150, 150)).toEqual(["keep", "keep", "fill"]);
    expect(run(999, 150)).toEqual(["keep", "keep", "keep"]);
    // A line that has no price for a moment does not erase the stored one.
    const open = editPriceStep(null, { price: 150, ...priced(150), untouched: true });
    const gap = editPriceStep(open.state, { price: 150, ...unpriced(50), unpricedWaits: true, untouched: true });
    const back = editPriceStep(gap.state, { price: 150, ...priced(150), unpricedWaits: true, untouched: true });
    expect([gap.action, back.action, back.state.mode]).toEqual(["keep", "keep", "sum"]);
  });

  describe("opening an order never changes its price", () => {
    /** The price field through runs that nobody caused, then (`touch`) through runs after a change of the lines. */
    function open(price: number | null, sums: readonly Lines[], touch: readonly Lines[] = []): (number | null)[] {
      let field = price;
      let state: EditPriceState | null = null;
      return [...sums.map((l) => ({ ...l, untouched: true })), ...touch].map((l) => {
        const r = editPriceStep(state, { ...l, price: field, priceTyped: false });
        state = r.state;
        if (r.action !== "keep") field = r.action === "clear" ? null : l.subtotal;
        return field;
      });
    }
    type Lines = Omit<EditPriceInput, "price">;

    it("a line given for free: the sum passes through the stored price, then ends above it", () => {
      // Line A 150 is priced at once, line B 100 a moment later; the order was sold at 150.
      expect(open(150, [priced(150), priced(250)])).toEqual([150, 150]);
      expect(open(150, [priced(0), priced(150), priced(250)])).toEqual([150, 150, 150]);
      expect(open(150, [{ ...priced(150), unpricedWaits: true }, { ...unpriced(100), unpricedWaits: true }])).toEqual([150, 150]);
      expect(open(150, [priced(150), unpriced(0)])).toEqual([150, 150]);
      // It is the staff's price: later changes leave it alone.
      expect(open(150, [priced(150), priced(250)], [priced(300)])).toEqual([150, 150, 150]);
    });

    it("the client became a dealer since: the lines are re-priced, the order price is not", () => {
      expect(open(284, [priced(284), priced(189)])).toEqual([284, 284]);
    });

    it("the price follows the lines once somebody changes them, also when the sum settled late", () => {
      expect(open(250, [priced(150), priced(250)], [priced(300)])).toEqual([250, 250, 300]);
      expect(open(250, [priced(250), priced(150), priced(250)], [priced(0), priced(284)]).at(-1)).toBe(284);
    });

    it("an order without a price takes the sum of its lines, also when some are priced late", () => {
      expect(open(null, [priced(150), priced(250)], [priced(300)])).toEqual([150, 250, 300]);
      expect(open(null, [unpriced(150), priced(250)])).toEqual([null, 250]);
      expect(open(null, [priced(150), { ...unpriced(150), unpricedWaits: true }])).toEqual([150, null]);
    });

    it("any order of late prices leaves any stored price as it is, 0 lei included", () => {
      const sums = [priced(0), priced(100), priced(150), priced(250), unpriced(0), unpriced(100), { ...unpriced(150), unpricedWaits: true }];
      for (const price of [0, 100, 150, 250, 999]) {
        for (const a of sums) for (const b of sums) for (const c of sums) {
          expect(open(price, [a, b, c]), JSON.stringify([price, a, b, c])).toEqual([price, price, price]);
        }
      }
    });
  });

  describe("a dealer line loses its price (second side without a dealer surcharge)", () => {
    const before = { ...priced(500), unpricedWaits: true };
    const after = { ...unpriced(100), unpricedWaits: true };

    it("a price that was the line sum goes empty, never the sum of the other lines", () => {
      expect(change(500, before, after)).toBe("clear");
      // Pillows only: nothing is priced any more.
      expect(change(400, { ...before, subtotal: 400 }, { ...after, subtotal: 0 })).toBe("clear");
      // Still unpriced on the next change: nothing comes back by itself.
      const cleared = editPriceStep(editPriceStep(null, { ...before, price: 500 }).state, { ...after, price: 500 }).state;
      expect(editPriceStep(cleared, { ...after, subtotal: 150, price: null }).action).toBe("keep");
      // Second side off again: the sum returns.
      expect(editPriceStep(cleared, { ...before, price: null }).action).toBe("fill");
    });

    it("a price the staff typed stays", () => {
      expect(change(500, before, { ...after, priceTyped: true })).toBe("keep");
      expect(change(450, before, after)).toBe("keep");
      // Equal to the priced lines by chance: still not followed while a line waits.
      expect(change(100, after, { ...after, subtotal: 150 })).toBe("keep");
    });

    it("retail orders keep following the lines as before", () => {
      expect(change(500, priced(500), unpriced(100))).toBe("fill");
    });
  });
});

describe("the price through several changes of the lines (as the wizard's effect runs them)", () => {
  type Step =
    | number
    /** `sum` with an unpriced line, `waits` = «Без цены» rules. */
    | { sum: number; unpriced?: boolean; waits?: boolean }
    /** The staff type in the price field. */
    | { typed: string };

  /** Loads an order with `price`, applies the steps; the price field after each one. */
  function run(price: string, steps: readonly Step[]): string[] {
    let field = price;
    let auto = price;
    let state: EditPriceState | null = null;
    return steps.map((step) => {
      if (typeof step === "object" && "typed" in step) {
        field = step.typed;
        return field;
      }
      const { sum, unpriced = false, waits = false } = typeof step === "number" ? { sum: step } : step;
      const next = editPriceStep(state, {
        price: field === "" ? null : Number(field),
        subtotal: sum,
        allLinesPriced: !unpriced,
        unpricedWaits: waits,
        priceTyped: field !== auto,
      });
      state = next.state;
      if (next.action !== "keep") field = auto = next.action === "clear" ? "" : sum.toFixed(2);
      return field;
    });
  }

  it("#12559: rows deleted one by one, then new ones → the price of the new lines, not 150", () => {
    expect(run("750.00", [750, 600, 450, 300, 150, 0, 284])).toEqual([
      "750.00",
      "600.00",
      "450.00",
      "300.00",
      "150.00",
      // No lines: the price is not erased.
      "150.00",
      "284.00",
    ]);
  });

  it("all rows deleted at once, then new ones", () => {
    expect(run("750.00", [750, 0, 284])).toEqual(["750.00", "750.00", "284.00"]);
    // Back and forth, and a new row that costs nothing until it is filled in.
    expect(run("750.00", [750, 0, 0, 284, 0, 750]).at(-1)).toBe("750.00");
  });

  it("a price set apart from the lines stays, before and after the sum was 0", () => {
    expect(run("999.00", [750, 0, 284]).at(-1)).toBe("999.00");
    expect(run("750.00", [750, { typed: "700" }, 0, 284]).at(-1)).toBe("700");
    expect(run("750.00", [750, 0, { typed: "300" }, 284, 500]).at(-1)).toBe("300");
  });

  it("an order without a price is filled after the sum was 0; one of 0 lei follows its lines", () => {
    expect(run("", [{ sum: 0, unpriced: true }, 0, 284]).at(-1)).toBe("284.00");
    expect(run("0.00", [0, 284]).at(-1)).toBe("284.00");
  });

  it("three cut rows replaced by seven files typed one by one: 284, not the old 150", () => {
    // Dropped files are paper print without a price; the first cut row makes the order one that waits for prices.
    const paper: Step = { sum: 0, unpriced: true };
    const some = (sum: number): Step => ({ sum, unpriced: true, waits: true });
    const done: Step = { sum: 284, waits: true };
    const typing = [some(150), some(150), some(150), some(187), some(191), some(200), done];
    expect(run("150.00", [{ sum: 150, waits: true }, 0, paper, ...typing]).at(-1)).toBe("284.00");
    // The files first, the old rows deleted after them.
    expect(run("150.00", [{ sum: 150, waits: true }, some(150), some(0), ...typing]).at(-1)).toBe("284.00");
    // All at once.
    expect(run("150.00", [{ sum: 150, waits: true }, 0, paper, done]).at(-1)).toBe("284.00");
  });

  it("nothing priced any more (paper print without a price): the old sum is not left behind", () => {
    expect(run("150.00", [150, { sum: 0, unpriced: true }])).toEqual(["150.00", ""]);
    // A price of an order whose lines never had one is the staff's.
    expect(run("150.00", [{ sum: 0, unpriced: true }, { sum: 100, unpriced: true }, 0, 284]).at(-1)).toBe("150.00");
  });

  describe("«Без цены» rules", () => {
    const waiting = (sum: number): Step => ({ sum, unpriced: true, waits: true });

    it("deleted rows, then a line the studio prices: the old sum goes empty, the new price fills it", () => {
      expect(run("500.00", [500, 0, waiting(0), { sum: 600, waits: true }])).toEqual(["500.00", "500.00", "", "600.00"]);
    });

    it("the old amount typed while a line waits is the staff's price: the line's price does not replace it", () => {
      expect(run("400.00", [{ sum: 400, waits: true }, waiting(0), { typed: "400" }, { sum: 500, waits: true }])).toEqual([
        "400.00",
        "",
        "400",
        "400",
      ]);
    });
  });
});

describe("random editing: the price at the end depends on the lines at the end, not on the way there", () => {
  /** Retail 30×30 ORACAL MATT cut stickers of one line, by pieces. */
  const CUT = [0, 150, 150, 150, 187, 191, 200, 284];
  type Row = "paper" | "cut" | "custom" | "mug";

  /** What the wizard knows of the lines: the sum, whether each has a price, whether an unpriced one waits. */
  function linesOf(rows: readonly Row[]): Omit<EditPriceInput, "price"> {
    const cuts = rows.filter((r) => r === "cut").length;
    const subtotal = (CUT[cuts] ?? 284 + (cuts - 7) * 40) + rows.filter((r) => r === "mug").length * 90;
    return {
      subtotal,
      allLinesPriced: rows.every((r) => r === "cut" || r === "mug"),
      unpricedWaits: rows.some((r) => r !== "paper"),
    };
  }

  /** Mulberry32: the same sequences on every run. */
  function random(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const KINDS: readonly Row[] = ["paper", "cut", "cut", "cut", "custom", "mug"];

  function play(seed: number, opened: { rows: Row[]; field: string }, typeAt: number | null) {
    const rnd = random(seed);
    const int = (n: number) => Math.floor(rnd() * n);
    let rows = [...opened.rows];
    let field = opened.field;
    let auto = field;
    let state: EditPriceState | null = null;
    const log: string[] = [];
    const settle = (untouched = false): void => {
      const next = editPriceStep(state, {
        ...linesOf(rows),
        price: field === "" ? null : Number(field),
        priceTyped: field !== auto,
        untouched,
      });
      state = next.state;
      if (next.action !== "keep") field = auto = next.action === "clear" ? "" : linesOf(rows).subtotal.toFixed(2);
      log.push(`${rows.join(",") || "-"} → ${field || "empty"}`);
    };
    settle(true);
    const steps = 3 + int(12);
    for (let i = 0; i < steps; i++) {
      if (i === typeAt) {
        field = "777";
        settle();
      }
      const op = int(6);
      if (op === 0) rows = [];
      else if (op === 1) rows = rows.filter((_, k) => k !== 0);
      else if (op === 2) rows = [...rows, ...Array.from({ length: 1 + int(7) }, (): Row => "paper")];
      else if (op === 3) rows = rows.map((r) => (rnd() < 0.5 ? r : KINDS[int(KINDS.length)]!));
      else if (op === 4) rows = rows.map((): Row => "cut");
      else {
        const k = rows.indexOf("paper");
        if (k !== -1) rows = rows.map((r, n) => (n === k ? "cut" : r));
      }
      settle();
    }
    return { rows, field, log };
  }

  /** The order as opened: its price is the line sum, or it has none. */
  const opened = (rnd: () => number): { rows: Row[]; field: string } => {
    const rows = Array.from({ length: Math.floor(rnd() * 5) }, (): Row => (rnd() < 0.7 ? "cut" : rnd() < 0.5 ? "mug" : "paper"));
    const l = linesOf(rows);
    const field = l.allLinesPriced && l.subtotal > 0 ? l.subtotal.toFixed(2) : l.subtotal === 0 && rnd() < 0.5 ? "0.00" : "";
    return { rows, field };
  };

  it("a price that was the line sum (or missing, or 0) ends as the sum of the lines, or empty while one waits", () => {
    for (let seed = 1; seed <= 4000; seed++) {
      const { rows, field, log } = play(seed, opened(random(seed * 7919)), null);
      const l = linesOf(rows);
      const why = `seed ${seed}: ${log.join(" | ")}`;
      if (rows.length === 0) continue; // An order without lines cannot be saved.
      if (l.allLinesPriced) expect(field, why).toBe(l.subtotal.toFixed(2));
      else if (l.unpricedWaits || l.subtotal === 0) expect(["", "0.00"], why).toContain(field);
    }
  });

  it("a price typed by the staff, at any moment, is there at the end", () => {
    for (let seed = 1; seed <= 4000; seed++) {
      const typeAt = seed % 3;
      const { field, log } = play(seed, opened(random(seed * 104729)), typeAt);
      expect(field, `seed ${seed}, typed at ${typeAt}: ${log.join(" | ")}`).toBe("777");
    }
  });

  it("a price that never was the line sum is there at the end", () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const rows = opened(random(seed)).rows;
      expect(play(seed, { rows, field: "777.00" }, null).field, `seed ${seed}`).toBe("777.00");
    }
  });
});

describe("newOrderPriceField (new order)", () => {
  const typed = (field: PriceField, priceStr: string): PriceField => ({ ...field, priceStr });
  const blank: PriceField = { priceStr: "" };

  it("an untouched price follows the lines, also down to nothing", () => {
    let f = newOrderPriceField(blank, "100.00");
    expect(f.priceStr).toBe("100.00");
    f = newOrderPriceField(f, "250.00");
    expect(f.priceStr).toBe("250.00");
    expect(newOrderPriceField(f, "").priceStr).toBe("");
  });

  it("a typed price stays through every change of the lines", () => {
    let f = typed(newOrderPriceField(blank, "100.00"), "90");
    for (const sum of ["200.00", "", "600.00"]) {
      f = newOrderPriceField(f, sum);
      expect(f.priceStr).toBe("90");
    }
  });

  it("typed before the first line has a price: stays", () => {
    expect(newOrderPriceField(typed(blank, "90"), "100.00").priceStr).toBe("90");
    expect(newOrderPriceField(typed(blank, "0"), "100.00").priceStr).toBe("0");
  });

  it("erased: follows again from the next change of the lines", () => {
    const erased = typed(newOrderPriceField(typed(newOrderPriceField(blank, "100.00"), "90"), "200.00"), "");
    expect(newOrderPriceField(erased, "300.00")).toEqual({ priceStr: "300.00", autoPriceStr: "300.00" });
  });

  it("the line sum typed by hand is the line sum, as in an edit", () => {
    const f = typed(newOrderPriceField(blank, "100.00"), "100");
    expect(priceIsTyped(f)).toBe(false);
    expect(newOrderPriceField(f, "200.00").priceStr).toBe("200.00");
  });

  it("gives back the same object when nothing changes (no needless render)", () => {
    const f = newOrderPriceField(blank, "100.00");
    expect(newOrderPriceField(f, "100.00")).toBe(f);
    const t = typed(f, "90");
    expect(newOrderPriceField(t, "300.00")).toBe(t);
  });
});

describe("lineSumApartFromPrice (the quiet line under the price)", () => {
  const apart = (priceStr: string, subtotal: number, allLinesPriced = true) =>
    lineSumApartFromPrice({ priceStr, subtotal, allLinesPriced });

  it("says the line sum when the price is another one or missing", () => {
    expect(apart("150", 284)).toBe(284);
    expect(apart("150.00", 150.01)).toBe(150.01);
    expect(apart("", 284)).toBe(284);
    expect(apart("0", 284)).toBe(284);
  });

  it("silent when equal, without a line sum, and while a line has no price", () => {
    expect(apart("284", 284.0000001)).toBeNull();
    expect(apart("284,00", 284)).toBeNull();
    expect(apart("150", 0)).toBeNull();
    expect(apart("150", 100, false)).toBeNull();
  });
});
