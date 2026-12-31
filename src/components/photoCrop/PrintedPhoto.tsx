import { printedRect, startChoice, turnPaper, type CropChoice, type PaperCm, type PhotoPx } from "@/lib/photoCrop/geometry";

/**
 * A picture as it comes out: `fill` — the whole picture, what is cut dimmed;
 * `whole` — the sheet with its white margins. Fits a square parent (its width).
 */
export function PrintedPhoto({
  src,
  px,
  paper: ordered,
  choice: chosen,
  gray = false,
  asIs = false,
}: {
  src: string;
  px: PhotoPx;
  paper: PaperCm;
  choice: CropChoice;
  gray?: boolean;
  /** The picture alone, without its sheet. */
  asIs?: boolean;
}) {
  const paper: PaperCm = asIs ? { widthCm: px.width, heightCm: px.height } : ordered;
  const choice: CropChoice = asIs ? startChoice("whole") : chosen;
  const sheet = turnPaper(px, paper);
  const picture: number = px.width / px.height;
  const box: number = choice.mode === "whole" ? sheet.widthCm / sheet.heightCm : picture;
  const r = printedRect(px, paper, choice);
  return (
    <span className="grid aspect-square w-full place-items-center" aria-hidden="true">
      <span
        className={`relative block overflow-hidden ${choice.mode === "whole" ? "bg-white shadow-[0_0_0_1px_rgba(20,33,61,0.25)]" : ""}`}
        style={box >= 1 ? { width: "100%", aspectRatio: box } : { height: "100%", aspectRatio: box }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- local preview data URL */}
        <img src={src} alt="" draggable={false} className={`absolute inset-0 h-full w-full object-contain ${gray ? "grayscale" : ""}`} />
        {choice.mode === "fill" ? (
          <span
            className="absolute border-2 border-white shadow-[0_0_0_999px_rgba(20,33,61,0.62)]"
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }}
          />
        ) : null}
      </span>
    </span>
  );
}
