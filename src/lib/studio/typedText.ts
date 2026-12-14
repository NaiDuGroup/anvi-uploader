import type { StudioTextLayer } from "./document";

/**
 * Who wrote the words of a text layer (`by`): the template / the editor's
 * button, or the visitor. Set where text enters a document; every rule about
 * «untouched samples» and «keep what was typed» reads the mark, never the
 * words themselves (a visitor may well type «С днём рождения!»). Pure.
 */

/** The layer with words the visitor wrote. Wiped out it is a text still to be written, like an untouched sample. */
export function typedText(l: StudioTextLayer, text: string): StudioTextLayer {
  return { ...l, text, typed: undefined, by: "visitor", placeholder: text.trim() === "" };
}
