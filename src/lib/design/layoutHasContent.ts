/**
 * Public mug / notebook / pen order pages: a layout may go to print only when
 * it carries something — at least one uploaded photo in one of the template's
 * photo slots, or a non-blank caption on a template that renders text.
 * Either one is enough. Templates marked `noText` (panorama_no_text, pen
 * logo_only / photo_only) and templates without a text slot ignore the text.
 */
export interface LayoutContentTemplate {
  id?: string;
  photoSlots: ArrayLike<unknown>;
  noText?: boolean;
  textSlot?: unknown;
}

export function layoutHasContent(
  template: LayoutContentTemplate | null | undefined,
  photos: ArrayLike<string | null | undefined>,
  text: string | null | undefined,
): boolean {
  if (!template) return false;
  const slotCount = template.photoSlots.length;
  for (let i = 0; i < slotCount && i < photos.length; i++) {
    if (photos[i]) return true;
  }
  return layoutRendersText(template) && (text ?? "").trim().length > 0;
}

/** Whether a caption typed by the client ends up on the print. */
export function layoutRendersText(template: LayoutContentTemplate): boolean {
  return !template.noText && template.textSlot !== null;
}

/**
 * Pen templates without text. The pen editor labels its upload «Добавить лого»
 * on both, so the hint says «логотип» too.
 */
const LOGO_TEMPLATE_IDS = new Set(["logo_only", "photo_only"]);

/**
 * Which hint to show under the disabled «Next» of an empty layout:
 * - `photoOrText` — the template renders a caption, so either one helps;
 * - `photo` — no text on this template (panorama_no_text);
 * - `logo` — pen logo_only / photo_only, where the upload is labelled «лого».
 */
export type LayoutEmptyHintKind = "photoOrText" | "photo" | "logo";

export function layoutEmptyHintKind(
  template: LayoutContentTemplate | null | undefined,
): LayoutEmptyHintKind {
  if (!template || layoutRendersText(template)) return "photoOrText";
  if (template.id && LOGO_TEMPLATE_IDS.has(template.id)) return "logo";
  return "photo";
}

