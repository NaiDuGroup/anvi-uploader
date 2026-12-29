"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Gift, ImageIcon, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { uploadStockPhoto } from "@/app/admin/_components/stock/unified/stockApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import {
  GIFT_SET_ROLES,
  isReadyColourSoldOut,
  readySetPricedTemplate,
  templatesWithoutDealerPrice,
  type ReadySetVariantPrice,
  type GiftSetKind,
  type GiftSetRole,
  type GiftSetTemplate,
  type GiftSetTemplateError,
} from "@/lib/giftSet/giftSet";

interface StockStatus {
  boxes: Record<string, { name: string; stock: number }>;
  /** `price`: stock card prices of the first colour (a ready set is sold at them). */
  readyItems: Record<
    string,
    {
      name: string;
      variants: number;
      price?: ReadySetVariantPrice | null;
      colours?: { sku: string; label: string; hex: string | null }[];
    }
  >;
}

type Status = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; text: string };

/** Numbers are edited as text (comma or dot), stored as numbers on save. */
type Draft = Omit<GiftSetTemplate, "retailPriceMdl" | "dealerPriceMdl"> & {
  retailPriceMdl: string;
  dealerPriceMdl: string;
};

function toDraft(t: GiftSetTemplate): Draft {
  return { ...structuredClone(t), retailPriceMdl: String(t.retailPriceMdl), dealerPriceMdl: t.dealerPriceMdl == null ? "" : String(t.dealerPriceMdl) };
}

function fromDraft(d: Draft): unknown {
  return { ...d, dealerPriceMdl: d.dealerPriceMdl.trim() === "" ? null : d.dealerPriceMdl, retailPriceMdl: d.retailPriceMdl };
}

/**
 * «Фото набора»: the picture of the set card in the order wizard. Uploaded to
 * the stock photo bucket like item photos (`uploadStockPhoto`); kept as the
 * storage key in the template, saved with «Сохранить шаблоны».
 */
function TemplatePhotoField({
  imageKey,
  name,
  onChange,
  testId,
}: {
  imageKey: string | null;
  name: string;
  onChange: (key: string | null) => void;
  testId: string;
}) {
  const { t } = useLanguageStore();
  const c = t.giftSet.cards;
  const [busy, setBusy] = useState<boolean>(false);
  const [failed, setFailed] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const url = imageKey ? publicAssetUrlFromStorageKey(imageKey) : null;

  async function upload(file: File | undefined): Promise<void> {
    if (!file || !file.type.startsWith("image/")) return;
    setBusy(true);
    setFailed(false);
    try {
      onChange(await uploadStockPhoto(file));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="mt-3 flex items-center gap-3" data-testid={testId}>
      <span className="flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
        {busy ? (
          <Loader2 className="h-5 w-5 animate-spin text-gray-400" aria-hidden />
        ) : url ? (
          // eslint-disable-next-line @next/next/no-img-element -- catalog bucket URL, sized by CSS
          <img src={url} alt={c.photoAlt(name)} className="h-full w-full object-contain" />
        ) : (
          <ImageIcon className="h-6 w-6 text-gray-300" aria-hidden />
        )}
      </span>
      <div className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="font-medium text-gray-700">{c.settingsPhoto}</span>
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={busy}
            data-testid={`${testId}-input`}
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" aria-hidden />
            {url ? c.settingsPhotoReplace : c.settingsPhotoUpload}
          </Button>
          {url ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onChange(null)}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {c.settingsPhotoRemove}
            </Button>
          ) : null}
        </div>
        <span className="text-[11px] text-gray-500">{c.settingsPhotoHint}</span>
        {failed ? <span className="text-[11px] text-red-600" role="alert">{c.settingsPhotoFailed}</span> : null}
      </div>
    </div>
  );
}

function newTemplateId(existing: readonly Draft[]): string {
  for (let i = existing.length + 1; ; i++) {
    const id = `set_${i}`;
    if (!existing.some((t) => t.id === id)) return id;
  }
}

