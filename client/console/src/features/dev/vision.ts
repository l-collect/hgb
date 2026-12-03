import { placeBox, searchBox, type Placed, type Size } from "./layout";
import type { SampleText } from "./api";
import type { Elem } from "./elements";
import { isObj, str } from "./model";
import { halfInside, textMatches } from "./textMatch";

/**
 * Whether an element is found on a picture, worked out in the page as the phone works (texts the server read, templates by
 * TM_CCOEFF_NORMED at the layer's scale, colour points): quick enough to follow a box being dragged, and the only way to see
 * every place a template is found (the server says the best one). The phone has the last word.
 */
export interface Found {
  /** ok · none of it there (miss) · several with nothing to choose by (multi) · cannot be told here (unknown, [why]). */
  st: "ok" | "miss" | "multi" | "unknown"; hits: number[][]; score?: number; why?: string;
}
export interface Frame { size: Size; pixels: ImageData | null; texts: SampleText[]; recognized: boolean }
export interface Bitmap { w: number; h: number; data: Uint8ClampedArray }

const num = (v: unknown, or: number) => typeof v === "number" ? v : or;
const colorPoint = (p: string) => { const m = /^(-?\d+),(-?\d+)#([0-9A-Fa-f]{6})$/.exec(p.trim()); return m ? { x: Number(m[1]), y: Number(m[2]), rgb: [0, 2, 4].map((i) => parseInt(m[3].slice(i, i + 2), 16)) } : null; };
const scaleOf = (p: Placed, s: Size) => p.layer === "scene" ? s[1] / 1080 : Math.min(s[0] / 1920, s[1] / 1080);

/** The worst channel difference of [points] (relative to [at] in picture pixels, scaled by [k]); null off the picture. */
function worst(px: ImageData, points: string[], at: (x: number, y: number) => number[]): number | null {
  let out = 0;
  for (const raw of points) {
    const p = colorPoint(raw); if (!p) return null;
    const [x, y] = at(p.x, p.y).map(Math.round);
    if (x < 0 || y < 0 || x >= px.width || y >= px.height) return null;
    const i = (y * px.width + x) * 4;
    for (let c = 0; c < 3; c++) out = Math.max(out, Math.abs(px.data[i + c] - p.rgb[c]));
  }
  return out;
}

const PUNCT = /[\s()（）[\]【】「」·・.,，。:：、]/g;
/** Of several lines, the one the phone takes (ScreenActions.locateIn): the text outright, alone, punctuation aside, clearly nearest. */
function meant(seen: SampleText[], text: string, exact: boolean, p: Placed, size: Size): number[][] | null {
  const bare = (x: string) => x.replace(PUNCT, "");
  for (const f of [(x: string) => exact ? x === text : x.includes(text), (x: string) => x.trim() === text, (x: string) => bare(x).includes(bare(text))]) { const one = seen.filter((t) => f(t.text)); if (one.length === 1) return [one[0].box]; }
  const h = p.anchor?.[0];
  if (p.layer !== "ui" || !h || h === "中" || size[0] / size[1] < 2) return null;
  const b = placeBox(p, size), cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2, inset = 116 * scaleOf(p, size) * (h === "左" ? 1 : -1);
  const far = (t: SampleText) => { const x = t.box[0] + t.box[2] / 2, y = t.box[1] + t.box[3] / 2; return Math.min(Math.hypot(x - cx, y - cy), Math.hypot(x - cx - inset, y - cy)); };
  const near = [...seen].sort((a, c) => far(a) - far(c));
  return far(near[1]) - far(near[0]) >= b[2] / 2 ? [near[0].box] : null;
}
export function lookText(e: Elem, p: Placed, f: Frame): Found {
  if (!f.recognized) return { st: "unknown", hits: [], why: "这张还没读字" };
  const text = str(e.text) ?? "", roi = searchBox(p, f.size), k = scaleOf(p, f.size);
  let seen = f.texts.filter((t) => t.box.length === 4 && halfInside(t.box, roi) && (e.exact ? t.text === text : textMatches(t.text, text)));
  const row = isObj(e.row) && Array.isArray(e.row.points) ? e.row : null;
  if (row) {
    if (!f.pixels) return { st: "unknown", hits: [], why: "画面没读到" };
    seen = seen.filter((t) => { const d = worst(f.pixels!, (row.points as unknown[]).map(String), (x, y) => [t.box[0] + x * k, t.box[1] + t.box[3] / 2 + y * k]); return d !== null && d <= num(row.tolerance, 24); });
  }
  const hits = (seen.length > 1 ? [meant(seen, text, !!e.exact, p, f.size)] : []).find((x) => x) ?? seen.map((t) => t.box);
  return { st: !hits.length ? "miss" : hits.length > 1 ? "multi" : "ok", hits };
}

export function lookColor(e: Elem, p: Placed, f: Frame): Found {
  const c = isObj(e.color) ? e.color : {}; const pts = Array.isArray(c.points) ? c.points.map(String) : [];
  if (!f.pixels) return { st: "unknown", hits: [], why: "画面没读到" };
  const box = placeBox(p, f.size), k = scaleOf(p, f.size);
  const d = worst(f.pixels, pts, (x, y) => [box[0] + x * k, box[1] + y * k]);
  return { st: d !== null && d <= num(c.tolerance, 24) ? "ok" : "miss", hits: d !== null && d <= num(c.tolerance, 24) ? [box] : [], score: d ?? undefined };
}

// ---- Templates

interface Planes { w: number; h: number; c: Float32Array[]; mask: Uint8Array | null; n: number }
/** [bmp] shrunk by [f] (block means), transparent and #00FF00 pixels left out of a template ([masked]). */
function planes(bmp: Bitmap, rect: number[], f: number, masked: boolean): Planes {
  const w = Math.max(1, Math.floor(rect[2] / f)), h = Math.max(1, Math.floor(rect[3] / f));
  const c = [0, 1, 2].map(() => new Float32Array(w * h)); let mask: Uint8Array | null = masked ? new Uint8Array(w * h) : null; let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, k = 0;
    for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) {
      const i = ((rect[1] + y * f + yy) * bmp.w + rect[0] + x * f + xx) * 4, d = bmp.data;
      if (masked && (d[i + 3] < 128 || d[i] === 0 && d[i + 1] === 255 && d[i + 2] === 0)) continue;
      r += d[i]; g += d[i + 1]; b += d[i + 2]; k++;
    }
    const i = y * w + x;
    if (masked && k * 2 < f * f) { mask![i] = 1; continue; }
    if (k) { c[0][i] = r / k; c[1][i] = g / k; c[2][i] = b / k; } n++;
  }
  if (n === w * h) mask = null;
  return { w, h, c, mask, n };
}
/** TM_CCOEFF_NORMED of [t] over [a]'s window at (x, y), over the template's counted pixels, the channels together. */
function ncc(a: Planes, t: Planes, x: number, y: number, pts: Int32Array, tv: Float32Array[], tn: number): number {
  let num2 = 0, den = 0;
  for (let k = 0; k < 3; k++) {
    const src = a.c[k], v = tv[k]; let s = 0, ss = 0, cross = 0;
    for (let i = 0; i < pts.length; i += 2) { const p = src[(y + pts[i + 1]) * a.w + x + pts[i]]; s += p; ss += p * p; cross += p * v[i >> 1]; }
    num2 += cross; den += ss - s * s / t.n;
  }
  return den <= 1e-6 || tn <= 1e-6 ? 0 : num2 / Math.sqrt(den * tn);
}
function prepare(t: Planes): { pts: Int32Array; tv: Float32Array[]; tn: number } {
  const at: number[] = []; for (let i = 0; i < t.w * t.h; i++) if (!t.mask?.[i]) at.push(i % t.w, Math.floor(i / t.w));
  const pts = Int32Array.from(at); let tn = 0;
  const tv = t.c.map((c) => { let m = 0; for (let i = 0; i < pts.length; i += 2) m += c[pts[i + 1] * t.w + pts[i]]; m /= Math.max(1, t.n);
    const v = new Float32Array(pts.length / 2); for (let i = 0; i < v.length; i++) { v[i] = c[pts[i * 2 + 1] * t.w + pts[i * 2]] - m; tn += v[i] * v[i]; } return v; });
  return { pts, tv, tn };
}
/** Every place [tpl] is found in [roi] of [pic] at [threshold] or more, the best first (one per spot), and the best score. */
export function matchAll(pic: Bitmap, tpl: Bitmap, roi: number[], threshold: number): { best: number; hits: { box: number[]; score: number }[] } {
  const x0 = Math.max(0, Math.floor(roi[0])), y0 = Math.max(0, Math.floor(roi[1])), x1 = Math.min(pic.w, Math.ceil(roi[0] + roi[2])), y1 = Math.min(pic.h, Math.ceil(roi[1] + roi[3]));
  const area = [x0, y0, x1 - x0, y1 - y0];
  if (area[2] < tpl.w || area[3] < tpl.h) return { best: 0, hits: [] };
  // Shrunk until the coarse pass is quick, the template never under 8 a side.
  const work = (area[2] - tpl.w + 1) * (area[3] - tpl.h + 1) * tpl.w * tpl.h;
  const f = Math.max(1, Math.min(Math.floor(Math.min(tpl.w, tpl.h) / 8), Math.ceil(Math.pow(work / 3e7, .25))));
  const A = planes(pic, area, f, false), T = planes(tpl, [0, 0, tpl.w, tpl.h], f, true), P = prepare(T);
  const spots: { x: number; y: number; s: number }[] = [];
  const rough = f === 1 ? threshold : threshold - .2;
  let best = { x: 0, y: 0, s: -1 };
  for (let y = 0; y + T.h <= A.h; y++) for (let x = 0; x + T.w <= A.w; x++) { const s = ncc(A, T, x, y, P.pts, P.tv, P.tn); if (s > best.s) best = { x, y, s }; if (s >= rough) spots.push({ x, y, s }); }
  if (!spots.length && best.s >= 0) spots.push(best);
  spots.sort((a, b) => b.s - a.s);
  const far = (a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number) => Math.abs(a.x - b.x) > w / 2 || Math.abs(a.y - b.y) > h / 2;
  const peaks: typeof spots = []; for (const s of spots) if (peaks.length < 12 && peaks.every((q) => far(q, s, T.w, T.h))) peaks.push(s);
  let fine = peaks;
  if (f > 1) {
    const A1 = planes(pic, area, 1, false), T1 = planes(tpl, [0, 0, tpl.w, tpl.h], 1, true), P1 = prepare(T1);
    fine = peaks.map((q) => { let b = { x: 0, y: 0, s: -1 };
      for (let y = Math.max(0, (q.y - 1) * f); y <= Math.min(A1.h - T1.h, (q.y + 1) * f + f); y++) for (let x = Math.max(0, (q.x - 1) * f); x <= Math.min(A1.w - T1.w, (q.x + 1) * f + f); x++) { const s = ncc(A1, T1, x, y, P1.pts, P1.tv, P1.tn); if (s > b.s) b = { x, y, s }; }
      return b; });
  }
  fine.sort((a, b) => b.s - a.s);
  const out: typeof fine = []; for (const s of fine) if (s.s >= threshold && out.every((q) => far(q, s, tpl.w, tpl.h))) out.push(s);
  return { best: Math.max(0, fine[0]?.s ?? 0), hits: out.map((q) => ({ box: [x0 + q.x, y0 + q.y, tpl.w, tpl.h], score: q.s })) };
}
/** [b] resized by [k], as the phone resizes a template (nearest when it has masked pixels, else smoothly). */
export function resize(b: Bitmap, k: number): Bitmap {
  k = Math.round(k * 100) / 100; if (k === 1) return b;
  const w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k)), data = new Uint8ClampedArray(w * h * 4);
  let masked = false; for (let i = 0; i < b.data.length && !masked; i += 4) masked = b.data[i + 3] < 128 || b.data[i] === 0 && b.data[i + 1] === 255 && b.data[i + 2] === 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = (x + .5) * b.w / w - .5, sy = (y + .5) * b.h / h - .5, o = (y * w + x) * 4;
    if (masked) { const i = (Math.min(b.h - 1, Math.round(sy)) * b.w + Math.min(b.w - 1, Math.round(sx))) * 4; for (let c = 0; c < 4; c++) data[o + c] = b.data[i + c]; continue; }
    const ax = Math.max(0, Math.min(b.w - 1, Math.floor(sx))), ay = Math.max(0, Math.min(b.h - 1, Math.floor(sy))), bx = Math.min(b.w - 1, ax + 1), by = Math.min(b.h - 1, ay + 1), u = Math.max(0, sx - ax), v = Math.max(0, sy - ay);
    for (let c = 0; c < 4; c++) data[o + c] = (b.data[(ay * b.w + ax) * 4 + c] * (1 - u) + b.data[(ay * b.w + bx) * 4 + c] * u) * (1 - v) + (b.data[(by * b.w + ax) * 4 + c] * (1 - u) + b.data[(by * b.w + bx) * 4 + c] * u) * v;
  }
  return { w, h, data };
}
/** [tpls]: the template's variants (themes), any of which counts. */
export function lookTemplate(e: Elem, p: Placed, f: Frame, tpls: Bitmap[]): Found {
  if (!f.pixels) return { st: "unknown", hits: [], why: "画面没读到" };
  if (!tpls.length) return { st: "unknown", hits: [], why: "图没读到" };
  const pic = { w: f.pixels.width, h: f.pixels.height, data: f.pixels.data }, roi = searchBox(p, f.size), k = scaleOf(p, f.size), need = num(e.minimumScore, .85);
  let best = 0; let all: { box: number[]; score: number }[] = [];
  for (const t of tpls) { const r = matchAll(pic, resize(t, k), roi, need); best = Math.max(best, r.best); all.push(...r.hits); }
  all.sort((a, b) => b.score - a.score);
  all = all.filter((h, i) => all.slice(0, i).every((o) => Math.abs(o.box[0] - h.box[0]) > h.box[2] / 2 || Math.abs(o.box[1] - h.box[1]) > h.box[3] / 2));
  const order: Record<string, (a: number[], b: number[]) => number> = { top: (a, b) => a[1] - b[1], bottom: (a, b) => b[1] - a[1], left: (a, b) => a[0] - b[0], right: (a, b) => b[0] - a[0] };
  const pick = str(e.pick); const hits = all.map((h) => h.box); if (pick && order[pick]) hits.sort(order[pick]);
  return { st: !hits.length ? "miss" : hits.length > 1 && !pick ? "multi" : "ok", hits, score: best };
}

