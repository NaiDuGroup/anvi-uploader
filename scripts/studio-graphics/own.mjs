// Our own drawings: id -> () => shapes. Everything here is original work of the studio.
import { FRAMES } from "./own-frames.mjs";
import { RIBBONS } from "./own-ribbons.mjs";
import { BADGES } from "./own-badges.mjs";
import { THINGS } from "./own-things.mjs";

const flat = (set) => Object.fromEntries(Object.entries(set).map(([id, draw]) => [id, () => [draw()].flat(Infinity)]));
export const OWN = { ...flat(FRAMES), ...flat(RIBBONS), ...flat(BADGES), ...flat(THINGS) };
