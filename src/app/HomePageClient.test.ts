import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { getDictionary, type Locale } from "@/lib/i18n";
import { ServerLocaleProvider } from "@/stores/useLanguageStore";
import HomePageClient from "./HomePageClient";

function tiles(locale: Locale): { label: string; cls: string }[] {
  const home = createElement(HomePageClient, { showPublicCabinetLoginCta: false } as Parameters<typeof HomePageClient>[0]);
  const html = renderToStaticMarkup(createElement(ServerLocaleProvider, { locale }, home));
  const grid = html.slice(html.indexOf("grid grid-cols-6"));
  return [...grid.matchAll(/class="([^"]*\bcol-span-\d[^"]*)".*?<span[^>]*>([^<]+)<\/span>/g)].map((m) => ({ cls: m[1]!, label: m[2]! }));
}

describe("walk-in home: product tiles", () => {
  it.each(["ro", "ru", "en"] as const)("%s: paper, mug, notebook, pen, thermos in two full rows", (locale) => {
    const t = getDictionary(locale);
    const all = tiles(locale);
    expect(all.map((x) => x.label).slice(1)).toEqual([t.mug.productMug, t.notebook.productNotebook, t.pen.productPen, t.thermos.productThermos]);
    const spans = all.map((x) => Number(/col-span-(\d)/.exec(x.cls)![1]));
    expect(spans).toEqual([3, 3, 2, 2, 2]);
  });
});
