import { expect, type Page } from "@playwright/test";

/**
 * The constructor's frame on a narrow phone: nothing wider than the screen,
 * step names never cut nor run into each other (or one line for the step on
 * screen), no word of the header title wider than its place, the editor's
 * bottom tabs whole.
 */
/**
 * A phone whose font runs wider than ours (another system font, larger
 * letters): every letter of the editor's tab labels takes more room, from the
 * first paint.
 */
export async function widerFont(page: Page) {
  await page.addInitScript(() =>
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "[data-studio-root] nav, [data-studio-root] nav * { letter-spacing: 0.15em !important; }";
      document.head.appendChild(st);
    }),
  );
}

export async function expectNarrowLayoutFits(page: Page) {
  const m = await page.evaluate(() => {
    const visible = [...document.querySelectorAll<HTMLElement>("[data-constructor-steps] li button > span:last-child")].filter((s) => !s.classList.contains("sr-only"));
    const boxes = visible.map((s) => s.getBoundingClientRect());
    let gap = Infinity;
    for (let i = 1; i < boxes.length; i++) gap = Math.min(gap, boxes[i]!.left - (boxes[i - 1]!.left + Math.min(visible[i - 1]!.scrollWidth, boxes[i - 1]!.width)));
    const line = document.querySelector<HTMLElement>("[data-constructor-step-line]");
    const title = document.querySelector<HTMLElement>("[data-constructor] header [data-studio-to-product]");
    let wideWord: string | null = null;
    if (title) {
      const cs = getComputedStyle(title);
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      wideWord = title.textContent!.split(/\s+/).find((w) => ctx.measureText(w).width > title.getBoundingClientRect().width + 0.5) ?? null;
    }
    const tabs = [...document.querySelectorAll<HTMLElement>("[data-studio-root] nav button span")].filter((s) => s.offsetParent && s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent);
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      cut: visible.filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent),
      gap: boxes.length > 1 ? gap : null,
      lineCut: line ? line.scrollWidth > line.clientWidth + 1 : false,
      names: visible.length + (line ? 1 : 0),
      wideWord,
      tabs,
    };
  });
  expect(m.overflow).toBeLessThanOrEqual(0);
  expect(m.names).toBeGreaterThan(0);
  expect(m.cut).toEqual([]);
  if (m.gap != null) expect(m.gap).toBeGreaterThanOrEqual(8);
  expect(m.lineCut).toBe(false);
  expect(m.wideWord).toBeNull();
  expect(m.tabs).toEqual([]);
}
