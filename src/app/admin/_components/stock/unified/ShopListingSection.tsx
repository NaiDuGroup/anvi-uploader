"use client";

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ExternalLink, Globe, ImageIcon, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MenuSelect, type MenuSelectOption } from "@/components/ui/MenuSelect";
import {
  EMPTY_SHOP_LISTING,
  SHOP_LISTING_CATEGORIES,
  SHOP_LISTING_LIMITS,
  evaluateShopListing,
  freeShopSlug,
  isDeveloperIssue,
  joinAreaFits,
  joinKindsMatch,
  shopSlugFromName,
  type ShopListing,
  type ShopListingFacts,
  type ShopListingIssue,
} from "@/lib/storefront/shopListing";
import { formatPrice } from "@/lib/storefront/format";
import { MOUSE_PADS_CATEGORY_CODE, PILLOWS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import type { ShopListingEditorJson } from "@/lib/storefront/shopListingJson";
import type { ShopCategorySlug, ShopPriceTier } from "@/lib/storefront/types";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { ActiveToggle } from "./StockBits";
import { ShopStateBadge } from "./ShopListingState";
import { StockRequestError, stockFetch } from "./stockApi";

/** What the window around the section holds but has not saved yet, so the checklist reacts while typing. */
export interface ShopListingLive {
  nameRo?: string;
  nameRu?: string;
  nameEn?: string;
  isActive?: boolean;
  hasPhoto?: boolean;
  photoUrl?: string | null;
  printMethods?: string[];
  attributes?: Record<string, unknown>;
  variants?: ShopListingFacts["variants"];
  /** «Розница» of a one-variant item (pens, notebooks); its run-size prices, when set, win. */
  sellPrice?: number | null;
  /** Lowest price of one piece, for the preview. */
  fromPrice?: number | null;
  /** Lowest price at the biggest run, for the preview; null = one price. */
  unitFrom?: number | null;
}

export interface ShopListingHandle {
  /** False when the item is (or is being) shown but something is missing: nothing should be saved. */
  ready: () => boolean;
  /** Saves the section after its item; false = the window stays open with the reason. */
  save: () => Promise<boolean>;
}

type LangKey = "ro" | "ru" | "en";
type TextKey = "name" | "subtitle" | "description" | "optionLabel";

const labelCls = "block text-[11px] font-medium text-gray-500";
const NO_JOIN = "";

function tierMin(tiers: readonly ShopPriceTier[]): number | null {
  return tiers.length ? Math.min(...tiers.map((t) => t.price)) : null;
}

/**
 * «На сайте» section of a stock item window: the switch, what is missing, the
 * shop texts, «это другой цвет товара…» and a small preview. It has no save
 * button: the window saves it together with the item (`ShopListingHandle`).
 * Renders nothing for roles that may not edit stock items.
 */
export const ShopListingSection = forwardRef<
  ShopListingHandle,
  { itemId: string | null; live?: ShopListingLive; disabled?: boolean }
>(function ShopListingSection({ itemId, live, disabled = false }, ref) {
  const t = useLanguageStore((s) => s.t);
  const locale = useLanguageStore((s) => s.locale);
  const s = t.shopListing;
  const uid = useId();
  const rootRef = useRef<HTMLElement>(null);
  const [data, setData] = useState<ShopListingEditorJson | null>(null);
  const [draft, setDraft] = useState<ShopListing>(EMPTY_SHOP_LISTING);
  const [dirty, setDirty] = useState<boolean>(false);
  const [failed, setFailed] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [serverIssues, setServerIssues] = useState<ShopListingIssue[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const url: string = `/api/admin/stock/items/${itemId}/shop-listing`;

  const apply = useCallback((d: ShopListingEditorJson): void => {
    setData(d);
    setDraft(d.draft);
    setDirty(false);
    setServerIssues(null);
    setError(null);
  }, []);

  useEffect(() => {
    if (!itemId) return;
    let gone = false;
    stockFetch<ShopListingEditorJson>(`/api/admin/stock/items/${itemId}/shop-listing`)
      .then((d) => {
        if (!gone) apply(d);
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, [itemId, apply]);

  const facts: ShopListingFacts | null = useMemo(() => {
    if (!data) return null;
    const f = data.facts;
    return {
      ...f,
      nameRo: live?.nameRo ?? f.nameRo,
      nameRu: live?.nameRu ?? f.nameRu,
      nameEn: live?.nameEn ?? f.nameEn,
      isActive: live?.isActive ?? f.isActive,
      hasPhoto: live?.hasPhoto ?? f.hasPhoto,
      printMethods: live?.printMethods ?? f.printMethods,
      attributes: { ...f.attributes, ...(live?.attributes ?? {}) },
      variants:
        live?.variants ??
        (live?.sellPrice !== undefined && data.tiers.length === 0
          ? f.variants.map((v) => ({ ...v, hasPrice: (live.sellPrice ?? 0) > 0 }))
          : f.variants),
    };
  }, [data, live]);

  const taken: Set<string> = useMemo(() => new Set(data?.takenSlugs ?? []), [data]);
  const check = useMemo(() => {
    if (!data || !facts || data.codeProduct) return null;
    return evaluateShopListing(facts, draft, {
      targets: data.targets,
      takenSlugs: taken,
      dtfFormats: data.dtfFormats,
      joinedCount: data.joinedCount,
    });
  }, [data, facts, draft, taken]);

  const issues: ShopListingIssue[] = check ? [...new Set([...check.issues, ...(serverIssues ?? [])])] : [];

  function patch(p: Partial<ShopListing>): void {
    setDraft((d) => ({ ...d, ...p }));
    setDirty(true);
    setServerIssues(null);
    setError(null);
  }

  function setText(key: TextKey, lang: LangKey, value: string): void {
    patch({ [key]: { ...draft[key], [lang]: value } });
  }

  function fail(text: string): false {
    setError(text);
    rootRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return false;
  }

  useImperativeHandle(ref, () => ({
    ready: () => {
      if (!data || !draft.visible || issues.length === 0) return true;
      // Already off the shop for this reason and not touched here: the item itself may still be edited.
      if (!dirty && data.state !== "on") return true;
      return fail(s.blockedSave);
    },
    save: async () => {
      if (!data || !dirty) return true;
      setSaving(true);
      try {
        apply(await stockFetch<ShopListingEditorJson>(url, { method: "PUT", body: draft }));
        return true;
      } catch (e) {
        const body = e instanceof StockRequestError ? (e.body as { error?: string; issues?: ShopListingIssue[] }) : null;
        if (body?.error === "shop_listing_incomplete" && body.issues) {
          setServerIssues(body.issues);
          return fail(s.blockedSave);
        }
        return fail(s.saveFailed);
      } finally {
        setSaving(false);
      }
    },
  }));

  if (failed) return null;

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id={`${uid}-title`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-800">
        <Globe className="h-4 w-4 text-gray-500" aria-hidden />
        {s.section}
      </h3>
      {data ? <ShopStateBadge state={data.state} strings={s} /> : null}
    </div>
  );
  const boxCls = "space-y-4 rounded-xl border border-sky-100 bg-sky-50/40 p-3 sm:p-4";

  if (!itemId) {
    return (
      <section className={boxCls}>
        {header}
        <p className="text-xs text-gray-500">{s.newItemHint}</p>
      </section>
    );
  }
  if (!data || !facts) {
    return (
      <section className={boxCls}>
        {header}
        <p className="flex items-center gap-2 text-xs text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> {t.common.loading}
        </p>
      </section>
    );
  }

  const busy: boolean = disabled || saving;
  const lang: LangKey = locale === "ru" ? "ru" : locale === "en" ? "en" : "ro";
  const blockers: ShopListingIssue[] = issues.filter(isDeveloperIssue);
  const missing: ShopListingIssue[] = issues.filter((i) => !isDeveloperIssue(i));
  const code = data.codeProduct;
  // Nothing to fill in while the item can never be shown as it is.
  const showForm: boolean = !code && blockers.length === 0 && (draft.visible || data.listing != null);
  const kind = check?.kind ?? null;
  const joined: boolean = draft.joinSlug != null;

  const toggle = (
    <div className="flex items-start gap-3">
      <ActiveToggle
        isActive={draft.visible}
        busy={saving}
        disabled={busy || (blockers.length > 0 && !draft.visible)}
        label={s.toggle}
        onToggle={() => patch({ visible: !draft.visible })}
      />
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-900">{s.toggle}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-gray-500">{s.hint}</p>
      </div>
    </div>
  );

  const openLink = data.url ? (
    <a
      href={data.url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 underline-offset-2 hover:underline"
    >
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      {s.open}
    </a>
  ) : null;

  const texts = (key: TextKey, label: string, opts: { rows?: number; hint?: string } = {}) => (
    <fieldset>
      <legend className="text-xs font-semibold text-gray-700">{label}</legend>
      {opts.hint ? <p className="text-[11px] text-gray-500">{opts.hint}</p> : null}
      <div className="mt-1.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {(
          [
            ["ro", s.langRo],
            ["ru", s.langRu],
            ["en", s.langEn],
          ] as const
        ).map(([l, name]) => (
          <label key={l} className={labelCls}>
            {name}
            {opts.rows ? (
              <textarea
                value={draft[key][l]}
                onChange={(e) => setText(key, l, e.target.value)}
                rows={opts.rows}
                maxLength={SHOP_LISTING_LIMITS[key]}
                placeholder={l === "en" ? s.enFallback : undefined}
                disabled={busy}
                className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
              />
            ) : (
              <Input
                value={draft[key][l]}
                onChange={(e) => setText(key, l, e.target.value)}
                maxLength={SHOP_LISTING_LIMITS[key]}
                placeholder={l === "en" ? s.enFallback : undefined}
                disabled={busy}
                className="mt-1 bg-white text-gray-900"
              />
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );

  const categoryOptions: MenuSelectOption<string>[] = SHOP_LISTING_CATEGORIES.map((c) => ({
    value: c,
    label: s.categories[c],
  }));
  const joinOptions: MenuSelectOption<string>[] = [
    { value: NO_JOIN, label: s.joinNone },
    ...data.targets
      .filter((x) => x.slug === draft.joinSlug || (kind != null && joinKindsMatch(kind, x.kind)))
      .map((x) => {
        const other: boolean = check?.areaCm != null && x.areaCm != null && !joinAreaFits(check.areaCm, x);
        return {
          value: x.slug,
          label: x.name[lang] || x.name.ro,
          description: other
            ? s.joinOtherArea(`${x.areaCm!.widthCm}×${x.areaCm!.heightCm}`)
            : s.categories[x.category],
          disabled: other,
        };
      }),
  ];
  // A join no longer possible stays visible in the picker, so it can be changed.
  if (draft.joinSlug && !joinOptions.some((o) => o.value === draft.joinSlug)) {
    joinOptions.push({ value: draft.joinSlug, label: draft.joinSlug });
  }

  const slugFixed: boolean = data.listing?.publishedAt != null && data.listing.slug !== "";
  const slugAuto: string = freeShopSlug(shopSlugFromName(draft.name.ro), taken);
  const originText: string = data.origin.replace(/^https?:\/\//, "");

  const fromPrice: number | null =
    live?.fromPrice !== undefined
      ? live.fromPrice
      : live?.sellPrice !== undefined && data.tiers.length === 0
        ? live.sellPrice
        : data.fromPrice;
  const unitFrom: number | null = live?.unitFrom !== undefined ? live.unitFrom : tierMin(data.tiers);
  const priceText: string =
    fromPrice == null || fromPrice <= 0
      ? s.noPrice
      : kind === "tshirt" || kind === "dtfItem"
        ? s.pricePlusPrint(formatPrice(unitFrom ?? fromPrice, lang))
        : unitFrom != null
          ? s.priceFrom(formatPrice(unitFrom, lang))
          : formatPrice(fromPrice, lang);
  const photoUrl: string | null = live?.photoUrl !== undefined ? (live.photoUrl ?? data.photoUrl) : data.photoUrl;

  return (
    <section ref={rootRef} className={boxCls} aria-labelledby={`${uid}-title`} data-shop-listing>
      {header}
      {toggle}

      {code ? (
        <div className="space-y-1 text-xs leading-snug text-gray-600">
          <p>{s.codeItem(code.name[lang] || code.name.ro)}</p>
          {code.options > code.own.length ? <p>{code.own.length > 1 ? s.codeItemColors(code.own.map((o) => o[lang] || o.ro).join(", ")) : s.codeItemColor}</p> : null}
          {data.facts.category.code === PILLOWS_CATEGORY_CODE ? <p data-shop-listing-print-site>{s.pillowPrintSite}</p> : null}
          {data.facts.category.code === MOUSE_PADS_CATEGORY_CODE ? <p data-shop-listing-both-sites>{s.mousePadBothSites}</p> : null}
          <p className="text-gray-500">{s.codeTexts}</p>
        </div>
      ) : null}

      {blockers.map((i) => (
        <p key={i} className="flex items-start gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          {s.needsDeveloper(s.issues[i])}
        </p>
      ))}

      {!code && blockers.length === 0 && showForm ? (
        missing.length > 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
            <p className="font-semibold">{s.missingTitle}</p>
            <ul className="mt-1 space-y-1">
              {missing.map((i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
                  {s.issues[i]}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-emerald-700" role="status">
            <Check className="h-4 w-4" aria-hidden />
            {s.ready}
          </p>
        )
      ) : null}

      {error ? (
        <p className="text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      {data.joinedCount > 0 && !draft.visible ? (
        <p className="text-xs font-medium text-amber-800">{s.joinedWarning(data.joinedCount)}</p>
      ) : null}
      {openLink}

      {showForm ? (
        <div className="flex flex-col gap-5 border-t border-sky-100 pt-4 lg:flex-row lg:gap-6">
          <div className="min-w-0 flex-1 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor={`${uid}-join`} className="text-xs font-semibold text-gray-700">
                  {s.joinLabel}
                </label>
                <MenuSelect
                  id={`${uid}-join`}
                  ariaLabel={s.joinLabel}
                  value={draft.joinSlug ?? NO_JOIN}
                  options={joinOptions}
                  onChange={(v) => patch({ joinSlug: v || null })}
                  disabled={busy}
                  searchable
                  searchPlaceholder={s.joinSearch}
                  className="mt-1"
                />
                {joined ? <p className="mt-1 text-[11px] text-gray-500">{s.joinHint}</p> : null}
              </div>
              {!joined ? (
                <div className="min-w-0">
                  <label htmlFor={`${uid}-category`} className="text-xs font-semibold text-gray-700">
                    {s.category}
                  </label>
                  <MenuSelect
                    id={`${uid}-category`}
                    ariaLabel={s.category}
                    value={draft.category ?? ""}
                    options={categoryOptions}
                    placeholder={s.categoryPlaceholder}
                    onChange={(v) => patch({ category: v as ShopCategorySlug })}
                    disabled={busy}
                    className="mt-1"
                  />
                </div>
              ) : null}
            </div>

            {!joined ? (
              <>
                {texts("name", s.name, { hint: s.textsHint })}
                {texts("subtitle", s.subtitle, { hint: s.subtitleHint })}
                {texts("description", s.description, { rows: 4 })}
              </>
            ) : null}

            {texts("optionLabel", s.optionLabel, { hint: s.optionLabelHint })}
            <label className="flex w-fit items-center gap-2 text-[11px] font-medium text-gray-500">
              <input
                type="color"
                value={draft.hex}
                onChange={(e) => patch({ hex: e.target.value })}
                disabled={busy}
                className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-gray-200 bg-white p-1"
              />
              {s.hex}
            </label>

            {kind === "dtfItem" && !joined ? (
              <label className="flex w-fit items-center gap-2 text-xs font-medium text-gray-600">
                <input
                  type="checkbox"
                  checked={draft.twoSides}
                  onChange={(e) => patch({ twoSides: e.target.checked })}
                  disabled={busy}
                  className="h-4 w-4 rounded border-gray-300"
                />
                {s.twoSides}
              </label>
            ) : null}

            {!joined ? (
              <div>
                <label htmlFor={`${uid}-slug`} className="text-xs font-semibold text-gray-700">
                  {s.address}
                </label>
                <div className="mt-1 flex min-w-0 items-center rounded-md border border-gray-300 bg-white text-sm">
                  <span className="shrink-0 pl-3 text-gray-400">{originText}/p/</span>
                  <input
                    id={`${uid}-slug`}
                    value={draft.slug}
                    onChange={(e) =>
                      patch({
                        slug: e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]+/g, "-")
                          .replace(/-{2,}/g, "-")
                          .replace(/^-/, "")
                          .slice(0, SHOP_LISTING_LIMITS.slug),
                      })
                    }
                    onBlur={() => {
                      if (draft.slug.endsWith("-")) patch({ slug: draft.slug.replace(/-+$/, "") });
                    }}
                    placeholder={slugAuto}
                    readOnly={slugFixed}
                    disabled={busy}
                    autoComplete="off"
                    spellCheck={false}
                    className={cn(
                      "h-9 min-w-0 flex-1 rounded-r-md bg-transparent pr-3 outline-none",
                      slugFixed ? "text-gray-500" : "text-gray-900",
                    )}
                  />
                </div>
                <p className="mt-1 text-[11px] text-gray-500">{slugFixed ? s.addressFixed : s.addressHint}</p>
              </div>
            ) : null}
          </div>

          <aside className="shrink-0 lg:w-[190px]">
            <p className="text-xs font-semibold text-gray-700">{s.preview}</p>
            <div className="mt-2 w-[170px] rounded-xl bg-white p-2.5 ring-1 ring-gray-100">
              <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-gray-50">
                {photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- catalog bucket URLs, sized by CSS
                  <img src={photoUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <ImageIcon className="h-8 w-8 text-gray-300" aria-hidden />
                )}
              </div>
              <p className="mt-2 text-[13px] leading-snug font-bold break-words text-gray-900">
                {joined
                  ? (check?.target?.name[lang] ?? draft.joinSlug)
                  : draft.name[lang] || draft.name.ro || draft.name.ru || "—"}
              </p>
              {!joined && (draft.subtitle[lang] || draft.subtitle.ro) ? (
                <p className="text-xs break-words text-gray-500">{draft.subtitle[lang] || draft.subtitle.ro}</p>
              ) : null}
{draft.optionLabel[lang] || draft.optionLabel.ro ? (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-600">
                <span
                  className="inline-block h-4 w-4 shrink-0 rounded-full border border-gray-300"
                  style={{ backgroundColor: draft.hex }}
                />
                {draft.optionLabel[lang] || draft.optionLabel.ro}
              </p>
              ) : null}
              <p className="mt-1 text-sm font-extrabold text-gray-900">{priceText}</p>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-gray-500">{s.photosHint}</p>
          </aside>
        </div>
      ) : null}
    </section>
  );
});