// ---- Colour points for a box

/** Up to [most] points of [rect] that tell it: each the middle of an even patch, apart from the others in place and, when it can be, in colour. */
export function pickColors(px: ImageData, rect: number[], most = 5): { x: number; y: number; hex: string }[] {
  const [rx, ry, rw, rh] = rect.map(Math.round); const at = (x: number, y: number) => { const i = (Math.max(0, Math.min(px.height - 1, y)) * px.width + Math.max(0, Math.min(px.width - 1, x))) * 4; return [px.data[i], px.data[i + 1], px.data[i + 2]]; };
  const cand: { x: number; y: number; c: number[]; rough: number }[] = [];
  for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) {
    const x = Math.round(rx + (i + .5) * rw / 9), y = Math.round(ry + (j + .5) * rh / 9), c = at(x, y); let rough = 0;
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [2, 2], [-2, -2]]) rough = Math.max(rough, ...at(x + dx, y + dy).map((v, k) => Math.abs(v - c[k])));
    cand.push({ x, y, c, rough });
  }
  cand.sort((a, b) => a.rough - b.rough);
  const pool = cand.slice(0, 40), out = [pool[0]];
  while (out.length < most && out.length < pool.length) {
    let top: { v: number; p: typeof cand[0] } | null = null;
    for (const p of pool) { if (out.includes(p)) continue;
      const v = Math.min(...out.map((o) => Math.min(120, Math.abs(o.c[0] - p.c[0]) + Math.abs(o.c[1] - p.c[1]) + Math.abs(o.c[2] - p.c[2])) + 120 * Math.hypot((o.x - p.x) / Math.max(1, rw), (o.y - p.y) / Math.max(1, rh)))) - p.rough * 2;
      if (!top || v > top.v) top = { v, p }; }
    out.push(top!.p);
  }
  return out.map((p) => ({ x: p.x, y: p.y, hex: p.c.map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("") }));
}
