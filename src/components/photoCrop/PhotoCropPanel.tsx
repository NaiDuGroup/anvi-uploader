"use client";

import { useState } from "react";
import { needsLook, withMode, type PhotoDecision } from "@/lib/photoCrop/decision";
import { cutPct, type CropMode, type PaperCm, type PhotoPx } from "@/lib/photoCrop/geometry";
import type { PhotoCropTexts } from "@/lib/photoCrop/texts";
import type { CropSkin } from "./cropSkin";
import { PhotoCropEditor } from "./PhotoCropEditor";
import { PrintedPhoto } from "./PrintedPhoto";

export interface CropPhoto {
  id: string;
  name: string;
  file: File;
  px: PhotoPx;
  preview: string;
  paper: PaperCm;
  /** «18×24». */
  sizeText: string;
  /** Ordered black and white. */
  gray?: boolean;
  decision: PhotoDecision;
}

/**
 * The crop step: every picture whose proportions differ from its paper, drawn
 * as it will come out; a tap opens it large. The caller holds the decisions and
 * draws the confirm button (`children`) — confirming is what accepts them.
 */
export function PhotoCropPanel({
  photos,
  texts: t,
  skin,
  busy = false,
  startWith = null,
  onChange,
  children,
}: {
  photos: readonly CropPhoto[];
  texts: PhotoCropTexts;
  skin: CropSkin;
  busy?: boolean;
  /** A picture opened large at once. */
  startWith?: string | null;
  onChange: (changes: ReadonlyMap<string, PhotoDecision>) => void;
  children?: React.ReactNode;
}) {
  const [openId, setOpenId] = useState<string | null>(startWith);
  const [showAll, setShowAll] = useState<boolean>(startWith != null);
  // What was confirmed when the step opened: a picture confirmed now does not vanish from under the finger.
  const [settled] = useState<ReadonlySet<string>>(() => new Set(photos.filter((p) => p.decision.confirmed).map((p) => p.id)));
  const hidden: number = photos.filter((p) => settled.has(p.id)).length;
  const shown: readonly CropPhoto[] = showAll || hidden === photos.length ? photos : photos.filter((p) => !settled.has(p.id));
  const modeOfAll = (m: CropMode): boolean => shown.every((p) => p.decision.choice.mode === m);
  const toLook: number = shown.filter((p) => needsLook(p.px, p.paper, p.decision)).length;
  const intro: string = modeOfAll("fill") ? t.introFill : modeOfAll("whole") ? t.introWhole : t.introMixed;
  const openAt: number = shown.findIndex((p) => p.id === openId);

  return (
    <div className={`flex flex-col gap-3 ${skin.text}`} data-crop-panel>
      <p className={`m-0 text-sm leading-snug ${skin.muted}`}>{intro}</p>
      {shown.length > 1 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="text-sm font-semibold">{t.forAll}</span>
          <ModeSwitch
            value={modeOfAll("fill") ? "fill" : modeOfAll("whole") ? "whole" : null}
            texts={t}
            skin={skin}
            disabled={busy}
            label={t.forAll}
            onChange={(m) => onChange(new Map(shown.map((p) => [p.id, withMode(p.decision, m)])))}
          />
        </div>
      ) : null}
      {toLook > 0 ? (
        <p role="status" className={`m-0 text-sm font-semibold ${skin.warnText}`}>
          {t.lookHint(toLook)}
        </p>
      ) : null}
      <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-3">
        {shown.map((p) => {
          const look: boolean = needsLook(p.px, p.paper, p.decision);
          const whole: boolean = p.decision.choice.mode === "whole";
          return (
            <li key={p.id} className="min-w-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpenId(p.id)}
                aria-label={`${t.open(p.name)}. ${p.sizeText}. ${whole ? t.margins : t.cut(cutPct(p.px, p.paper, p.decision.choice))}${look ? `. ${t.look}` : ""}`}
                className="flex w-full cursor-pointer flex-col gap-1 text-left disabled:cursor-default disabled:opacity-70"
                data-crop-tile={p.id}
              >
                <span className={`relative block w-full rounded-lg p-2.5 ${skin.soft} ${look ? skin.warnRing : ""}`}>
                  <PrintedPhoto src={p.preview} px={p.px} paper={p.paper} choice={p.decision.choice} gray={p.gray} />
                  {look ? <span className={`absolute top-1.5 left-1.5 rounded-md px-2 py-0.5 text-xs font-bold ${skin.warnBadge}`}>{t.look}</span> : null}
                </span>
                <span className="w-full truncate text-xs font-semibold">{p.name}</span>
                <span className={`text-xs ${look ? `font-semibold ${skin.warnText}` : skin.muted}`}>
                  {p.sizeText} · {whole ? t.margins : t.cut(cutPct(p.px, p.paper, p.decision.choice))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length < photos.length ? (
        <button type="button" onClick={() => setShowAll(true)} className={`min-h-10 self-start text-sm font-semibold underline ${skin.muted}`}>
          {t.showChosen(photos.length - shown.length)}
        </button>
      ) : null}
      {children}
      {openAt >= 0 ? (
        <PhotoCropEditor
          photos={shown}
          index={openAt}
          texts={t}
          skin={skin}
          onIndex={(i) => setOpenId(shown[i]!.id)}
          onChange={(id, d) => onChange(new Map([[id, d]]))}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  );
}

export function ModeSwitch({
  value,
  texts,
  skin,
  label,
  disabled = false,
  onChange,
}: {
  value: CropMode | null;
  texts: PhotoCropTexts;
  skin: CropSkin;
  label: string;
  disabled?: boolean;
  onChange: (m: CropMode) => void;
}) {
  return (
    <div role="group" aria-label={label} className={`flex overflow-hidden rounded-lg border ${skin.line}`}>
      {(["fill", "whole"] as const).map((m) => (
        <button
          key={m}
          type="button"
          disabled={disabled}
          aria-pressed={value === m}
          onClick={() => onChange(m)}
          className={`min-h-10 flex-1 px-3 text-sm font-semibold whitespace-nowrap transition-colors ${value === m ? skin.selected : "bg-white"}`}
        >
          {m === "fill" ? texts.fill : texts.whole}
        </button>
      ))}
    </div>
  );
}

/** Progress of the ready files while they are made and sent. */
export function CropProgress({ done, total, texts, skin }: { done: number; total: number; texts: PhotoCropTexts; skin: CropSkin }) {
  return (
    <div className="flex flex-col gap-1.5" role="status">
      <span className="text-sm font-semibold">{texts.preparing(done, total)}</span>
      <span className={`block h-2 overflow-hidden rounded-full ${skin.soft}`} aria-hidden="true">
        <span className={`block h-full transition-[width] ${skin.bar}`} style={{ width: `${total ? Math.max(4, (done / total) * 100) : 0}%` }} />
      </span>
    </div>
  );
}