/**
 * Settings «Шаблоны наборов» (superadmin): the gift sets the order wizard
 * offers under «Набор» — name, kind, retail / dealer price, box, components
 * (assembled) or the stock item + print places (ready). Saved on its own
 * button (`PUT /api/admin/gift-sets`).
 */
export default function GiftSetTemplatesSettingsSection() {
  const { t } = useLanguageStore();
  const g = t.giftSet;
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [stock, setStock] = useState<StockStatus>({ boxes: {}, readyItems: {} });
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [errors, setErrors] = useState<GiftSetTemplateError[]>([]);
  const [creating, setCreating] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = (data: { templates: GiftSetTemplate[]; stock: StockStatus }) => {
    setDrafts(data.templates.map(toDraft));
    setStock(data.stock);
  };

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/gift-sets", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d) load(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const patch = (i: number, p: Partial<Draft>) =>
    setDrafts((prev) => (prev ? prev.map((d, k) => (k === i ? { ...d, ...p } : d)) : prev));

  const save = async () => {
    if (!drafts) return;
    setStatus({ kind: "saving" });
    setErrors([]);
    try {
      const res = await fetch("/api/admin/gift-sets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templates: drafts.map(fromDraft) }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setErrors((body?.errors as GiftSetTemplateError[] | undefined) ?? []);
        setStatus({ kind: "error", text: g.saveFailed });
        return;
      }
      load(body);
      setStatus({ kind: "saved" });
    } catch {
      setStatus({ kind: "error", text: g.saveFailed });
    }
  };

  const createReadyItem = async (templateId: string) => {
    setCreating(templateId);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/gift-sets/ready-item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId }),
      });
      if (res.ok) {
        setNotice(g.readyItemCreated);
        const r = await fetch("/api/admin/gift-sets", { cache: "no-store" });
        if (r.ok) load(await r.json());
      } else {
        setNotice(g.saveFailed);
      }
    } finally {
      setCreating(null);
    }
  };

  if (!drafts) return null;
  const parsedForWarn = drafts.map((d) => ({ ...d, retailPriceMdl: Number(d.retailPriceMdl) || 0, dealerPriceMdl: d.dealerPriceMdl.trim() ? Number(d.dealerPriceMdl) : null }));
  const noDealer = templatesWithoutDealerPrice(parsedForWarn);
  const errorFor = (i: number) => errors.find((e) => e.index === i);

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm" data-testid="gift-set-templates">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-500">
        <Gift className="h-4 w-4" aria-hidden />
        {g.settingsTitle}
      </h2>
      <p className="mb-2 text-xs text-gray-500">{g.settingsHint}</p>
      <p className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900" data-testid="gift-set-price-note">
        {g.settingsPriceNote}
      </p>
      {noDealer.length > 0 ? (
        <p className="mb-3 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {g.warnNoDealer(noDealer.map((x) => `«${x.name}»`).join(", "))}
        </p>
      ) : null}
      <div className="flex flex-col gap-4">
        {drafts.map((d, i) => {
          const err = errorFor(i);
          const box = d.boxSku ? stock.boxes[d.boxSku] : undefined;
          const ready = d.readyItemSku ? stock.readyItems[d.readyItemSku] : undefined;
          // A ready set: the price comes from its stock card (template price only when the card has none).
          const readyPrice =
            d.kind === "ready"
              ? readySetPricedTemplate(
                  {
                    kind: d.kind,
                    retailPriceMdl: Number(d.retailPriceMdl.replace(",", ".")) || 0,
                    dealerPriceMdl: d.dealerPriceMdl.trim() ? Number(d.dealerPriceMdl.replace(",", ".")) : null,
                  },
                  ready?.price,
                )
              : null;
          return (
            <div key={i} className="rounded-lg border border-gray-200 p-3" data-testid={`gift-set-template-${d.id}`}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
                <label className="text-xs text-gray-600">
                  {g.name}
                  <Input value={d.name} onChange={(e) => patch(i, { name: e.target.value })} />
                </label>
                <label className="text-xs text-gray-600">
                  {g.kind}
                  <MenuSelect<GiftSetKind>
                    buttonClassName="rounded-md px-2 text-sm"
                    ariaLabel={g.kind}
                    value={d.kind}
                    onChange={(kind) => patch(i, { kind })}
                    options={[
                      { value: "assembled", label: g.kindAssembled },
                      { value: "ready", label: g.kindReady },
                    ]}
                  />
                </label>
                {readyPrice ? (
                  <>
                    <label className="text-xs text-gray-600">
                      {g.retailPrice}
                      <Input value={String(readyPrice.retailPriceMdl)} readOnly disabled data-testid={`gift-set-ready-retail-${d.id}`} />
                    </label>
                    <label className="text-xs text-gray-600">
                      {g.dealerPrice}
                      <Input
                        value={readyPrice.dealerPriceMdl == null ? "" : String(readyPrice.dealerPriceMdl)}
                        placeholder={g.dealerPricePlaceholder}
                        readOnly
                        disabled
                        data-testid={`gift-set-ready-dealer-${d.id}`}
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="text-xs text-gray-600">
                      {g.retailPrice}
                      <Input inputMode="decimal" value={d.retailPriceMdl} onChange={(e) => patch(i, { retailPriceMdl: e.target.value })} />
                    </label>
                    <label className="text-xs text-gray-600">
                      {g.dealerPrice}
                      <Input
                        inputMode="decimal"
                        placeholder={g.dealerPricePlaceholder}
                        value={d.dealerPriceMdl}
                        onChange={(e) => patch(i, { dealerPriceMdl: e.target.value })}
                        className={d.dealerPriceMdl.trim() === "" ? "border-amber-300 bg-amber-50/50" : undefined}
                      />
                    </label>
                  </>
                )}
                <label className="flex items-center gap-1.5 self-end pb-2 text-xs text-gray-600">
                  <input type="checkbox" checked={d.active} onChange={(e) => patch(i, { active: e.target.checked })} />
                  {g.active}
                </label>
              </div>

              {readyPrice ? (
                <p className="mt-1 text-[11px] text-gray-500" data-testid={`gift-set-ready-price-hint-${d.id}`}>
                  {g.readyPriceFromStock(d.readyItemSku ?? "")}
                </p>
              ) : null}

              <TemplatePhotoField
                imageKey={d.imageUrl ?? null}
                name={d.name}
                onChange={(key) => patch(i, { imageUrl: key })}
                testId={`gift-set-photo-${d.id}`}
              />

              {d.kind === "assembled" ? (
                <div className="mt-3 flex flex-col gap-2">
                  <label className="text-xs text-gray-600">
                    {g.boxSku} <span className="text-gray-400">— {g.boxSkuHint}</span>
                    <Input value={d.boxSku ?? ""} onChange={(e) => patch(i, { boxSku: e.target.value.trim() || null })} className="max-w-xs" />
                    {d.boxSku ? (
                      box ? (
                        <span className="text-[11px] text-emerald-700">
                          {box.name} · {g.stockLeft(box.stock)}
                        </span>
                      ) : (
                        <span className="text-[11px] text-amber-700">{g.boxNotInStock(d.boxSku)}</span>
                      )
                    ) : null}
                  </label>
                  <p className="text-xs font-medium text-gray-700">{g.components}</p>
                  {d.components.map((c, ci) => (
                    <div key={ci} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1.5fr_0.7fr_auto]">
                      <MenuSelect<GiftSetRole>
                        ariaLabel={g.componentRole}
                        buttonClassName="rounded-md px-2 text-sm"
                        value={c.role}
                        onChange={(role) =>
                          patch(i, { components: d.components.map((x, k) => (k === ci ? { ...x, role } : x)) })
                        }
                        options={GIFT_SET_ROLES.map((r) => ({ value: r, label: g.roleNames[r] }))}
                      />
                      <Input
                        aria-label={g.componentLabel}
                        value={c.label}
                        onChange={(e) => patch(i, { components: d.components.map((x, k) => (k === ci ? { ...x, label: e.target.value } : x)) })}
                      />
                      <Input
                        aria-label={g.skuMatch}
                        title={g.skuMatchHint}
                        placeholder={g.skuMatchHint}
                        value={c.skuMatch}
                        onChange={(e) => patch(i, { components: d.components.map((x, k) => (k === ci ? { ...x, skuMatch: e.target.value } : x)) })}
                      />
                      <Input
                        aria-label={g.weight}
                        title={g.weightHint}
                        inputMode="decimal"
                        value={String(c.weight)}
                        onChange={(e) =>
                          patch(i, {
                            components: d.components.map((x, k) => (k === ci ? { ...x, weight: Number(e.target.value.replace(",", ".")) || 0 } : x)),
                          })
                        }
                      />
                      <button
                        type="button"
                        className="text-xs text-gray-500 hover:text-red-600"
                        onClick={() => patch(i, { components: d.components.filter((_, k) => k !== ci) })}
                      >
                        {g.removeRow}
                      </button>
                    </div>
                  ))}
                  {d.components.length < GIFT_SET_ROLES.length ? (
                    <button
                      type="button"
                      className="inline-flex w-fit items-center gap-1 text-xs font-medium text-amber-700 hover:underline"
                      onClick={() => {
                        const role = GIFT_SET_ROLES.find((r) => !d.components.some((c) => c.role === r))!;
                        patch(i, { components: [...d.components, { role, label: g.roleNames[role], skuMatch: "", weight: 1 }] });
                      }}
                    >
                      <Plus className="h-3 w-3" aria-hidden />
                      {g.addComponent}
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="mt-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="text-xs text-gray-600">
                      {g.readyItemSku}
                      <Input value={d.readyItemSku ?? ""} onChange={(e) => patch(i, { readyItemSku: e.target.value.trim() || null })} className="w-56" />
                    </label>
                    {d.readyItemSku && ready ? (
                      <span className="pb-2 text-[11px] text-emerald-700">
                        {ready.name} · {g.readyItemFound(ready.variants)}
                      </span>
                    ) : (
                      <>
                        <span className="pb-2 text-[11px] text-amber-700">{g.readyItemNotFound}</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={creating === d.id || !d.readyItemSku}
                          onClick={() => void createReadyItem(d.id)}
                        >
                          {g.createReadyItem}
                        </Button>
                      </>
                    )}
                  </div>
                  {ready?.colours?.length ? (
                    <fieldset data-testid={`gift-set-sold-out-${d.id}`}>
                      <legend className="text-xs font-medium text-gray-700">{g.settingsSoldOut}</legend>
                      <p className="mb-1.5 text-[11px] text-gray-500">{g.settingsSoldOutHint}</p>
                      <div className="flex flex-wrap gap-2">
                        {ready.colours.map((colour) => {
                          const out = isReadyColourSoldOut(d, colour.sku);
                          return (
                            <label
                              key={colour.sku}
                              className={cn(
                                "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs",
                                out ? "border-red-300 bg-red-50 text-red-800" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={out}
                                data-testid={`gift-set-sold-out-${colour.sku}`}
                                onChange={(e) => {
                                  const others = (d.soldOutSkus ?? []).filter((s) => s.toUpperCase() !== colour.sku.toUpperCase());
                                  patch(i, { soldOutSkus: e.target.checked ? [...others, colour.sku] : others });
                                }}
                              />
                              <span
                                className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/10"
                                style={{ backgroundColor: colour.hex ?? "#e5e7eb" }}
                                aria-hidden
                              />
                              <span>
                                {colour.label}
                                {out ? <span className="font-semibold"> · {g.soldOut}</span> : null}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  ) : null}
                  <p className="text-xs font-medium text-gray-700">{g.zones}</p>
                  {d.zones.map((z, zi) => (
                    <div key={zi} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1.5fr_0.7fr_0.7fr_0.7fr_auto]">
                      <Input
                        aria-label="id"
                        value={z.id}
                        onChange={(e) => patch(i, { zones: d.zones.map((x, k) => (k === zi ? { ...x, id: e.target.value } : x)) })}
                      />
                      <Input
                        aria-label={g.zoneLabel}
                        value={z.label}
                        onChange={(e) => patch(i, { zones: d.zones.map((x, k) => (k === zi ? { ...x, label: e.target.value } : x)) })}
                      />
                      <Input
                        aria-label={g.zoneWidth}
                        title={g.zoneWidth}
                        inputMode="decimal"
                        value={String(z.widthCm)}
                        onChange={(e) =>
                          patch(i, { zones: d.zones.map((x, k) => (k === zi ? { ...x, widthCm: Number(e.target.value.replace(",", ".")) || 0 } : x)) })
                        }
                      />
                      <Input
                        aria-label={g.zoneHeight}
                        title={g.zoneHeight}
                        inputMode="decimal"
                        value={String(z.heightCm)}
                        onChange={(e) =>
                          patch(i, { zones: d.zones.map((x, k) => (k === zi ? { ...x, heightCm: Number(e.target.value.replace(",", ".")) || 0 } : x)) })
                        }
                      />
                      <Input
                        aria-label={g.weight}
                        title={g.weightHint}
                        inputMode="decimal"
                        value={String(z.weight)}
                        onChange={(e) =>
                          patch(i, { zones: d.zones.map((x, k) => (k === zi ? { ...x, weight: Number(e.target.value.replace(",", ".")) || 0 } : x)) })
                        }
                      />
                      <button
                        type="button"
                        className="text-xs text-gray-500 hover:text-red-600"
                        onClick={() => patch(i, { zones: d.zones.filter((_, k) => k !== zi) })}
                      >
                        {g.removeRow}
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="inline-flex w-fit items-center gap-1 text-xs font-medium text-amber-700 hover:underline"
                    onClick={() => patch(i, { zones: [...d.zones, { id: `zone_${d.zones.length + 1}`, label: "", widthCm: 5, heightCm: 5, weight: 100 }] })}
                  >
                    <Plus className="h-3 w-3" aria-hidden />
                    {g.addZone}
                  </button>
                </div>
              )}
              <div className="mt-2 flex items-center justify-between gap-2">
                {err ? <span className="text-xs text-red-600">{err.issue}</span> : <span />}
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-red-600"
                  onClick={() => setDrafts((prev) => (prev ? prev.filter((_, k) => k !== i) : prev))}
                >
                  <Trash2 className="h-3 w-3" aria-hidden />
                  {g.removeTemplate}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setDrafts((prev) =>
              prev
                ? [
                    ...prev,
                    {
                      id: newTemplateId(prev),
                      name: "",
                      kind: "assembled",
                      active: true,
                      retailPriceMdl: "",
                      dealerPriceMdl: "",
                      boxSku: null,
                      components: [
                        { role: "notebook", label: g.roleNames.notebook, skuMatch: "", weight: 1 },
                        { role: "pen", label: g.roleNames.pen, skuMatch: "", weight: 1 },
                      ],
                      readyItemSku: null,
                      zones: [],
                    },
                  ]
                : prev,
            )
          }
        >
          <Plus className="h-4 w-4" aria-hidden />
          {g.add}
        </Button>
        <Button type="button" size="sm" onClick={() => void save()} disabled={status.kind === "saving"} data-testid="gift-set-save">
          {status.kind === "saving" ? g.saving : g.save}
        </Button>
        {status.kind === "saved" ? <span className="text-xs text-emerald-700">{g.saved}</span> : null}
        {status.kind === "error" ? <span className="text-xs text-red-700">{status.text}</span> : null}
        {notice ? <span className="text-xs text-gray-600">{notice}</span> : null}
      </div>
    </section>
  );
}
