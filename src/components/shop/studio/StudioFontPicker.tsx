"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  STUDIO_FONT_MOODS,
  fontMoodName,
  hasCyrillic,
  pickStudioFonts,
  studioFontByFamily,
  studioFontCss,
  type StudioFont,
  type StudioFontMood,
} from "@/lib/studio/fontCatalog";
import type { StudioEditorKey } from "@/lib/studio/i18n.editor";
import type { StudioT } from "@/lib/studio/i18n";
import type { ShopLang } from "@/lib/storefront/i18n";
import { CheckIcon, ChevronDownIcon } from "../ShopIcons";
import { FieldLabel, inputCls } from "./StudioUi";

/**
 * Font picker of a text: the fonts by mood, a search, every row written in its
 * own font with the customer's words. It opens in place (no popup), so it
 * works the same in the side panel and in the phone's sheet. A row takes its
 * font only once it is scrolled into view: a font file is downloaded for the
 * rows seen, not for all of them.
 */
export function StudioFontPicker({
  t,
  lang,
  value,
  text,
  onChange,
}: {
  t: StudioT<StudioEditorKey>;
  lang: ShopLang;
  /** `fontFamily` of the text. */
  value: string;
  /** The text itself: the sample of every row. */
  text: string;
  onChange: (family: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mood, setMood] = useState<StudioFontMood | null>(null);
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const labelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  // Opened low in a short panel (the phone's sheet): the list comes into view.
  useEffect(() => {
    if (open) rootRef.current?.scrollIntoView({ block: "start" });
  }, [open]);
  const current = studioFontByFamily(value);
  const sample: string = text.split("\n").find((x) => x.trim())?.trim().slice(0, 28) ?? "";
  const fonts = useMemo(() => pickStudioFonts({ mood, query, text }), [mood, query, text]);

  const toggle = () => {
    // Opens on the mood of the font in use.
    if (!open) {
      setMood(current?.mood ?? null);
      setQuery("");
    }
    setOpen(!open);
  };
  const pickMood = (m: StudioFontMood | null) => {
    setMood(m);
    listRef.current?.scrollTo({ top: 0 });
  };
  const chip = (m: StudioFontMood | null, label: string) => (
    <button
      key={m ?? "all"}
      type="button"
      aria-pressed={mood === m}
      onClick={() => pickMood(m)}
      className={`min-h-9 shrink-0 rounded-full border-[1.5px] px-3 text-[13px] font-bold ${mood === m ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white text-(--ink)"}`}
    >
      {label}
    </button>
  );

  return (
    <div ref={rootRef} className="flex scroll-mt-2 flex-col gap-1.5" data-font-picker="">
      <span id={labelId}>
        <FieldLabel>{t("font")}</FieldLabel>
      </span>
      <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={`${t("font")}: ${current?.label ?? value}`} onClick={toggle} className={`${inputCls} flex items-center gap-2 text-left`}>
        <span className="min-w-0 flex-1 truncate" style={current ? { fontFamily: studioFontCss(current) } : undefined}>
          {current?.label ?? value}
        </span>
        <ChevronDownIcon size={18} className={`shrink-0 text-(--muted2) transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div id={panelId} className="flex flex-col gap-2 rounded-[10px] border-[1.5px] border-(--line) p-2">
          <input
            type="search"
            className={inputCls}
            value={query}
            placeholder={t("fontSearch")}
            aria-label={t("fontSearch")}
            onChange={(e) => {
              // A search looks through all the moods.
              if (e.target.value && !query) setMood(null);
              setQuery(e.target.value);
            }}
          />
          <div className="flex gap-1.5 max-md:-mx-2 max-md:overflow-x-auto max-md:px-2 max-md:pb-1 md:flex-wrap">
            {chip(null, t("fontAll"))}
            {STUDIO_FONT_MOODS.map((m) => chip(m, fontMoodName(m, lang)))}
          </div>
          <div ref={listRef} role="group" aria-labelledby={labelId} className="flex max-h-72 flex-col overflow-y-auto overscroll-contain">
            {fonts.length === 0 ? <p className="m-0 px-2 py-3 text-sm text-(--muted2)">{t("fontNone")}</p> : null}
            {fonts.map((f) => (
              <FontRow key={f.id} font={f} sample={sample} chosen={f.family === value} badge={f.latinOnly ? t("latinOnly") : null} onPick={() => onChange(f.family)} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FontRow({ font, sample, chosen, badge, onPick }: { font: StudioFont; sample: string; chosen: boolean; badge: string | null; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState<boolean>(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  // A Cyrillic text cannot be shown in a font without Cyrillic: its name is the sample then.
  const shown: string = !sample || (font.latinOnly && hasCyrillic(sample)) ? font.label : sample;
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={chosen}
      aria-label={badge ? `${font.label}, ${badge}` : font.label}
      onClick={onPick}
      className={`flex min-h-14 shrink-0 items-center gap-2 rounded-lg px-2 py-1 text-left ${chosen ? "bg-(--soft)" : "hover:bg-(--soft)"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[21px] leading-[1.45]" style={seen ? { fontFamily: studioFontCss(font) } : undefined}>
          {shown}
        </span>
        <span className="block truncate text-[11px] font-semibold text-(--muted2)">
          {font.label}
          {badge ? ` · ${badge}` : ""}
        </span>
      </span>
      <span className="grid w-[18px] shrink-0 place-items-center text-(--gold-ink)">{chosen ? <CheckIcon size={18} /> : null}</span>
    </button>
  );
}
