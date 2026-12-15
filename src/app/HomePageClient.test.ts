import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { getDictionary, type Locale } from "@/lib/i18n";
import { ServerLocaleProvider } from "@/stores/useLanguageStore";
import { walkInText } from "@/lib/walkIn/walkInText";
import HomePageClient from "./HomePageClient";

function tiles(locale: Locale): { label: string; cls: string }[] {
  const home = createElement(HomePageClient, { showPublicCabinetLoginCta: false } as Parameters<typeof HomePageClient>[0]);
  const html = renderToStaticMarkup(createElement(ServerLocaleProvider, { locale }, home));
  const grid = html.slice(html.indexOf("grid grid-cols-3"));
  return [...grid.slice(0, grid.indexOf("border-dashed")).matchAll(/class="([^"]*\brounded-xl[^"]*)".*?<span[^>]*>([^<]+)<\/span>/g)].map((m) => ({ cls: m[1]!, label: m[2]! }));
}

describe("walk-in home: product tiles", () => {
  it.each(["ro", "ru", "en"] as const)("%s: paper, mug, notebook, pen, thermos, pillow, puzzle in full rows", (locale) => {
    const t = walkInText(getDictionary(locale), locale);
    const all = tiles(locale);
    expect(all.map((x) => x.label).slice(1)).toEqual([t.mug.productMug, t.notebook.productNotebook, t.pen.productPen, t.thermos.productThermos, t.pillow.productPillow, t.puzzle.productPuzzle]);
    // Paper print (this page) across the three columns, then the products 3 + 3.
    expect(all[0]!.cls).toMatch(/\bcol-span-3\b/);
    expect(all.slice(1).some((x) => /col-span/.test(x.cls))).toBe(false);
    expect((all.length - 1) % 3).toBe(0);
  });
});
