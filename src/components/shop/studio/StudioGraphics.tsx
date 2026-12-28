"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { GRAPHICS } from "@/lib/studio/graphics/catalog.gen";
import { GRAPHIC_SECTION_NAMES } from "@/lib/studio/graphics/sectionNames";
import { GRAPHIC_SECTIONS, type GraphicArt, type GraphicEntry, type GraphicSection } from "@/lib/studio/graphics/types";
import { graphicArt, loadGraphicSection } from "@/lib/studio/graphicFiles";
import { findGraphics } from "@/lib/studio/graphicSearch";
import type { StudioEditorKey } from "@/lib/studio/i18n.editor";
import type { StudioT } from "@/lib/studio/i18n";
import type { ShopLang } from "@/lib/storefront/i18n";
import { ShopSelect } from "../ShopSelect";
import { StudioButton, inputCls } from "./StudioUi";

/**
 * Library of graphics: sections, a search over all of them, a tap adds the
 * drawing. The drawings of a section are one small file, loaded when the
 * section (or a hit of the search in it) is first shown.
 */
export function StudioGraphics({ t, lang, onAdd }: { t: StudioT<StudioEditorKey>; lang: ShopLang; onAdd: (entry: GraphicEntry, art: GraphicArt) => void }) {
  const [section, setSection] = useState<GraphicSection>(GRAPHIC_SECTIONS[0]);
  const [query, setQuery] = useState("");
  const gridRef = useRef<HTMLDivElement>(null);
  const searching: boolean = query.trim() !== "";
  const shown = useMemo(() => (searching ? findGraphics(query) : GRAPHICS.filter((g) => g.section === section)), [searching, query, section]);
  const files = useSections(shown);
  const gridId = useId();
  const pick = (s: GraphicSection): void => {
    setSection(s);
    gridRef.current?.scrollTo({ top: 0 });
  };

  return (
    <div className="flex flex-col gap-2.5" data-studio-graphics="">
      <input
        type="search"
        className={inputCls}
        value={query}
        maxLength={60}
        placeholder={t("artSearch")}
        aria-label={t("artSearch")}
        aria-controls={gridId}
        onChange={(e) => {
          setQuery(e.target.value);
          gridRef.current?.scrollTo({ top: 0 });
        }}
      />
      {/* The narrow panel of a computer has no room for 14 chips: a list there, a strip to swipe on phones. */}
      {searching ? null : (
        <div className="max-md:hidden">
          <ShopSelect value={section} options={GRAPHIC_SECTIONS.map((s) => ({ value: s, label: GRAPHIC_SECTION_NAMES[lang][s] }))} onChange={pick} className={inputCls} ariaLabel={t("artSection")} />
        </div>
      )}
      {searching ? null : (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:hidden">
          {GRAPHIC_SECTIONS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={section === s}
              onClick={() => pick(s)}
              className={`min-h-9 shrink-0 rounded-full border-[1.5px] px-3 text-[13px] font-bold ${section === s ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white text-(--ink)"}`}
            >
              {GRAPHIC_SECTION_NAMES[lang][s]}
            </button>
          ))}
        </div>
      )}
      {files.failed ? (
        <div className="flex flex-col gap-2" role="alert">
          <p className="m-0 text-sm text-(--muted2)">{t("artLoadError")}</p>
          <StudioButton onClick={files.retry}>{t("artRetry")}</StudioButton>
        </div>
      ) : null}
      <p className="m-0 text-sm text-(--muted2)" role="status">
        {shown.length === 0 ? t("artNone") : ""}
      </p>
      <div ref={gridRef} id={gridId} className="grid max-h-[26rem] grid-cols-4 gap-2 overflow-y-auto overscroll-contain max-md:max-h-none max-md:overflow-visible">
        {shown.map((g) => {
          const art = graphicArt(g);
          return (
            <button
              key={g.id}
              type="button"
              title={g.name[lang]}
              aria-label={g.name[lang]}
              disabled={!art}
              data-graphic={g.id}
              onClick={() => art && onAdd(g, art)}
              className="grid aspect-square min-h-12 place-items-center rounded-[10px] border-[1.5px] border-(--line) bg-white p-1.5 hover:border-(--ink)"
            >
              {art ? <ArtPicture art={art} /> : <span className="h-6 w-6 rounded bg-(--soft)" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The files of the sections these graphics are in. */
function useSections(shown: readonly GraphicEntry[]): { failed: boolean; retry: () => void } {
  const needed: string = [...new Set(shown.map((g) => g.section))].sort().join(" ");
  const [, setLoaded] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    for (const s of needed.split(" ").filter(Boolean) as GraphicSection[]) {
      loadGraphicSection(s).then(
        () => live && setLoaded((n) => n + 1),
        () => live && setFailed(needed),
      );
    }
    return () => {
      live = false;
    };
  }, [needed, attempt]);
  return {
    failed: failed === needed,
    retry: () => {
      setFailed(null);
      setAttempt((n) => n + 1);
    },
  };
}

export function ArtPicture({ art, colors = art.colors }: { art: GraphicArt; colors?: readonly string[] }) {
  return (
    <svg viewBox={`0 0 ${art.w} ${art.h}`} className="h-full max-h-full w-full max-w-full" aria-hidden="true">
      {art.paths.map((p, i) => (
        <path key={i} d={p.d} fill={colors[p.c]} fillRule={p.e ? "evenodd" : "nonzero"} />
      ))}
    </svg>
  );
}
