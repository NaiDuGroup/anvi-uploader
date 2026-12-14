/**
 * «Prin părți alb să fie», «CU ALB PRIN PARTI», «белые бока»: the order note or
 * a file name of a canvas line asks for white sides. Read strictly, like
 * `nameQuantity.ts`: the colour alone usually describes the picture («fundal
 * alb», «белая кружка»), so a side word must stand next to it in the same
 * phrase. Pure and client-safe.
 */
import type { LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { normalizeHintText } from "./orderTypeHint";

// Whole words of a normalised text (lower case, no diacritics, ё → е).
const WHITE = /^(?:alb[aei]?|albul|white|бел(?:ый|ая|ое|ые|ого|ой|ому|ую|ым|ыми|ых|ом|ою|о))$/;
const SIDE =
  /^(?:part(?:i|ile|ilor)|margin(?:e|ea|i|ile|ilor)|lateral[a-z]*|sides?|edges?|borders?|кра(?:й|я|ю|ем|е|и|ев|ям|ями|ях)|бок(?:а|у|ом|ов|ам|ами|ах|овы[а-я]*|ова[а-я]*|ово[а-я]*)?|сторон[а-я]*|торец|торц[а-я]*)$/;
/** «fără margini albe», «без белых краёв». */
const NEGATION = /^(?:fara|nu|not?|without|без|не)$/;
/** The phrase speaks about the mirrored sides: not clear → no hint. */
const MIRROR = /^(?:oglin[a-z]*|mirror[a-z]*|зеркал[а-я]*)$/;

/** Words allowed between the colour and the side («alb sa fie pe parti»). */
const MAX_BETWEEN = 3;

const EXTENSION = /\.(?:pdf|png|jpe?g|tiff?|psd|ai|cdr|eps|svg|heic|webp)$/;

function phraseAsksWhite(words: readonly string[]): boolean {
  if (words.some((w) => MIRROR.test(w))) return false;
  for (let i = 0; i < words.length; i++) {
    if (!WHITE.test(words[i]!)) continue;
    // «alb-negru»: a black and white picture.
    if (/^(?:negru|neagra|negre|black|черн[а-я]*)$/.test(words[i + 1] ?? "") || /^(?:black|черно)$/.test(words[i - 1] ?? "")) continue;
    for (let j = Math.max(0, i - MAX_BETWEEN - 1); j <= Math.min(words.length - 1, i + MAX_BETWEEN + 1); j++) {
      if (!SIDE.test(words[j]!)) continue;
      const from = Math.max(0, Math.min(i, j) - 2);
      if (words.slice(from, Math.max(i, j)).some((w) => NEGATION.test(w))) continue;
      return true;
    }
  }
  return false;
}

/** True when one of the texts (order note, file names) asks for white sides. */
export function asksForWhiteEdge(texts: readonly (string | null | undefined)[]): boolean {
  return texts.some((raw) => {
    if (!raw) return false;
    return raw
      .normalize("NFC")
      .split(/[\r\n]+/)
      .flatMap((l) => normalizeHintText(l).replace(EXTENSION, "").split(/[.,;!?()[\]|]+/))
      .some((phrase) => phraseAsksWhite(phrase.split(/[^a-zа-я0-9]+/).filter(Boolean)));
  });
}

/** Soft reminder next to the choice: the texts ask for white while the mirror is chosen. */
export function whiteEdgeReminder(
  edge: LfCanvasEdge | null | undefined,
  texts: readonly (string | null | undefined)[],
): boolean {
  return edge === "mirror" && asksForWhiteEdge(texts);
}
