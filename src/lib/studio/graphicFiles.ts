import type { GraphicArt, GraphicEntry, GraphicSection } from "./graphics/types";

/** Drawings of the library, one file per section (`public/studio/graphics`), kept once loaded. */

type SectionFile = Record<string, GraphicArt>;
const loaded = new Map<GraphicSection, SectionFile>();
const loading = new Map<GraphicSection, Promise<void>>();

export function loadGraphicSection(section: GraphicSection): Promise<void> {
  if (loaded.has(section)) return Promise.resolve();
  const running = loading.get(section);
  if (running) return running;
  const p: Promise<void> = fetch(`/studio/graphics/${section}.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`graphics ${section}: ${r.status}`);
      return r.json() as Promise<SectionFile>;
    })
    .then((file) => void loaded.set(section, file))
    // A failed one is tried again next time.
    .finally(() => loading.delete(section));
  loading.set(section, p);
  return p;
}

export function graphicArt(entry: Pick<GraphicEntry, "id" | "section">): GraphicArt | null {
  return loaded.get(entry.section)?.[entry.id] ?? null;
}
