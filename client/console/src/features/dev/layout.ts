/**
 * Where a thing of the game's UI library is on a picture: a port of the engine's layout rules (core/layout
 * LayoutModel.kt, ElementResolver.kt), so the pages draw and read places as the phone does. Boxes are written on the
 * 1920×1080 reference with the layer and the two-character anchor the game docks them to.
 */
export type Size = [number, number];
export const REF: Size = [1920, 1080];
export interface Placement {
  /** `ui` | `scene` | `scene-ui` | `span` | `screen` | `bar`. */
  layer: string;
  /** 左|中|右 then 上|中|下, for ui, span and bar. */
  anchor?: string;
  bar?: number[]; pivot?: number[];
}
export interface Placed extends Placement { box: number[] }

function model([w, h]: Size) {
  const s = Math.min(w / REF[0], h / REF[1]);
  const band = Math.min(w, 2400 * s);
  const left = (w - band) / 2, right = (w + band) / 2;
  const x = (rx: number, a: string) => a === "左" ? left + rx * s : a === "右" ? right - (REF[0] - rx) * s : (left + right) / 2 + (rx - REF[0] / 2) * s;
  const y = (ry: number, a: string) => a === "上" ? ry * s : a === "下" ? h - (REF[1] - ry) * s : h / 2 + (ry - REF[1] / 2) * s;
  return { s, k: h / REF[1], left, right, x, y };
}
/** The box [p] is predicted at on a picture of [size], in its pixels. */
export function placeBox(p: Placed, size: Size): number[] {
  const [x, y, w, h] = p.box; const m = model(size); const [ah, av] = [p.anchor?.[0] ?? "中", p.anchor?.[1] ?? "中"];
  switch (p.layer) {
    case "scene": return [size[0] / 2 + (x - REF[0] / 2) * m.k, y * m.k, w * m.k, h * m.k];
    case "scene-ui": {
      const [px, py] = p.pivot ?? [x + w / 2, y + h / 2];
      return [size[0] / 2 + (px - REF[0] / 2) * m.k + (x - px) * m.s, py * m.k + (y - py) * m.s, w * m.s, h * m.s];
    }
    case "span": { const x0 = m.left + x * m.s; return [x0, m.y(y, av), Math.max(0, m.right - (REF[0] - x - w) * m.s - x0), h * m.s]; }
    case "screen": return [x * size[0] / REF[0], y * size[1] / REF[1], w * size[0] / REF[0], h * size[1] / REF[1]];
    case "bar": {
      const [l, r] = p.bar ?? [0, REF[0]];
      const from = m.left + l * m.s, to = m.right - (REF[0] - r) * m.s;
      return [from + (x + w / 2 - l) / (r - l) * (to - from) - w * m.s / 2, m.y(y, av), w * m.s, h * m.s];
    }
    default: return [m.x(x, ah), m.y(y, av), w * m.s, h * m.s];
  }
}
/**
 * Where the phone looks for [p]: its box grown by 8 px and 8% of its longer side, cut at the picture's edge, and on a
 * long screen, for what docks left or right, also one notch inset (116) further in (widenForUnknownInset).
 */
export function searchBox(p: Placed, size: Size): number[] {
  const [x, y, w, h] = placeBox(p, size); const m = 8 + 0.08 * Math.max(w, h);
  let x0 = Math.max(0, x - m), x1 = Math.min(size[0], x + w + m);
  const y0 = Math.max(0, y - m), y1 = Math.min(size[1], y + h + m);
  if (p.layer === "ui" && size[0] / size[1] >= 2) {
    const extra = 116 * model(size).s;
    if (p.anchor?.[0] === "左") x1 = Math.min(size[0], x1 + extra); else if (p.anchor?.[0] === "右") x0 = Math.max(0, x0 - extra);
  }
  return [x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)];
}
/** The anchor of the third of the screen [box] is mostly in (`右下`), on a frame of [size]. */
export function thirdOf(box: number[], size: Size = REF): string {
  const cx = (box[0] + (box[2] ?? 0) / 2) / size[0], cy = (box[1] + (box[3] ?? 0) / 2) / size[1];
  return (cx < 1 / 3 ? "左" : cx >= 2 / 3 ? "右" : "中") + (cy < 1 / 3 ? "上" : cy >= 2 / 3 ? "下" : "中");
}
/**
 * A box (or a point) drawn on a picture of [size], on the reference: the reverse of [placeBox] for [p] (a ui element docked
 * to the third of the picture it is in when not given), kept inside 1920×1080.
 */
