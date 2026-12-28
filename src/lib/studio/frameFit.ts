import type { GraphicArt } from "./graphics/types";

/**
 * Frames redrawn for the product: the corners keep their shape and size, only
 * the straight sides between them get longer or shorter. A frame drawn 3 : 2
 * then goes round an upright notebook and along a thermos alike.
 */

/** Frames whose sides are plain lines. The others (round, stitched, dashed, stamps) keep their proportions. */
const FITTED: ReadonlySet<string> = new Set(["frame-double", "frame-rounded", "frame-ticket", "frame-deco", "frame-corners", "frame-scrolls", "frame-leaves"]);
/** Corner size, a share of the drawing's shorter side. */
const CORNER = 0.36;

export function frameFits(id: string): boolean {
  return FITTED.has(id);
}

const round = (n: number): string => String(Math.round(n * 10) / 10);

/** Path data with every point moved by `fx` / `fy`; reads M L H V C S Z, absolute or relative (what the library is written in). */
export function mapPath(d: string, fx: (x: number) => number, fy: (y: number) => number): string {
  const tokens: string[] = d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)/gi) ?? [];
  let i = 0;
  let cmd = "";
  let [x, y, sx, sy, cx, cy] = [0, 0, 0, 0, 0, 0];
  let out = "";
  const num = (): number => Number(tokens[i++]);
  const pt = (px: number, py: number): string => `${round(fx(px))} ${round(fy(py))}`;
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i]!)) cmd = tokens[i++]!;
    const rel: boolean = cmd === cmd.toLowerCase();
    const [ox, oy] = rel ? [x, y] : [0, 0];
    const up: string = cmd.toUpperCase();
    let curve = false;
    if (up === "Z") {
      out += "Z";
      [x, y] = [sx, sy];
    } else if (up === "M" || up === "L") {
      x = ox + num();
      y = oy + num();
      out += `${up}${pt(x, y)}`;
      if (up === "M") {
        [sx, sy] = [x, y];
        // More pairs after a move are lines.
        cmd = rel ? "l" : "L";
      }
    } else if (up === "H" || up === "V") {
      if (up === "H") x = ox + num();
      else y = oy + num();
      out += `L${pt(x, y)}`;
    } else if (up === "C" || up === "S") {
      const [x1, y1] = up === "C" ? [ox + num(), oy + num()] : [2 * x - cx, 2 * y - cy];
      const [x2, y2] = [ox + num(), oy + num()];
      [x, y] = [ox + num(), oy + num()];
      out += `C${pt(x1, y1)} ${pt(x2, y2)} ${pt(x, y)}`;
      [cx, cy] = [x2, y2];
      curve = true;
    } else {
      throw new Error(`path command ${cmd}`);
    }
    if (!curve) [cx, cy] = [x, y];
  }
  return out;
}

/** The frame for a place of `w` × `h` (any unit), its lines in proportion to the shorter side. */
export function fitFrame(art: GraphicArt, w: number, h: number): GraphicArt {
  const short: number = Math.min(art.w, art.h);
  const k: number = Math.min(w, h) / short;
  const [W, H] = [w / k, h / k];
  const c: number = short * CORNER;
  const along =
    (from: number, to: number) =>
    (v: number): number =>
      v <= c ? v : v >= from - c ? v + to - from : c + ((v - c) * (to - 2 * c)) / (from - 2 * c);
  const [fx, fy] = [along(art.w, W), along(art.h, H)];
  return { w: Math.round(W * 10) / 10, h: Math.round(H * 10) / 10, colors: art.colors, paths: art.paths.map((p) => ({ ...p, d: mapPath(p.d, fx, fy) })) };
}
