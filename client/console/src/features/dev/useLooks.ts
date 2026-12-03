import { useEffect, useMemo, useRef, useState } from "react";
import { dev, type Obj, type Sample } from "./api";
import { pixelsOf } from "./colors";
import { placedOf, wayOf, type Elem } from "./elements";
import { placeBox, searchBox, type Placed, type Size } from "./layout";
import { objs, str } from "./model";
import { lookColor, lookTemplate, lookText, matchAll, resize, type Bitmap, type Found, type Frame } from "./vision";

/** The pictures of one screen shape, the newest first; [id] is how it is called (16:9). */
export interface Shape { id: string; w: number; h: number; samples: Sample[] }
const SHAPES: [string, number, number][] = [["16:9", 1920, 1080], ["4:3", 1440, 1080], ["20:9", 2400, 1080], ["21:9", 2520, 1080]];
const MORE: [string, number, number][] = [["16:10", 1728, 1080], ["18:9", 2160, 1080], ["19.5:9", 2340, 1080]];
export function shapesOf(samples: Sample[]): Shape[] {
  const out: Shape[] = SHAPES.map(([id, w, h]) => ({ id, w, h, samples: [] }));
  for (const s of [...samples].sort((a, b) => b.createdAt - a.createdAt)) {
    const r = s.width / s.height;
    const near = [...SHAPES, ...MORE].map((x) => [Math.abs(x[1] / x[2] - r) / r, x] as const).sort((a, b) => a[0] - b[0])[0];
    const [id, w, h]: [string, number, number] = near[0] < .015 ? near[1] : [`${s.width}×${s.height}`, s.width, s.height];
    const have = out.find((x) => x.id === id);
    if (have) have.samples.push(s); else out.push({ id, w, h, samples: [s] });
  }
  return out;
}
/** How an element does on one screen shape: the picture it is told best on, and what was found there. */
export interface Look extends Found { sample: Sample | null }
const RANK = { ok: 0, multi: 1, miss: 2, unknown: 3 };
/** Pictures looked at per shape: the newest few are enough to tell. */
const MOST = 4;

const templates = new Map<string, Promise<Bitmap>>();
/** The template's variants as the draft has them. */
export function variantsOf(body: Obj, game: string, name: string): Promise<Bitmap[]> {
  const list = objs(body.resources).filter((r) => String(r.id).split("@")[0] === name);
  return Promise.all(list.map((r) => {
    const key = `${game}/${String(r.id)}/${str(r.sha256) ?? ""}`;
    let got = templates.get(key);
    if (!got) { got = pixelsOf(dev.templateImage(game, String(r.id))).then((p) => ({ w: p.width, h: p.height, data: p.data })); got.catch(() => templates.delete(key)); templates.set(key, got); }
    return got.catch(() => null);
  })).then((all) => all.filter((x): x is Bitmap => !!x));
}
const frameOf = async (s: Sample): Promise<Frame> => ({ size: [s.width, s.height], pixels: await pixelsOf(dev.sampleImage(s.id)).catch(() => null), texts: s.texts, recognized: s.recognized || s.texts.length > 0 });

export function lookAt(e: Elem, p: Placed, f: Frame, tpls: Bitmap[]): Found {
  const way = wayOf(e);
  return way === "文字" ? lookText(e, p, f) : way === "取色" ? lookColor(e, p, f) : way === "图" ? lookTemplate(e, p, f, tpls) : { st: "unknown", hits: [], why: "这种认法要用手机看" };
}
const breathe = () => new Promise((r) => setTimeout(r, 0));

/**
 * What [items] (elements by key) do on each shape, worked out a picture at a time and kept; [cut]: a template not saved yet,
 * by element key; [first]: the key looked at before the others. [ready]: the keys looked at on every picture.
 */
export function useLooks(body: Obj, game: string, shapes: Shape[], items: Record<string, Elem>, cut: Record<string, Bitmap>, first: string | null): { looks: Map<string, Map<string, Look>>; ready: Set<string> } {
  const cache = useRef(new Map<string, Found>());
  const ids = useRef(new WeakMap<Bitmap, number>()); const last = useRef(0);
  const [, tick] = useState(0); const [again, setAgain] = useState(0); const tries = useRef(new Map<string, number>());
  const keyOf = (k: string, e: Elem, s: Sample) => {
    const b = cut[k]; let n = 0; if (b) { n = ids.current.get(b) ?? ++last.current; ids.current.set(b, n); }
    const t = str(e.template); const sha = t ? objs(body.resources).filter((r) => String(r.id).split("@")[0] === t).map((r) => r.sha256).join() : "";
    return `${JSON.stringify([e.layer, e.anchor, e.bar, e.pivot, e.box, e.text, e.exact, e.row, e.template, e.minimumScore, e.pick, e.color])}|${sha}|${n}|${s.id}|${s.recognized}|${s.texts.length}`;
  };
  const sig = JSON.stringify([shapes.map((x) => x.samples.slice(0, MOST).map((s) => [s.id, s.recognized, s.texts.length])), items, Object.keys(cut)]);
  useEffect(() => {
    let live = true;
    const run = async () => {
      for (const now of first && items[first] ? [[first], Object.keys(items)] : [Object.keys(items)]) for (const shape of shapes) for (const s of shape.samples.slice(0, MOST)) {
        const todo = now.map((k) => [k, items[k]] as const).filter(([k, e]) => !cache.current.has(keyOf(k, e, s)));
        if (!todo.length) continue;
        const f = await frameOf(s); if (!live) return;
        let from = performance.now();
        for (const [k, e] of todo) {
          const t = str(e.template); const tpls = cut[k] ? [cut[k]] : t ? await variantsOf(body, game, t) : [];
          if (!live) return;
          const id = keyOf(k, e, s); cache.current.set(id, lookAt(e, placedOf(e), f, tpls));
          // A picture or a template that did not come: said so now, asked for again a little later, a few times.
          const n = tries.current.get(id) ?? 0;
          if (n < 3 && wayOf(e) !== "文字" && (!f.pixels || wayOf(e) === "图" && !tpls.length)) { tries.current.set(id, n + 1); setTimeout(() => { cache.current.delete(id); setAgain((x) => x + 1); }, 8000 * (n + 1)); }
          if (performance.now() - from > 40) { tick((n) => n + 1); await breathe(); if (!live) return; from = performance.now(); }
        }
        tick((n) => n + 1);
      }
    };
    const timer = setTimeout(() => void run(), 60);
    return () => { live = false; clearTimeout(timer); };
  }, [sig, cut, game, first, again]); // eslint-disable-line react-hooks/exhaustive-deps
  const looks = new Map<string, Map<string, Look>>(), ready = new Set<string>();
  for (const [k, e] of Object.entries(items)) {
    const by = new Map<string, Look>();
    for (const shape of shapes) {
      const got = shape.samples.slice(0, MOST).flatMap((s) => { const f = cache.current.get(keyOf(k, e, s)); return f ? [{ ...f, sample: s }] : []; }).sort((a, b) => RANK[a.st] - RANK[b.st]);
      if (got[0]) by.set(shape.id, got[0]);
    }
    looks.set(k, by);
    if (shapes.every((x) => x.samples.slice(0, MOST).every((s) => cache.current.has(keyOf(k, e, s))))) ready.add(k);
  }
  return { looks, ready };
}

