import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ru } from "@/lib/i18n/ru";
import { ro } from "@/lib/i18n/ro";
import { en } from "@/lib/i18n/en";
import { OrdersPaginationBar } from "./OrdersListControls";

function render(t: typeof ru, extra: { page?: number; totalPages?: number; totalCount?: number; countCapped?: boolean } = {}) {
  return renderToStaticMarkup(
    createElement(OrdersPaginationBar, {
      page: 2,
      pageSize: 50,
      totalPages: 3,
      totalCount: 120,
      loading: false,
      ...extra,
      t,
      setPage: vi.fn(),
      setPageSize: vi.fn(),
    }),
  );
}

describe("OrdersPaginationBar", () => {
  it("names the icon-only prev/next buttons in every language", () => {
    expect(render(ru)).toContain('aria-label="Предыдущая страница"');
    expect(render(ru)).toContain('aria-label="Следующая страница"');
    expect(render(ro)).toContain('aria-label="Pagina următoare"');
    expect(render(en)).toContain('aria-label="Previous page"');
  });

  it("shows a capped count as «N+» and keeps «next» enabled on its last known page", () => {
    const capped = { page: 20, totalPages: 20, totalCount: 1000, countCapped: true };
    const html = render(ru, { ...capped, totalPages: 67 });
    expect(html).toContain("20 / 67+ (1000+)");
    expect(html).toContain("Больше 1000 заказов");
    const last = render(en, capped);
    expect(last).toMatch(/aria-label="Next page"[^>]*>/);
    expect(last).not.toMatch(/disabled=""[^>]*aria-label="Next page"/);
    expect(render(ro, capped)).toContain("Peste 1000 comenzi");
    // An exact count disables «next» on the last page.
    expect(render(en, { page: 3, totalPages: 3 })).toMatch(/disabled=""[^>]*aria-label="Next page"/);
  });
});
