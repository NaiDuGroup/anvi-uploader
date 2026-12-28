// Path geometry: any SVG path -> absolute M/L/C/Z -> compact, rounded string.

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function tokens(d) {
  const out = [];
  const num = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
  let i = 0;
  let cmd = null;
  let args = [];
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  for (;;) {
    skip();
    if (i >= d.length) break;
    if (/[a-zA-Z]/.test(d[i])) {
      cmd = d[i++];
      if (!(cmd.toUpperCase() in ARGS)) throw new Error(`bad command ${cmd}`);
      if (ARGS[cmd.toUpperCase()] === 0) {
        out.push([cmd]);
        continue;
      }
    } else if (cmd === "M") cmd = "L";
    else if (cmd === "m") cmd = "l";
    if (cmd === null || cmd === "z" || cmd === "Z") throw new Error("number without a command");
    const up = cmd.toUpperCase();
    args = [];
    for (let k = 0; k < ARGS[up]; k++) {
      skip();
      if (up === "A" && (k === 3 || k === 4)) {
        if (d[i] !== "0" && d[i] !== "1") throw new Error("bad arc flag");
        args.push(Number(d[i++]));
        continue;
      }
      num.lastIndex = i;
      const m = num.exec(d);
      if (!m) throw new Error(`bad number at ${i}: ${d.slice(i, i + 12)}`);
      i = num.lastIndex;
      args.push(Number(m[0]));
    }
    out.push([cmd, ...args]);
  }
  return out;
}

export function arcToCubics(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (x1 === x2 && y1 === y2) return [];
  if (!rx || !ry) return [["L", x2, y2]];
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const k = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  const cxp = (k * rx * yp) / ry;
  const cyp = (-k * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const t1 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let dt = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - t1;
  if (fs && dt < 0) dt += 2 * Math.PI;
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-6));
  const step = dt / n;
  const a = (4 / 3) * Math.tan(step / 4);
  const pt = (u, v) => [cx + cos * rx * u - sin * ry * v, cy + sin * rx * u + cos * ry * v];
  const res = [];
  for (let i = 0; i < n; i++) {
    const s = t1 + i * step;
    const e = s + step;
    const p1 = pt(Math.cos(s) - a * Math.sin(s), Math.sin(s) + a * Math.cos(s));
    const p2 = pt(Math.cos(e) + a * Math.sin(e), Math.sin(e) - a * Math.cos(e));
    const p3 = i === n - 1 ? [x2, y2] : pt(Math.cos(e), Math.sin(e));
    res.push(["C", ...p1, ...p2, ...p3]);
  }
  return res;
}

/** Any path string -> list of absolute ["M"|"L"|"C"|"Z", ...numbers]. */
export function parsePath(d) {
  const out = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let prev = "";
  let hx = 0;
  let hy = 0;
  for (const [cmd, ...raw] of tokens(d)) {
    const up = cmd.toUpperCase();
    const a = raw.slice();
    if (cmd !== up) {
      if (up === "H") a[0] += x;
      else if (up === "V") a[0] += y;
      else if (up === "A") {
        a[5] += x;
        a[6] += y;
      } else for (let i = 0; i < a.length; i++) a[i] += i % 2 ? y : x;
    }
    if (prev === "Z" && up !== "M" && up !== "Z") out.push(["M", x, y]);
    const refl = (set) => (set.includes(prev) ? [2 * x - hx, 2 * y - hy] : [x, y]);
    const quad = (qx, qy, ex, ey) => {
      out.push(["C", x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]);
      hx = qx;
      hy = qy;
      x = ex;
      y = ey;
    };
    switch (up) {
      case "M":
        [x, y] = a;
        sx = x;
        sy = y;
        out.push(["M", x, y]);
        break;
      case "L":
        [x, y] = a;
        out.push(["L", x, y]);
        break;
      case "H":
        x = a[0];
        out.push(["L", x, y]);
        break;
      case "V":
        y = a[0];
        out.push(["L", x, y]);
        break;
      case "C":
        out.push(["C", ...a]);
        [, , hx, hy, x, y] = a;
        break;
      case "S": {
        const [cx, cy] = refl("CS");
        out.push(["C", cx, cy, ...a]);
        [hx, hy, x, y] = a;
        break;
      }
      case "Q":
        quad(...a);
        break;
      case "T":
        quad(...refl("QT"), ...a);
        break;
      case "A":
        out.push(...arcToCubics(x, y, ...a));
        x = a[5];
        y = a[6];
        break;
      default:
        out.push(["Z"]);
        x = sx;
        y = sy;
    }
    prev = up;
  }
  return out;
}

