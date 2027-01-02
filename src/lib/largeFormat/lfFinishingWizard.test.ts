import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { computeLfFinishing } from "./lfFinishing";
import {
  isLfBannerMaterial,
  lfExtrasCreateFields,
  lfExtrasUpdateFields,
  lfEyeletsCountText,
  lfEyeletsMode,
  lfFinishingAfterMaterial,
  lfFinishingRowFromStored,
  lfFinishingRowProblem,
  lfFinishingRowText,
  lfFinishingText,
  withLfEyeletCountText,
  withLfEyeletSpacing,
  withLfEyeletsMode,
  withLfHem,
  withLfPocketToggled,
  type LfFinishingRow,
} from "./lfFinishingWizard";

const SIZE = { widthCm: 200, heightCm: 100 };

describe("banner material", () => {
  it("only the outdoor banner roll, any width or legacy name", () => {
    for (const n of ["BANNER MATT 1.37*50m", "Banner Matt 1.62*50m", "BANNER MATT 1.37"]) expect(isLfBannerMaterial(n)).toBe(true);
    for (const n of [
      "BANNER Roll Up MATT 1.07*30m",
      "Banner pentru Roll Up 1.27*30m Matt (38,1 m2)",
      "ORACAL MATT 1.27*50m",
      "Panza din bumbac 1.07*20m",
      "PAPER 100G 0.91*50m",
      null,
    ]) {
      expect(isLfBannerMaterial(n)).toBe(false);
    }
  });
});

describe("the eyelet question", () => {
  it("a new row is not answered; hem or pockets alone are no answer", () => {
    expect(lfFinishingRowProblem({})).toBe("eyelets_required");
    const row = withLfPocketToggled(withLfHem({}, true), "top");
    expect(row.lfExtras?.finishing).toEqual({ hem: true, pockets: ["top"] });
    expect(lfFinishingRowProblem(row)).toBe("eyelets_required");
  });

  it("every option answers it and keeps the hem", () => {
    const hem = withLfHem({}, true);
    const none = withLfEyeletsMode(hem, "none");
    expect([lfEyeletsMode(none), lfFinishingRowProblem(none), none.lfExtras?.finishing]).toEqual(["none", null, { hem: true }]);
    const corners = withLfEyeletsMode(none, "corners");
    expect(corners.lfExtras?.finishing).toEqual({ hem: true, eyelets: { mode: "corners" } });
    const spacing = withLfEyeletsMode(corners, "spacing");
    expect(spacing.lfExtras?.finishing?.eyelets).toEqual({ mode: "spacing", spacingCm: 50 });
    expect(withLfEyeletSpacing(spacing, 30).lfExtras?.finishing?.eyelets).toEqual({ mode: "spacing", spacingCm: 30 });
    expect(withLfEyeletsMode(withLfEyeletsMode({}, "corners"), "none").lfExtras).toBeNull();
  });

  it("«Своё количество» waits for a number 1…200 and is never priced without it", () => {
    let row: LfFinishingRow = withLfEyeletsMode(withLfEyeletsMode({}, "spacing"), "count");
    expect([lfEyeletsMode(row), lfFinishingRowProblem(row), row.lfExtras]).toEqual(["count", "eyelet_count", null]);
    row = withLfEyeletCountText(row, "10");
    expect(lfEyeletsCountText(row)).toBe("10");
    expect(row.lfExtras?.finishing?.eyelets).toEqual({ mode: "count", count: 10 });
    expect(lfFinishingRowProblem(row)).toBeNull();
    // What was typed stays: «1.5» is not 15, «-5» is not 5, «00101» cut short is not 10.
    for (const bad of ["", "0", "201", "1.5", "1,5", "-5", "+5", "1a0", "1e2", "5 0", "20000"]) {
      const r = withLfEyeletCountText(row, bad);
      expect([lfEyeletsMode(r), lfEyeletsCountText(r), lfFinishingRowProblem(r)]).toEqual(["count", bad, "eyelet_count"]);
      expect(r.lfExtras).toBeNull();
    }
  });

  it("a stand set has its own finishing", () => {
    expect(lfFinishingRowProblem({ lfExtras: { kit: "rollup_80x200" } })).toBeNull();
  });
});

