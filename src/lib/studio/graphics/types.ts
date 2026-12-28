/** Vector graphics of the Studio library. Art lives in public/studio/graphics/<section>.json. */
export interface GraphicArt {
  w: number;
  h: number;
  /** Lower-case #rrggbb, distinct, at most 8. */
  colors: string[];
  /** Painted in order; c = index into colors, e = even-odd fill rule. */
  paths: { d: string; c: number; e?: 1 }[];
}

export const GRAPHIC_SECTIONS = [
  "love",
  "birthday",
  "winter",
  "spring",
  "animals",
  "nature",
  "food",
  "hobby",
  "work",
  "travel",
  "frames",
  "ribbons",
  "badges",
  "icons",
] as const;

export type GraphicSection = (typeof GRAPHIC_SECTIONS)[number];

export interface GraphicEntry {
  id: string;
  section: GraphicSection;
  name: { ro: string; ru: string; en: string };
  keys: string;
}