/** Matrix [a b c d e f] as in SVG. */
export function transform(segs, [a, b, c, d, e, f]) {
  return segs.map(([k, ...p]) => {
    const r = [k];
    for (let i = 0; i < p.length; i += 2) r.push(a * p[i] + c * p[i + 1] + e, b * p[i] + d * p[i + 1] + f);
    return r;
  });
}

export function multiply(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** Exact bounding box [x0, y0, x1, y1]. */
export function bounds(segs) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x, y) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  let x = 0;
  let y = 0;
  let start = [0, 0];
  let moved = null;
  for (const s of segs) {
    if (s[0] === "Z") {
      [x, y] = start;
      continue;
    }
    if (s[0] === "M") {
      moved = [s[1], s[2]];
      start = moved;
      [x, y] = moved;
      continue;
    }
    if (moved) add(...moved);
    moved = null;
    if (s[0] === "C") {
      const P = [[x, s[1], s[3], s[5]], [y, s[2], s[4], s[6]]];
      const at = (p, t) => (1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t * t * p[2] + t ** 3 * p[3];
      for (const p of P) {
        const a = -p[0] + 3 * p[1] - 3 * p[2] + p[3];
        const b = 2 * (p[0] - 2 * p[1] + p[2]);
        const c = p[1] - p[0];
        const roots = [];
        if (Math.abs(a) < 1e-9) {
          if (Math.abs(b) > 1e-9) roots.push(-c / b);
        } else {
          const D = b * b - 4 * a * c;
          if (D >= 0) roots.push((-b + Math.sqrt(D)) / (2 * a), (-b - Math.sqrt(D)) / (2 * a));
        }
        for (const t of roots) if (t > 0 && t < 1) add(at(P[0], t), at(P[1], t));
      }
    }
    [x, y] = s.slice(-2);
    add(x, y);
  }
  return [x0, y0, x1, y1];
}

/** Absolute segments -> compact relative path; every point is rounded to 1/q, errors do not add up. */
export function encode(segs, q = 10) {
  const R = (v) => Math.round(v * q);
  const N = (v) => {
    const s = String(v / q);
    return s.replace(/^(-?)0\./, "$1.");
  };
  let out = "";
  let last = "";
  const put = (cmd, nums) => {
    let s = cmd === last && cmd !== "m" ? "" : cmd;
    nums.forEach((n, i) => {
      const t = N(n);
      s += (i > 0 || s === "") && t[0] !== "-" ? ` ${t}` : t;
    });
    out += s;
    last = cmd;
  };
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let hx = 0;
  let hy = 0;
  let curve = false;
  for (let i = 0; i < segs.length; i++) {
    const [k, ...p] = segs[i];
    if (k === "Z") {
      if (last !== "z") out += "z";
      last = "z";
      x = sx;
      y = sy;
      curve = false;
      continue;
    }
    const v = p.map(R);
    if (k === "M") {
      if (!segs[i + 1] || segs[i + 1][0] === "M" || segs[i + 1][0] === "Z") continue;
      if (out === "") put("M", v);
      else put("m", [v[0] - x, v[1] - y]);
      [x, y] = v;
      sx = x;
      sy = y;
      curve = false;
    } else if (k === "L") {
      const dx = v[0] - x;
      const dy = v[1] - y;
      const next = segs[i + 1];
      const closing = next && next[0] === "Z" && v[0] === sx && v[1] === sy;
      if ((dx || dy) && !closing) {
        if (!dy) put("h", [dx]);
        else if (!dx) put("v", [dy]);
        else put("l", [dx, dy]);
        curve = false;
      }
      [x, y] = v;
    } else {
      const r = v.map((n, j) => n - (j % 2 ? y : x));
      if (r.every((n) => n === 0)) continue;
      const cx = curve ? x - hx : 0;
      const cy = curve ? y - hy : 0;
      if (r[0] === cx && r[1] === cy) put("s", r.slice(2));
      else put("c", r);
      curve = true;
      [, , hx, hy, x, y] = v;
    }
  }
  return out;
}