/** Where the thing an element is told by is on each picture, wherever it is: what another docking is tried against. */
export interface Spots { size: Size; ui: number[][]; scene: number[][]; frame: Frame }
export function useSpots(body: Obj, game: string, e: Elem | null, looks: Map<string, Look> | undefined, cut: Bitmap | undefined): Map<string, Spots> {
  const [all, setAll] = useState(new Map<string, Spots>());
  const on = [...looks ?? []].filter(([, l]) => l.sample).map(([id, l]) => [id, l.sample!] as const);
  const sig = e ? JSON.stringify([e.text, e.exact, e.template, e.color, e.minimumScore, on.map(([, s]) => s.id)]) : "";
  useEffect(() => {
    if (!e) { setAll(new Map()); return; }
    let live = true;
    const timer = setTimeout(async () => {
      const out = new Map<string, Spots>(); const t = str(e.template); const tpls = cut ? [cut] : t ? await variantsOf(body, game, t) : [];
      for (const [id, s] of on) {
        const frame = await frameOf(s); if (!live) return;
        const size: Size = [s.width, s.height], whole: Placed = { layer: "screen", box: [0, 0, 1920, 1080] };
        const find = (k: number) => !frame.pixels ? [] : tpls.flatMap((b) => matchAll({ w: size[0], h: size[1], data: frame.pixels!.data }, resize(b, k), [0, 0, ...size], typeof e.minimumScore === "number" ? e.minimumScore : .85).hits.map((h) => h.box));
        const ui = wayOf(e) === "文字" ? lookText(e, whole, frame).hits : wayOf(e) === "图" ? find(Math.min(size[0] / 1920, size[1] / 1080)) : [];
        const scene = wayOf(e) === "图" && size[0] / size[1] < 1.77 ? find(size[1] / 1080) : ui;
        out.set(id, { size, ui, scene, frame });
        await breathe(); if (!live) return;
      }
      setAll(out);
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [sig, cut, game]); // eslint-disable-line react-hooks/exhaustive-deps
  return all;
}
const within = (b: number[], r: number[]) => b[0] >= r[0] - 1 && b[1] >= r[1] - 1 && b[0] + b[2] <= r[0] + r[2] + 1 && b[1] + b[3] <= r[1] + r[3] + 1;
/** On how many of [spots] [e] would be told with its place read as [p]. */
export function fitsWith(e: Elem, p: Placed, spots: Map<string, Spots>): number {
  let n = 0;
  for (const s of spots.values()) {
    if (wayOf(e) === "取色") { if (lookColor(e, p, s.frame).st === "ok") n++; continue; }
    const roi = searchBox(p, s.size); if ((p.layer === "scene" ? s.scene : s.ui).some((b) => within(b, roi))) n++;
  }
  return n;
}
/** How far [p] puts the box from where the thing is, over all pictures: between dockings that fit as many, the nearest wins. */
export function offBy(p: Placed, spots: Map<string, Spots>): number {
  let sum = 0;
  for (const s of spots.values()) { const b = placeBox(p, s.size); const c = [b[0] + b[2] / 2, b[1] + b[3] / 2];
    const near = Math.min(...(p.layer === "scene" ? s.scene : s.ui).map((h) => Math.hypot(h[0] + h[2] / 2 - c[0], h[1] + h[3] / 2 - c[1]))); if (Number.isFinite(near)) sum += near; }
  return sum;
}
/** The game's samples as the server has them, read again by [reload]. */
export function useSampleList(game: string) {
  const [list, setList] = useState<Sample[] | null>(null); const [failed, setFailed] = useState(false); const [n, setN] = useState(0);
  useEffect(() => { let live = true; dev.samples(game).then((x) => { if (live) { setList(x); setFailed(false); } }, () => { if (live) { setFailed(true); setList((was) => was ?? []); } }); return () => { live = false; }; }, [game, n]);
  return useMemo(() => ({ list, failed, reload: () => setN((x) => x + 1), put: (s: Sample) => setList((all) => all?.some((x) => x.id === s.id) ? all.map((x) => x.id === s.id ? s : x) : [s, ...(all ?? [])]) }), [list, failed]);
}
