import { describe, expect, it } from "vitest";
import { notebookOrderStockQuantityFromFiles } from "./notebookOrderStockQuantity";

describe("notebookOrderStockQuantityFromFiles", () => {
  it("sums copies across files", () => {
    expect(
      notebookOrderStockQuantityFromFiles([{ copies: 2 }, { copies: 3 }]),
    ).toBe(5);
  });

  it("treats sum 0 as 1", () => {
    expect(notebookOrderStockQuantityFromFiles([{ copies: 0 }])).toBe(1);
    expect(notebookOrderStockQuantityFromFiles([])).toBe(1);
  });

  it("ignores negative copies in the sum", () => {
    expect(notebookOrderStockQuantityFromFiles([{ copies: -2 }, { copies: 3 }])).toBe(3);
  });
});

describe("notebookOrderStockQuantityFromFiles — two-sided", () => {
  it("does not count the back cover file", () => {
    expect(
      notebookOrderStockQuantityFromFiles([
        { copies: 10, paperType: "notebook:front" },
        { copies: 10, paperType: "notebook:back" },
      ]),
    ).toBe(10);
  });
});