export function toRefBox(box: number[], size: Size, p: Placement = { layer: "ui", anchor: thirdOf(box, size) }): number[] {
  const m = model(size); const [x, y, w = 0, h = 0] = box; const [ah, av] = [p.anchor?.[0] ?? "中", p.anchor?.[1] ?? "中"];
  const rx = (v: number) => ah === "左" ? (v - m.left) / m.s : ah === "右" ? REF[0] - (m.right - v) / m.s : REF[0] / 2 + (v - (m.left + m.right) / 2) / m.s;
  const ry = av === "上" ? y / m.s : av === "下" ? REF[1] - (size[1] - y) / m.s : REF[1] / 2 + (y - size[1] / 2) / m.s;
  const sx = (v: number) => REF[0] / 2 + (v - size[0] / 2) / m.k;
  let r: number[];
  switch (p.layer) {
    case "scene": r = [sx(x), y / m.k, w / m.k, h / m.k]; break;
    case "scene-ui": {
      if (p.pivot) { const [px, py] = p.pivot; r = [px + (x - (size[0] / 2 + (px - REF[0] / 2) * m.k)) / m.s, py + (y - py * m.k) / m.s, w / m.s, h / m.s]; }
      else r = [sx(x + w / 2) - w / m.s / 2, (y + h / 2) / m.k - h / m.s / 2, w / m.s, h / m.s];
      break;
    }
    case "span": { const x0 = (x - m.left) / m.s; r = [x0, ry, REF[0] - (m.right - (x + w)) / m.s - x0, h / m.s]; break; }
    case "screen": r = [x * REF[0] / size[0], y * REF[1] / size[1], w * REF[0] / size[0], h * REF[1] / size[1]]; break;
    case "bar": {
      const [l, e] = p.bar ?? [0, REF[0]]; const from = m.left + l * m.s, to = m.right - (REF[0] - e) * m.s;
      r = [l + (x + w / 2 - from) / (to - from) * (e - l) - w / m.s / 2, ry, w / m.s, h / m.s]; break;
    }
    default: r = [rx(x), ry, w / m.s, h / m.s];
  }
  const px = Math.max(0, Math.min(REF[0] - 1, Math.round(r[0]))), py = Math.max(0, Math.min(REF[1] - 1, Math.round(r[1])));
  if (box.length === 2) return [px, py];
  return [px, py, Math.max(1, Math.min(REF[0] - px, Math.round(r[2]))), Math.max(1, Math.min(REF[1] - py, Math.round(r[3])))];
}

const WIRE = /^el:(ui|scene-ui|scene|span|screen|bar)(?:\((\d+),(\d+)\))?(?::([左中右][上中下]))?(?:@\S+)?$/;
/** An element anchor as conditions carry it (`el:ui:右下`, `el:scene`, `el:bar(57,1741):中下@庭院.红点`). */
export function readAnchor(text: string | undefined): Placement | null {
  const m = text ? WIRE.exec(text) : null; if (!m) return null;
  const pair = m[2] ? [Number(m[2]), Number(m[3])] : undefined;
  return { layer: m[1], ...(m[4] ? { anchor: m[4] } : {}), ...(pair ? m[1] === "bar" ? { bar: pair } : { pivot: pair } : {}) };
}
export function writeAnchor(p: Placement): string {
  const pair = p.layer === "bar" ? p.bar : p.pivot;
  return `el:${p.layer}${pair ? `(${pair.join(",")})` : ""}${["ui", "span", "bar"].includes(p.layer) && p.anchor ? `:${p.anchor}` : ""}`;
}
/** The anchor of a box nobody gave one: the whole screen, else the third of the screen it is in. */
export const defaultAnchor = (box: number[]) => box[0] === 0 && box[1] === 0 && box[2] === REF[0] && box[3] === REF[1] ? "el:screen" : `el:ui:${thirdOf(box)}`;

/** Numbers as they are copied: 「1000,330,320,400」. */
export const atText = (xs: number[]) => xs.map((v) => String(Math.round(v))).join(",");
/** A condition's box (a trace's, a page state's `within` with its `anchor`) on a picture of [size], as shares of it. */
export function shareOf(within: number[], anchor: string | undefined, size: Size): number[] {
  const p = readAnchor(anchor);
  const [x, y, w, h] = p ? placeBox({ ...p, box: within }, size) : placeBox({ layer: "screen", box: within }, size);
  return [x / size[0], y / size[1], w / size[0], h / size[1]];
}
/** A share of a picture as where it is drawn. */
export const pctStyle = (r: number[]) => ({ left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%` });
