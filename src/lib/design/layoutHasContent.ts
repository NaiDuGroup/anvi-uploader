/**
 * Public mug / notebook / pen order pages: a layout may go to print only when
 * it carries something — at least one uploaded photo in one of the template's
 * photo slots, or a non-blank caption on a template that renders text.
 * Either one is enough. Templates marked `noText` (panorama_no_text, pen
 * logo_only / photo_only) and templates without a text slot ignore the text.
 */
export interface LayoutContentTemplate {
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
  const rendersText = !template.noText && template.textSlot !== null;
  return rendersText && (text ?? "").trim().length > 0;
}
