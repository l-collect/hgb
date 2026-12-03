import type { Obj } from "./api";
import { placeBox, type Placed, type Size } from "./layout";
import { arr, isObj, str, target } from "./model";
import w from "./Wb.module.css";

/** The game's UI library (`library.ui`, language v3): what scripts name, read for completion, pictures and 区域. */

/** How an element is told, in a word, for lists and hints. */
export type ElementKind = "文字" | "模板" | "取色" | "红点" | "列表" | "网格" | "答题区" | "元素";
export interface LibElement extends Placed { name: string; kind: ElementKind; text?: string; template?: string; exact?: boolean;
  /** `spend` | `destroy` | `recharge`: scripts may not (or only behind a switch) tap it. */
  danger?: string }
export interface UiLib { elements: Map<string, LibElement>; areas: Map<string, Placed>;
  /** Pages of the library that tell a screen (`is` not empty). */
  pages: string[]; interruptions: { id: string; name: string }[] }
export const EMPTY_LIB: UiLib = { elements: new Map(), areas: new Map(), pages: [], interruptions: [] };

const placed = (o: Obj): Placed | null => {
  const box = arr(o.box).map(Number);
  if (box.length !== 4 || !box.every(Number.isFinite)) return null;
  const nums = (v: unknown) => Array.isArray(v) && v.length === 2 ? v.map(Number) : undefined;
  return { layer: str(o.layer) ?? "ui", anchor: str(o.anchor), box, bar: nums(o.bar), pivot: nums(o.pivot) };
};
const kindOf = (o: Obj): ElementKind => str(o.text) ? "文字" : str(o.template) ? "模板" : isObj(o.color) ? "取色" : o.redDot ? "红点" : isObj(o.list) ? "列表" : isObj(o.grid) ? "网格" : isObj(o.quiz) ? "答题区" : "元素";

export function uiLibOf(body: Obj | null | undefined, game: string): UiLib {
  const app = body ? target(body, game) : undefined;
  const lib = isObj(app?.library) ? app.library : {};
  const ui = isObj(lib.ui) ? lib.ui : {};
  const out: UiLib = { elements: new Map(), areas: new Map(), pages: [], interruptions: arr(lib.interruptions).filter(isObj).map((p) => ({ id: String(p.id), name: str(p.name) ?? String(p.id) })) };
  for (const [name, a] of Object.entries(isObj(ui.areas) ? ui.areas : {})) { const p = isObj(a) ? placed(a) : null; if (p) out.areas.set(name, p); }
  for (const [page, def] of Object.entries(isObj(ui.pages) ? ui.pages : {})) {
    if (!isObj(def)) continue;
    if (arr(def.is).length) out.pages.push(page);
    for (const [el, e] of Object.entries(isObj(def.elements) ? def.elements : {})) {
      const p = isObj(e) ? placed(e) : null; if (!isObj(e) || !p) continue;
      const name = `${page}.${el}`;
      out.elements.set(name, { ...p, name, kind: kindOf(e), text: str(e.text), template: str(e.template), exact: e.exact === true, danger: e.danger === "none" ? undefined : str(e.danger) });
    }
  }
  return out;
}
/** What a name after @ stands for: an area, or an element's box. */
export const placeNamed = (lib: UiLib, name: string): Placed | null => lib.areas.get(name) ?? lib.elements.get(name) ?? null;
/** 「模板 · 右下」: how an element is told and where it docks. */
export const elementNote = (e: LibElement) => [e.kind === "文字" ? `「${e.text}」` : e.kind === "模板" ? `图 ${e.template}` : e.kind, e.layer === "ui" ? e.anchor : e.layer].filter(Boolean).join(" · ");

/** An element a new line can name until it is changed: told by text or template, free to tap, starting no fight. */
export const plainElement = (lib: UiLib) => [...lib.elements.values()].find((e) => (e.kind === "文字" || e.kind === "模板") && !e.danger && !/挑战|进入|探查/.test(e.name))?.name ?? "页面.元素";

/** The areas that hold [box] of a picture of [size] (its middle, and most of it), the smallest first. */
export function areasAround(lib: UiLib, box: number[], size: Size): string[] {
  return [...lib.areas].map(([name, p]) => ({ name, r: placeBox(p, size) })).filter(({ r }) => {
    const ix = Math.max(0, Math.min(box[0] + box[2], r[0] + r[2]) - Math.max(box[0], r[0])), iy = Math.max(0, Math.min(box[1] + box[3], r[1] + r[3]) - Math.max(box[1], r[1]));
    return ix * iy >= .8 * box[2] * box[3];
  }).sort((a, b) => a.r[2] * a.r[3] - b.r[2] * b.r[3]).map((x) => x.name);
}

/** 在哪找: the library's areas that hold the box drawn; a script names one, never numbers. */
export function AreaPick({ areas, value, onChange }: { areas: string[]; value: string; onChange: (v: string) => void }) {
  if (!areas.length) return <span className={w.muted}>没有框得住它的区域</span>;
  return <select className={w.input} aria-label="在哪个区域找" value={value} onChange={(e) => onChange(e.target.value)}>
    {areas.map((a) => <option key={a} value={a}>@{a}</option>)}</select>;
}
