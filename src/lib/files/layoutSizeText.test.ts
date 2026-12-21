import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { layoutTarget, validateLayoutSize } from "@/lib/imageDimensions";
import { layoutSizeProblemText, layoutTargetText } from "./layoutSizeText";

const pen = layoutTarget(5, 0.6, 300);
const problem = (width: number, height: number, target = pen) => validateLayoutSize({ width, height }, target);

describe("layoutSizeProblemText", () => {
  it("speaks centimetres and dpi", () => {
    expect(layoutSizeProblemText(problem(1181, 354), ru, "ru")).toBe("Нужен макет 5 × 0,6 см, 300 dpi. Этот при 300 dpi — 10 × 3 см");
    expect(layoutSizeProblemText(problem(1181, 354), en, "en")).toBe("The layout must be 5 × 0.6 cm, 300 dpi. This one is 10 × 3 cm at 300 dpi");
    expect(layoutSizeProblemText(problem(1181, 354), ro, "ro")).toBe("E nevoie de o machetă 5 × 0,6 cm, 300 dpi. Aceasta la 300 dpi are 10 × 3 cm");
  });

  it("uses the product's own dpi and its exact centimetres", () => {
    const mug = layoutTarget(21, 9.6, 150);
    expect(layoutTargetText(mug, ru, "ru")).toBe("21 × 9,6 см");
    expect(layoutSizeProblemText(problem(591, 591, mug), ru, "ru")).toBe("Нужен макет 21 × 9,6 см, 150 dpi. Этот при 150 dpi — 10,01 × 10,01 см");
  });

  it("right shape, low resolution: names the dpi, not a smaller size", () => {
    expect(layoutSizeProblemText(problem(295, 35), ru, "ru")).toBe("Нужен макет 5 × 0,6 см, 300 dpi. У этого при таком размере только 150 dpi");
    // Twice as large: the size at 300 dpi says it.
    expect(layoutSizeProblemText(problem(1181, 142), ru, "ru")).toBe("Нужен макет 5 × 0,6 см, 300 dpi. Этот при 300 dpi — 10 × 1,2 см");
  });

  it("a file that is not a readable picture: no «0 × 0»", () => {
    expect(layoutSizeProblemText(problem(0, 0), ru, "ru")).toBe("Размер файла не читается. Нужен PNG или JPG 5 × 0,6 см, 300 dpi");
  });

  it("no pixels in any language", () => {
    for (const [t, l] of [[ru, "ru"], [ro, "ro"], [en, "en"]] as const) {
      const needed = layoutTargetText(pen, t, l);
      const texts = [
        layoutSizeProblemText(problem(1181, 354), t, l),
        layoutSizeProblemText(problem(295, 35), t, l),
        layoutSizeProblemText(problem(0, 0), t, l),
        t.admin.newOrderPage.blockLayoutSize(needed, 300),
        t.admin.layoutValidation.requiredSizeHint(needed, 300),
        t.mug.uploadLayoutHint,
        t.notebook.uploadLayoutHint,
      ];
      for (const text of texts) expect(text).not.toMatch(/\bpx\b|пикс|pixel/i);
    }
  });
});