describe("loaded lines, material change, save", () => {
  it("a stored banner without eyelets is «Без люверсов»", () => {
    const row = lfFinishingRowFromStored({});
    expect([lfEyeletsMode(row), lfFinishingRowProblem(row), row.lfExtras]).toEqual(["none", null, null]);
  });

  it("stored finishing and the edges of its eyelets come back", () => {
    const input = { hem: true, eyelets: { mode: "spacing" as const, spacingCm: 45, edges: ["top" as const] } };
    const row = lfFinishingRowFromStored({ finishing: { input } });
    expect(row.lfExtras?.finishing).toEqual(input);
    expect(withLfEyeletSpacing(row, 30).lfExtras?.finishing?.eyelets).toEqual({ mode: "spacing", spacingCm: 30, edges: ["top"] });
    expect(lfEyeletsCountText(lfFinishingRowFromStored({ finishing: { input: { eyelets: { mode: "count", count: 7 } } } }))).toBe("7");
  });

  it("leaving the banner clears the finishing and asks again on return; banner → banner keeps it", () => {
    const row = withLfHem(withLfEyeletsMode({}, "corners"), true);
    expect(lfFinishingAfterMaterial(row, "BANNER MATT 1.37*50m", "BANNER MATT 1.62*50m")).toEqual({});
    expect(lfFinishingAfterMaterial(row, "BANNER MATT 1.37*50m", "ORACAL MATT 1.27*50m")).toEqual({ lfExtras: null, lfEyeletsPick: null });
    expect(lfFinishingAfterMaterial({ lfEyeletsPick: { mode: "none" } }, "ORACAL MATT 1.27*50m", "BANNER MATT 1.37*50m").lfEyeletsPick).toBeNull();
  });

  it("the edit payload clears removed finishing with null", () => {
    expect(lfExtrasUpdateFields({})).toEqual({ lfFinishing: null, lfKit: null });
    expect(lfExtrasUpdateFields({ lfExtras: { finishing: { hem: true } } })).toEqual({ lfFinishing: { hem: true }, lfKit: null });
  });

  it("nothing chosen is sent as `{}` once answered; an old line stays unknown until it is touched", () => {
    const asked = withLfEyeletsMode({}, "none");
    expect(lfExtrasUpdateFields(asked).lfFinishing).toEqual({});
    expect(lfExtrasCreateFields(asked)).toEqual({ lfFinishing: {}, lfKit: null });
    expect(lfExtrasCreateFields({})).toEqual({});

    const old = lfFinishingRowFromStored({});
    expect(lfExtrasUpdateFields(old).lfFinishing).toBeNull();
    expect(lfExtrasUpdateFields(withLfEyeletsMode(old, "none")).lfFinishing).toEqual({});
    expect(lfExtrasUpdateFields(withLfHem(withLfHem(old, true), false)).lfFinishing).toEqual({});
    expect(lfExtrasUpdateFields(withLfPocketToggled(withLfPocketToggled(old, "top"), "top")).lfFinishing).toEqual({});
    // Repeated as a new order, «Без люверсов» on the screen is the answer.
    expect(lfExtrasCreateFields(old).lfFinishing).toEqual({});

    expect(lfExtrasUpdateFields(lfFinishingRowFromStored({ noFinishing: true })).lfFinishing).toEqual({});
    expect(lfExtrasUpdateFields(lfFinishingRowFromStored({ kit: { id: "rollup_80x200" } })).lfFinishing).toBeNull();
    // Another material: the question is asked again.
    expect(lfExtrasUpdateFields({ ...asked, ...lfFinishingAfterMaterial(asked, "BANNER MATT 1.37*50m", "ORACAL MATT 1.27*50m") }).lfFinishing).toBeNull();
  });
});

describe("texts", () => {
  const w = ru.bannerFinishing;
  it("confirm step and cabinet", () => {
    expect(lfFinishingRowText({ lfEyeletsPick: { mode: "none" } }, SIZE, w)).toBe("Без люверсов");
    expect(lfFinishingRowText(withLfHem({ lfEyeletsPick: { mode: "none" } }, true), SIZE, w)).toBe("Без люверсов · Проклейка края");
    expect(lfFinishingRowText(withLfEyeletCountText({}, "10"), SIZE, w)).toBe("Люверсы 10 шт.");
    const f = computeLfFinishing({ pockets: ["top", "bottom"], eyelets: { mode: "spacing", spacingCm: 50 } }, 200, 100, 1);
    expect(lfFinishingText(f, w)).toBe("Люверсы, шаг ≤50 см (12 шт.) · Карманы: верх, низ");
  });
});
