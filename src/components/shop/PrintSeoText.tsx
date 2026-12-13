import type { ShopLang } from "@/lib/storefront/i18n";
import { PRINT_SEO, printSeoText, type PrintSeoPageId } from "@/lib/storefront/printSeo";
import { ChevronDownIcon } from "./ShopIcons";

/** Short «what we print, prices, how to order» text at the bottom of a printing page. */
export function PrintSeoText({ page, lang }: { page: PrintSeoPageId; lang: ShopLang }) {
  const p = PRINT_SEO[page];
  const tx = (v: (typeof p)["heading"]) => printSeoText(v, lang);
  return (
    <section aria-labelledby="print-about" className="mt-6 flex max-w-[760px] flex-col gap-3 border-t border-(--line) pt-8">
      <h2 id="print-about" className="m-0 text-xl font-extrabold sm:text-2xl">
        {tx(p.heading)}
      </h2>
      {p.text.map((x) => (
        <p key={x.ro} className="m-0 leading-relaxed text-(--muted)">
          {tx(x)}
        </p>
      ))}
      <div className="flex flex-col">
        {p.faq.map((f) => (
          <details key={f.q.ro} className="group border-b border-(--line)">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 font-bold [&::-webkit-details-marker]:hidden">
              {tx(f.q)}
              <ChevronDownIcon size={18} className="shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <p className="m-0 pb-4 leading-relaxed text-(--muted)">{tx(f.a)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
