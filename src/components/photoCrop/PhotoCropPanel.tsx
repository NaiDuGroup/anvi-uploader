"use client";

import { useEffect, useRef, useState } from "react";
import { needsLook, withAsIs, withMode, type PhotoDecision } from "@/lib/photoCrop/decision";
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
  /** Nothing is asked about it: listed only on request (studio and dealers). */
  aside?: boolean;
  /** A CMYK picture this choice turns into RGB. */
  cmykLost?: boolean;
  /** Resolution left when this choice has to make the picture smaller. */
  lowerDpi?: number | null;
  /** «22×30 см»: the size the file was made for, when it is not the ordered one. */
  ownSize?: string;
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
  columns = "grid-cols-2 sm:grid-cols-3",
  onChange,
  children,
}: {
  photos: readonly CropPhoto[];
  texts: PhotoCropTexts;
  skin: CropSkin;
  busy?: boolean;
  /** A picture opened large at once. */
  startWith?: string | null;
  /** Column classes of the grid. */
  columns?: string;
  onChange: (changes: ReadonlyMap<string, PhotoDecision>) => void;
  children?: React.ReactNode;
}) {
  const [openId, setOpenId] = useState<string | null>(startWith);
  const [showAll, setShowAll] = useState<boolean>(startWith != null);
  // What was confirmed when the step opened: a picture confirmed now does not vanish from under the finger.
  const [settled] = useState<ReadonlySet<string>>(() => new Set(photos.filter((p) => p.decision.confirmed).map((p) => p.id)));
  const open: readonly CropPhoto[] = photos.filter((p) => !settled.has(p.id));
  const asked: readonly CropPhoto[] = photos.filter((p) => !p.aside || !settled.has(p.id));
  const base: readonly CropPhoto[] = showAll ? photos : [open, asked].find((list) => list.length) ?? photos;
  /** «To check»: the pictures marked when it was pressed. One that has been looked at stays until the customer switches. */
  const [checking, setChecking] = useState<ReadonlySet<string> | null>(null);
  const toLook: readonly CropPhoto[] = base.filter((p) => needsLook(p.px, p.paper, p.decision));
  const picked: readonly CropPhoto[] = checking ? base.filter((p) => checking.has(p.id)) : base;
  const onlyMarked: boolean = checking != null && picked.length > 0;
  const shown: readonly CropPhoto[] = onlyMarked ? picked : base;
  // Once there was something to check, the lines about it stay: the grid must not jump when the last mark goes.
  const [hadMarks, setHadMarks] = useState<boolean>(toLook.length > 0);
  if (!hadMarks && toLook.length > 0) setHadMarks(true);
  const count = (way: PrintWay): number => shown.filter((p) => printWay(p.decision) === way).length;
  const wholeCount: number = count("whole");
  const asIsCount: number = count("asIs");
  const wayOfAll: PrintWay | null = asIsCount && asIsCount === shown.length ? "asIs" : asIsCount ? null : wholeCount === 0 ? "fill" : wholeCount === shown.length ? "whole" : null;
  const intro: string = wayOfAll === "asIs" && t.asIs ? t.asIs.intro : wayOfAll === "fill" ? t.introFill : wayOfAll === "whole" ? t.introWhole : t.introMixed;
  const openAt: number = shown.findIndex((p) => p.id === openId);

  // Back from the large view: the grid is where the last picture looked at is, not where the first one was opened.
  const listRef = useRef<HTMLUListElement>(null);
  const trip = useRef<{ from: string; to: string } | null>(null);
  useEffect(() => {
    if (openId) {
      trip.current = { from: trip.current?.from ?? openId, to: openId };
      return;
    }
    const done = trip.current;
    trip.current = null;
    if (!done || done.from === done.to) return;
    const tile = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-crop-tile]") ?? [])].find((el) => el.dataset.cropTile === done.to);
    tile?.focus({ preventScroll: true });
    tile?.scrollIntoView({ block: "center" });
  }, [openId]);

  return (
    <div className={`flex flex-col gap-3 ${skin.text}`} data-crop-panel>
      <p className={`m-0 text-sm leading-snug ${skin.muted}`}>{intro}</p>
      {hadMarks ? (
        <p role="status" data-crop-look className={`m-0 text-sm font-semibold ${toLook.length ? skin.warnText : skin.muted}`}>
          {toLook.length ? t.lookHint(toLook.length) : t.nothingToCheck}
        </p>
      ) : null}
      {hadMarks && base.length > 1 ? (
        <Segmented
          value={onlyMarked ? "check" : "all"}
          label={t.showLabel}
          skin={skin}
          options={[
            { value: "check", label: t.showToCheck(toLook.length), disabled: !toLook.length && !onlyMarked },
            { value: "all", label: t.showAll(base.length) },
          ]}
          // Pressed again: only what is still left. Nothing left: the list stays as it is.
          onChange={(v) => (v === "all" ? setChecking(null) : toLook.length ? setChecking(new Set(toLook.map((p) => p.id))) : undefined)}
        />
      ) : null}
      {shown.length > 1 || t.asIs ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {shown.length > 1 ? <span className="text-sm font-semibold">{onlyMarked ? t.forShown : t.forAll}</span> : null}
          <ModeSwitch
            value={wayOfAll}
            texts={t}
            skin={skin}
            disabled={busy}
            label={onlyMarked ? t.forShown : t.forAll}
            onChange={(way) => onChange(new Map(shown.map((p) => [p.id, way === "asIs" ? withAsIs(p.decision) : withMode(p.decision, way)])))}
          />
          {wayOfAll == null ? (
            <span className={`w-full text-sm ${skin.muted}`} data-crop-mixed>
              {asIsCount && t.asIs ? t.asIs.mixedNow(shown.length - wholeCount - asIsCount, wholeCount, asIsCount) : t.mixedNow(shown.length - wholeCount, wholeCount)}
            </span>
          ) : null}
        </div>
      ) : null}
      <ul ref={listRef} className={`m-0 grid list-none gap-2.5 p-0 ${columns}`}>
        {shown.map((p) => {
          const look: boolean = needsLook(p.px, p.paper, p.decision);
          const outcome: string = outcomeText(t, p);
          return (
            <li key={p.id} className="min-w-0">
              <button
                type="button"
                disabled={busy || !p.preview}
                onClick={() => setOpenId(p.id)}
                aria-label={`${t.open(p.name)}. ${p.sizeText}. ${outcome}${look ? `. ${t.look}` : ""}`}
                className="flex w-full cursor-pointer flex-col gap-1 text-left disabled:cursor-default disabled:opacity-70"
                data-crop-tile={p.id}
              >
                <span className={`relative block w-full rounded-lg p-2.5 ${skin.soft} ${look ? skin.warnRing : ""}`}>
                  {p.preview ? (
                    <PrintedPhoto src={p.preview} px={p.px} paper={p.paper} choice={p.decision.choice} gray={p.gray} asIs={p.decision.asIs} />
                  ) : (
                    <span className="block aspect-square w-full animate-pulse rounded bg-white/70" />
                  )}
                  {look ? <span className={`absolute top-1.5 left-1.5 rounded-md px-2 py-0.5 text-xs font-bold ${skin.warnBadge}`}>{t.look}</span> : null}
                </span>
                <span className="w-full truncate text-xs font-semibold">{p.name}</span>
                <span className={`text-xs ${look ? `font-semibold ${skin.warnText}` : skin.muted}`}>
                  {p.sizeText} · {outcome}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {base.length < photos.length && !onlyMarked ? (
        <button type="button" onClick={() => setShowAll(true)} className={`min-h-10 self-start text-sm font-semibold underline ${skin.muted}`}>
          {t.asIs ? t.asIs.showRest(photos.length - base.length) : t.showChosen(photos.length - base.length)}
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

/** `asIs` is offered only where the texts have it. */
export type PrintWay = CropMode | "asIs";

export function printWay(d: PhotoDecision): PrintWay {
  return d.asIs ? "asIs" : d.choice.mode;
}

/** «Cut 12%», «White margins», «File unchanged». */
export function outcomeText(t: PhotoCropTexts, p: Pick<CropPhoto, "px" | "paper" | "decision" | "cmykLost" | "lowerDpi" | "ownSize">): string {
  const way = printWay(p.decision);
  const outcome: string = way === "whole" ? t.margins : t.cut(cutPct(p.px, p.paper, p.decision.choice));
  if (!t.asIs) return outcome;
  const own = p.ownSize && t.asIs.ownSize(p.ownSize);
  const all = way === "asIs" ? [t.asIs.note, own] : [outcome, p.cmykLost && t.asIs.cmykLost, p.lowerDpi && t.asIs.lowerDpi(p.lowerDpi), own];
  return all.filter(Boolean).join(" · ");
}

export function ModeSwitch({ texts, ...rest }: { value: PrintWay | null; texts: PhotoCropTexts; skin: CropSkin; label: string; disabled?: boolean; onChange: (way: PrintWay) => void }) {
  return (
    <Segmented<PrintWay>
      {...rest}
      options={[
        { value: "fill", label: texts.fill },
        { value: "whole", label: texts.whole },
        ...(texts.asIs ? [{ value: "asIs" as const, label: texts.asIs.label }] : []),
      ]}
    />
  );
}

function Segmented<T extends string>({
  value,
  options,
  skin,
  label,
  disabled = false,
  onChange,
}: {
  value: T | null;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  skin: CropSkin;
  label: string;
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  // Three words side by side on a phone: they wrap rather than run out of the card.
  const three: boolean = options.length > 2;
  return (
    <div role="group" aria-label={label} className={`flex overflow-hidden rounded-lg border md:shrink-0 ${three ? "w-full sm:w-auto" : ""} ${skin.line}`}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled || o.disabled}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-10 flex-1 text-sm font-semibold transition-colors ${three ? "px-1.5 leading-tight sm:px-3 sm:whitespace-nowrap" : "px-3 whitespace-nowrap"} disabled:cursor-default ${i ? `border-l ${skin.line}` : ""} ${o.disabled ? "opacity-50" : ""} ${value === o.value ? skin.selected : "bg-white"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Progress of the ready files while they are made and sent. */
export function CropProgress({ label, share, skin }: { label: string; share: number; skin: CropSkin }) {
  return (
    <div className="flex flex-col gap-1.5" role="status">
      <span className="text-sm font-semibold">{label}</span>
      <span className={`block h-2 overflow-hidden rounded-full ${skin.soft}`} aria-hidden="true">
        <span className={`block h-full transition-[width] ${skin.bar}`} style={{ width: `${Math.max(4, share * 100)}%` }} />
      </span>
    </div>
  );
}
