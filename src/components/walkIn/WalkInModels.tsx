"use client";

import { useState } from "react";
import { formatPrice } from "@/lib/storefront/format";
import type { ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { studioVariantChoiceKind } from "@/lib/studio/verifyChecklist";
import { OTHER_MODEL, modelPrice, type WalkInPrice, type WalkInVariant } from "@/lib/walkIn/walkInKinds";

/** The models of a product as cards: photo, name, price, the colours inside. «Другое» is the last one. */
export function WalkInModels({ lang, models, value, onPick, otherHint, price }: { lang: ShopLang; models: readonly ShopProduct[]; value: string; onPick: (slug: string) => void; otherHint: string; price: WalkInPrice }) {
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-4" data-walkin-models>
      {models.map((m) => (
        <li key={m.slug} className="min-w-0">
          <button
            type="button"
            aria-pressed={m.slug === value}
            data-walkin-model={m.slug}
            onClick={() => onPick(m.slug)}
            className={`flex h-full w-full flex-col gap-1.5 rounded-2xl border-[1.5px] p-2 text-left ${m.slug === value ? "border-(--gold) shadow-[0_0_0_1px_var(--gold)]" : "border-(--line) hover:border-(--line2)"}`}
          >
            {m.slug === OTHER_MODEL ? <OtherTile /> : <ModelPhoto src={m.image} />}
            <b className="text-[15px] leading-tight">{m.name}</b>
            {m.slug === OTHER_MODEL ? <span className="text-xs text-(--muted)">{otherHint}</span> : <ModelFacts lang={lang} model={m} price={price} />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function ModelFacts({ lang, model, price }: { lang: ShopLang; model: ShopProduct; price: WalkInPrice }) {
  const t = constructorT(lang);
  const p = modelPrice(model, price);
  const { variants } = model;
  const colors: boolean = variants.length > 1 && studioVariantChoiceKind(variants) === "color";
  return (
    <span className="mt-auto flex flex-col gap-1.5">
      {colors ? (
        <span className="flex items-center gap-1" aria-label={t("modelColors", { n: variants.length })}>
          {variants.slice(0, 7).map((v) => (
            <span key={v.id} className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ background: v.hex }} />
          ))}
        </span>
      ) : variants.length > 1 ? (
        <span className="text-xs text-(--muted)">{variants.length <= 3 ? variants.map((v) => v.label).join(" · ") : t("modelVariants", { n: variants.length })}</span>
      ) : null}
      {variants.some((v: WalkInVariant) => v.heat) ? <span className="text-xs font-semibold text-(--gold-ink)">{t("heatShows")}</span> : null}
      {p ? <span className="text-sm font-bold">{p.from ? t("from", { price: formatPrice(p.price, lang) }) : formatPrice(p.price, lang)}</span> : null}
      {p?.run ? (
        <span className="-mt-1 text-xs text-(--muted)">
          {t("tierFrom", { n: p.run.minQty })} {formatPrice(p.run.price, lang)}
        </span>
      ) : null}
    </span>
  );
}

const TILE = "flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-[#f3f1ee]";

function ModelPhoto({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={TILE}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- catalog photo
        <img src={src} alt="" loading="lazy" ref={(el) => void (el?.complete && el.naturalWidth === 0 && el.currentSrc && setFailed(true))} onError={() => setFailed(true)} className="h-full w-full object-contain mix-blend-multiply" />
      ) : (
        <span className="h-2/5 w-2/5 rounded-xl border-2 border-(--line2)" aria-hidden />
      )}
    </span>
  );
}

function OtherTile() {
  return (
    <span className={TILE}>
      <span className="text-5xl font-extrabold text-(--line2)" aria-hidden>
        ?
      </span>
    </span>
  );
}
