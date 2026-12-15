import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ask } from "../../components/Confirm";
import { join, SegmentTabs } from "../../components/ui";
import { navigate, useLeaveGuard, useQuery } from "../../router";
import { dev, sampleNow, thumbFallback, type DraftPatch, type Obj, type Sample, type SampleText } from "./api";
import { pixelsOf } from "./colors";
import { useDev } from "./context";
import { ANCHORS, applyChange, COSTS, costOf, countUses, elementProblem, fitBox, followText, freeName, elementAt, isRare, LAYERS, libraryPages, nameProblem, needsNote, onlyTeller, pageElements, pageIs, placedOf, rebase, renameIn, scriptsOf, tidy,
  wayOf, withPlace, withWay, type Elem, type Way } from "./elements";
import { backFrom } from "./element/path";
import { Icon, IconButton, Tile, type Hue, type IconName } from "./kit";
import { placeBox, searchBox, thirdOf, toRefBox, type Size } from "./layout";
import { nodeDigest, resources, str } from "./model";
import { fitsWith, lookAt, offBy, shapesOf, useLooks, useSampleList, useSpots, variantsOf, type Look, type Shape } from "./useLooks";
import { pickColors, type Bitmap } from "./vision";
import s from "./ElementEditor.module.css";

/**
 * 界面库 · 元素: a picture of the page with its elements, one chosen, framed anew or moved on it, and at once how it does on
 * every screen shape there is a picture of. Saving writes the game's UI library in the draft; scripts naming a renamed or
 * deleted element change with it.
 */

/** An element being made: the box as drawn on its picture, for cutting a template from it. */
interface New { e: Elem; name: string; typed?: boolean; sample: Sample; rect: number[]; texts: SampleText[]; /** Placed by hand: not put elsewhere by itself any more. */ placed?: boolean; confirmed: string[] }
/** [base]: what was saved when the change began, to keep what is changed elsewhere meanwhile. */
interface Draft { base: Elem; e: Elem; name: string; cut?: { sample: Sample; rect: number[]; confirmed: string[] } }
/** Changes not saved, kept while other parts of the workbench are open. */
const kept = new Map<string, Record<string, Draft>>();

const WAY_LOOK: Record<Way, [IconName, Hue]> = { 文字: ["text", 1], 图: ["image", 4], 取色: ["drop", 5], 红点: ["drop", 2], 列表: ["list", 3], 网格: ["list", 3], 答题: ["flag", 2] };
const PICKS: [string, string][] = [["top", "最上"], ["bottom", "最下"], ["left", "最左"], ["right", "最右"]];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ratioOf = (x: Shape) => x.samples[0] ? x.samples[0].width / x.samples[0].height : x.w / x.h;
const overlap = (t: number[], r: number[]) => t[0] < r[0] + r[2] && r[0] < t[0] + t[2] && t[1] < r[1] + r[3] && r[1] < t[1] + t[3];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sayFail = (e: unknown) => e instanceof Error && e.message ? e.message : "没成功，稍后再试";
type Tier = "n" | "m" | "w";
type Drag = { pid: number; mode: string; at: { x: number; y: number; px: number; py: number }; from: { x: number; y: number; px: number; py: number }; r0: number[]; r: number[] | null; c0: [number, number]; moved?: boolean };

export function ElementEditor() {
  const query = useQuery();
  // `页.元素`, or (new) the name a script wants, which may say its page too.
  const asked = query.get("name") ?? "", isNew = query.get("new") !== null, back = query.get("back"), startSample = query.get("sample");
  const start = { page: asked.includes(".") ? asked.split(".")[0] : query.get("page") ?? undefined, el: isNew ? undefined : asked.split(".")[1], frame: isNew || !!startSample && !asked, wanted: isNew ? asked.split(".").pop() ?? "" : "" };
  const fromAssets = !!back?.startsWith("/dev/assets");
  const { game, draft, apply, reload, refused, me, device, edits, editBases, setEdit } = useDev();
  const body = draft!.body;
  const pages = useMemo(() => libraryPages(body, game), [body, game]);
  const [page, setPage] = useState(() => start.page && pages.includes(start.page) ? start.page : pages.includes("公共") ? "公共" : pages[0] ?? "公共");
  const saved = useMemo(() => pageElements(body, game, page), [body, game, page]);
  const [sel, setSel] = useState<string | null>(start.el && pageElements(body, game, page)[start.el] ? start.el : null);
  const [neu, setNeu] = useState<New | null>(null);
  const [drafts, setDraftsState] = useState<Record<string, Draft>>(() => kept.get(game) ?? {});
  const setDrafts = useCallback((f: (was: Record<string, Draft>) => Record<string, Draft>) => { const next = f(kept.get(game) ?? {}); kept.set(game, next); setDraftsState(next); }, [game]);
  const key = sel ? `${page}.${sel}` : null;
  /** A change on top of what is saved now; as it was typed when both changed the same thing (saving then says so). */
  const mineOf = (d: Draft | undefined, now: Elem) => d && { ...d, e: rebase(d.base, d.e, now) ?? d.e };
  const cur: { e: Elem; name: string } | null = neu ?? (sel && saved[sel] ? mineOf(drafts[key!], saved[sel]) ?? { e: saved[sel], name: sel } : null);
  useEffect(() => { if (sel && !saved[sel]) setSel(null); }, [sel, saved]);

  // ---- pictures of this page, by screen shape
  const pool = useSampleList(game);
  const inPage = useMemo(() => {
    const all = pool.list ?? []; const is = pageIs(body, game, page);
    const named = all.filter((x) => x.name.split("·")[0].trim() === page || x.id === startSample);
    const tells = is.map((n) => saved[n]).filter((e): e is Elem => !!e && str(e.text) !== undefined);
    // A page told by words: the pictures where all of them were read.
    const told = tells.length && tells.length === is.length ? all.filter((x) => tells.every((e) => { const roi = searchBox(placedOf(e), [x.width, x.height]); return x.texts.some((t) => t.text.includes(str(e.text)!) && overlap(t.box, roi)); })) : [];
    const some = Array.from(new Set([...named, ...told]));
    // 公共 is on any screen; any other page waits for a picture of its own (缺样本), never borrows another page's.
    return some.length || page !== "公共" ? some : all;
  }, [pool.list, body, game, page, saved, startSample]);
  const shapes = useMemo(() => shapesOf(inPage), [inPage]);
  const [shapeId, setShapeId] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(startSample);

  // Pictures not read yet are read on the server, one by one, so words can be looked for.
  const reading = useRef(new Map<string, number>());
  useEffect(() => {
    if (!me?.serverRecognizer) return;
    const next = [...inPage.filter((x) => x.id === chosen), ...shapes.flatMap((x) => x.samples.slice(0, 2))].find((x) => !x.recognized && (reading.current.get(x.id) ?? 0) < 2); if (!next) return;
    reading.current.set(next.id, (reading.current.get(next.id) ?? 0) + 1);
    dev.recognizeSample(next.id).then(pool.put, () => pool.put({ ...next }));
  }, [shapes, chosen, me?.serverRecognizer]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- how every element does
  const [cutBmp, setCutBmp] = useState<Record<string, Bitmap>>({});
  const items = useMemo(() => { const out: Record<string, Elem> = {}; for (const [n, e] of Object.entries(saved)) out[n] = mineOf(drafts[`${page}.${n}`], e)?.e ?? e; if (neu) out["\u0000new"] = neu.e; return out; }, [saved, drafts, page, neu]);
  const curKey = neu ? "\u0000new" : sel;
  // A cut not saved, come back to: its picture again.
  useEffect(() => {
    let live = true; const d = key ? drafts[key] : undefined; if (!sel || !d?.cut || cutBmp[sel]) return;
    void bitmapOf(d.cut.sample, d.cut.rect).then((b) => { if (live) setCutBmp((was) => ({ ...was, [sel]: b })); }, () => undefined); return () => { live = false; };
  }, [key, drafts]); // eslint-disable-line react-hooks/exhaustive-deps
  const { looks, ready } = useLooks(body, game, shapes, items, cutBmp, curKey);
  const mine = curKey ? looks.get(curKey) : undefined;
  const spots = useSpots(body, game, cur && !isRare(cur.e) ? cur.e : null, mine, curKey ? cutBmp[curKey] : undefined);
  const withShot = shapes.filter((x) => x.samples.length);
  const shape = shapes.find((x) => x.id === shapeId) ?? shapes.find((x) => x.samples.some((q) => q.id === chosen)) ?? withShot[0] ?? shapes[0];
  const sample: Sample | null = shape.samples.find((x) => x.id === chosen) ?? mine?.get(shape.id)?.sample ?? shape.samples[0] ?? null;
  const size: Size = sample ? [sample.width, sample.height] : [shape.w, shape.h];
  // The look drawn is the one on the picture shown, which another picture of the shape may do better than.
  const [here, setHere] = useState<{ id: string; look: Look } | null>(null);
  const hereSig = cur && sample ? `${sample.id}|${sample.texts.length}|${JSON.stringify(cur.e)}` : "";
  useEffect(() => {
    if (!cur || !sample) { setHere(null); return; }
    let live = true;
    void (async () => {
      const t = str(cur.e.template); const tpls = curKey && cutBmp[curKey] ? [cutBmp[curKey]] : t ? await variantsOf(body, game, t) : [];
      const pixels = await pixelsOf(dev.sampleImage(sample.id)).catch(() => null); if (!live) return;
      setHere({ id: hereSig, look: { ...lookAt(cur.e, placedOf(cur.e), { size: [sample.width, sample.height], pixels, texts: sample.texts, recognized: sample.recognized || sample.texts.length > 0 }, tpls), sample } });
    })();
    return () => { live = false; };
  }, [hereSig, cutBmp, curKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = here?.id === hereSig ? here.look : null;

  // ---- the stage: pan, zoom, frame, drag
  const root = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const [dim, setDim] = useState({ W: 0, H: 0, sw: 0, sh: 0 });
  const [full, setFull] = useState(false);
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => { const on = () => setVw(window.innerWidth); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []);
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const phone = vw < 600 || window.innerHeight < 500 && vw < 1024;
  const measure = useCallback(() => { const a = root.current, b = stage.current; const n = { W: a?.clientWidth ?? 0, H: a?.clientHeight ?? 0, sw: b?.clientWidth ?? 0, sh: b?.clientHeight ?? 0 }; setDim((was) => same(was, n) ? was : n); }, []);
  useEffect(() => { const ro = new ResizeObserver(measure); if (root.current) ro.observe(root.current); if (stage.current) ro.observe(stage.current); measure(); return () => ro.disconnect(); });
  const land = phone && vw >= 500 && window.innerHeight < 500;
  const tier: Tier = phone ? "n" : dim.W && dim.W < 900 || coarse && dim.W < 1180 ? "m" : "w";
  const rot = full && phone && vw < 600;
  // The floating operations of a phone's full screen, and what they cover at the right.
  const [float, setFloat] = useState(true); const [spot, setSpot] = useState<{ left: boolean; y: number | null }>({ left: false, y: null }); const floating = useRef<number | null>(null);
  const covered = full && phone && float ? 296 : 0, coverL = spot.left ? covered : 0, coverR = covered - coverL;
  const [tool, setTool] = useState<"move" | "frame">(start.frame ? "frame" : "move");
  const [zoom, setZoom] = useState(1); const [center, setCenter] = useState<[number, number]>([.5, .5]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const view = (() => {
    const pad = tier === "n" ? 24 : 40, base = Math.max(.02, Math.min((dim.sw - pad) / size[0], (dim.sh - pad) / size[1])), k = base * zoom, w = size[0] * k, h = size[1] * k;
    return { k, w, h, ox: w <= dim.sw ? (dim.sw - w) / 2 : clamp(dim.sw / 2 - center[0] * w, dim.sw - w - Math.max(48, coverR), Math.max(48, coverL)), oy: h <= dim.sh ? (dim.sh - h) / 2 : clamp(dim.sh / 2 - center[1] * h, dim.sh - h - 48, 48) };
  })();
  const css = (r: number[]) => ({ left: view.ox + r[0] * view.k, top: view.oy + r[1] * view.k, width: r[2] * view.k, height: r[3] * view.k });
  const pt = (ev: PointerEvent) => { const b = stage.current!.getBoundingClientRect(); const px = rot ? ev.clientY - b.top : ev.clientX - b.left, py = rot ? b.right - ev.clientX : ev.clientY - b.top; return { x: (px - view.ox) / view.k, y: (py - view.oy) / view.k, px, py }; };
  const boxOn = (e: Elem) => placeBox(placedOf(e), size);
  const focusOn = (e: Elem | null) => {
    if (!e) { setZoom(2.5); return; }
    const r = boxOn(e); const b = view.k / zoom, z = clamp(Math.min((dim.sw - covered) * .6 / r[2], dim.sh * .6 / r[3]) / b, 1, 8);
    setZoom(z); setCenter([(r[0] + r[2] / 2 + (coverR - coverL) / 2 / (b * z)) / size[0], (r[1] + r[3] / 2) / size[1]]);
  };
  const near = () => zoom > 1.05 ? setZoom(1) : focusOn(cur?.e ?? null);
  // Narrow: the picture comes up to the element chosen, so a finger can take its corners.
  const autoKey = `${curKey ?? ""}|${shape.id}|${full}|${dim.sw}`; const autoDone = useRef("");
  useEffect(() => { if (!phone || !cur || !dim.sw || autoDone.current === autoKey) return; autoDone.current = autoKey; focusOn(cur.e); }, [autoKey, phone]); // eslint-disable-line react-hooks/exhaustive-deps

  const [sheet, setSheet] = useState<number | null>(null); const sheetDrag = useRef<{ y: number; h: number; moved?: boolean } | null>(null);
  // Framing wants the picture: the sheet goes down, and comes back after.
  useEffect(() => setSheet(null), [tool]);
  // ---- changing what is open
  const [adv, setAdv] = useState(false), [more, setMore] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | string>("idle");
  const [done, setDone] = useState<{ name: string; neu: boolean; uses: number } | null>(null);
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const put = (patch: { e?: Elem; name?: string; cut?: Draft["cut"] }, byHand = false) => {
    if (state === "saving") return;
    setDone(null); setState("idle"); sent.current = null;
    if (neu) { setNeu({ ...neu, ...(patch.e ? { e: patch.e } : {}), ...(byHand ? { placed: true } : {}), ...(patch.name !== undefined ? { name: patch.name, typed: true } : {}) }); return; }
    if (!sel || !cur) return;
    const was = drafts[key!], merged = was && rebase(was.base, was.e, saved[sel]);
    const next: Draft = { ...(was && !merged ? was : { ...was, base: saved[sel], e: cur.e, name: cur.name }), ...patch };
    setDrafts((all) => { const out = { ...all }; if (same(next.e, saved[sel]) && next.name === sel && !next.cut) delete out[key!]; else out[key!] = next; return out; });
  };
  /** What is open now, for work that waited for a picture: dropped when something else was opened meanwhile. */
  const now = useRef({ id: "", e: null as Elem | null, name: "", typed: false, put, body }); const turn = useRef(0);
  useLayoutEffect(() => { now.current = { id: neu ? `new ${neu.sample.id} ${neu.rect.join()}` : key ?? "", e: cur?.e ?? null, name: cur?.name ?? "", typed: !!neu?.typed, put, body }; });
  const unsavedOld = Object.keys(drafts).length > 0;
  useEffect(() => { if (!unsavedOld) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; }; window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn); }, [unsavedOld]);
  useLeaveGuard(!!neu);
  const reset = () => { turn.current++; setDone(null); setState("idle"); setAdv(false); setMore(false); setHint(null); setTool("move"); setZoom(1); setCenter([.5, .5]); autoDone.current = ""; };
  /** A new element not saved: asked before it goes. Changes to an old one stay as drafts. */
  const leaving = async (then: () => void) => { if (state === "saving") return; if (neu && !await ask({ title: "还没保存", ok: "不要了", cancel: "接着改", danger: true })) return; setNeu(null); dropCut("\u0000new"); then(); };
  const dropCut = (k: string) => setCutBmp((was) => { if (!(k in was)) return was; const n = { ...was }; delete n[k]; return n; });
  const open = (n: string | null) => void leaving(() => { reset(); setSel(n); setChosen(null); });

  /** A box drawn on the picture: what is in it, how it is best told, and what it follows on other screens. */
  const make = (rect: number[]): New => {
    const shot = sample!; const r = rect.map(Math.round);
    const texts = shot.texts.filter((t) => t.box.length === 4 && t.text.trim()).filter((t) => { const cx = t.box[0] + t.box[2] / 2, cy = t.box[1] + t.box[3] / 2; return cx > r[0] && cx < r[0] + r[2] && cy > r[1] && cy < r[1] + r[3]; });
    const word = texts[0]; const anchor = thirdOf(r, size);
    const grow = (b: number[], m: number) => [b[0] - m, b[1] - m, b[2] + 2 * m, b[3] + 2 * m];
    const area = word ? (() => { const g = grow(word.box, 12); const x0 = Math.min(r[0], g[0]), y0 = Math.min(r[1], g[1]); return [x0, y0, Math.max(r[0] + r[2], g[0] + g[2]) - x0, Math.max(r[1] + r[3], g[1] + g[3]) - y0]; })() : grow(r, 16);
    const base: Elem = { layer: "ui", anchor, box: fitBox(toRefBox(area, size, { layer: "ui", anchor })) };
    const full1 = canCut(size) && r[2] <= 400 && r[3] <= 400;
    const e = word ? withWay(base, { text: word.text.trim() }) : full1 ? withWay(base, { template: "" }) : { ...base };
    return { e, name: word ? freeName(body, game, word.text) : "", sample: shot, rect: r, texts: shot.texts.filter((t) => t.box.length === 4 && overlap(t.box, r)), confirmed: [] };
  };
  const inPicture = (r: number[]) => { const x = clamp(Math.round(r[0]), 0, size[0] - 1), y = clamp(Math.round(r[1]), 0, size[1] - 1); return [x, y, clamp(Math.round(r[2]), 1, size[0] - x), clamp(Math.round(r[3]), 1, size[1] - y)]; };
  const begin = async (rect: number[]) => {
    if (!sample || state === "saving") return;
    const shot = sample, r = inPicture(rect), mark = ++turn.current; let n = make(r), bmp: Bitmap | null = null;
    if (n.e.template === "") bmp = await bitmapOf(shot, r).catch(() => null);
    if (wayOf(n.e) === "答题" || n.e.template === "" && !bmp) { const px = await pixelsOf(dev.sampleImage(shot.id)).catch(() => null); if (px) n = { ...n, e: colored(n.e, r, px) }; }
    if (mark !== turn.current) return;
    if (now.current.typed) n = { ...n, name: now.current.name, typed: true };
    else if (start.wanted && !nameProblem(now.current.body, game, start.wanted, null)) n = { ...n, name: start.wanted };
    reset(); if (bmp) setCutBmp((was) => ({ ...was, "\u0000new": bmp })); else dropCut("\u0000new");
    setSel(null); setNeu(n); setSheet(null);
  };
  /** [e] told by colours taken from [r] of the picture [px]. */
  const colored = (e: Elem, r: number[], px: ImageData): Elem => {
    const p = placedOf(e), on: Size = [px.width, px.height];
    const at = pickColors(px, r).map((q) => ({ hex: q.hex, ref: toRefBox([q.x, q.y], on, p) }));
    const x0 = Math.min(...at.map((q) => q.ref[0])), y0 = Math.min(...at.map((q) => q.ref[1]));
    const box = fitBox([x0, y0, Math.max(...at.map((q) => q.ref[0])) - x0 + 1, Math.max(...at.map((q) => q.ref[1])) - y0 + 1]);
    return { ...withWay(e, { color: { points: at.map((q) => `${q.ref[0] - x0},${q.ref[1] - y0}#${q.hex}`), tolerance: 24 } }), box };
  };
  // A new element not placed by hand yet goes where it is found on the most screens.
  const placedFor = useRef<string>("");
  useEffect(() => {
    if (!neu || neu.placed || !spots.size || isRare(neu.e) || state === "saving") return;
    const id = `${spots.size}|${neu.sample.id}|${neu.rect.join()}|${wayOf(neu.e)}`; if (placedFor.current === id) return; placedFor.current = id;
    const b = bestPlace(neu.e); if (b && (b.layer !== neu.e.layer || b.anchor !== neu.e.anchor)) setNeu((was) => was ? { ...was, e: moved(was.e, b) } : was);
  }, [spots]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * [e] docked as [p]: a new one stays over what was framed on its own picture; a saved one keeps its place on the
   * reference (16:9), so fixing one screen does not move it on the others.
   */
  const moved = (e: Elem, p: { layer: string; anchor: string }): Elem => {
    const next = withPlace(e, p.layer, p.anchor); if (!neu) return next;
    const on: Size = [neu.sample.width, neu.sample.height]; return { ...next, box: fitBox(toRefBox(placeBox(placedOf(e), on), on, placedOf(next))) };
  };
  const bestPlace = (e: Elem): { layer: string; anchor: string; n: number } | null => {
    if (!spots.size) return null;
    let top: { layer: string; anchor: string; n: number; off: number } | null = null;
    const ways = [...ANCHORS.map((anchor) => ({ layer: "ui", anchor })), { layer: "scene", anchor: e.anchor as string ?? "中中" }];
    for (const w of ways) {
      const t = moved(e, w), p = placedOf(t); const n = fitsWith(t, p, spots), off = offBy(p, spots) + (w.layer === e.layer && w.anchor === e.anchor ? -2 : 0);
      if (!top || n > top.n || n === top.n && off < top.off - 1) top = { ...w, n, off };
    }
    return top;
  };

  const down = (ev: PointerEvent<HTMLDivElement>) => {
    if (!sample || drag || ev.pointerType === "mouse" && ev.button > 1) return;
    const p = pt(ev), h = ev.button === 1 ? undefined : (ev.target as HTMLElement).dataset.h; ev.currentTarget.setPointerCapture(ev.pointerId);
    const mouse = ev.pointerType === "mouse"; const r0 = cur ? boxOn(cur.e) : [0, 0, 0, 0];
    const mode = cur && h ? h : tool === "frame" || mouse && !phone && ev.button === 0 ? "new" : "pan";
    setDrag({ pid: ev.pointerId, mode, at: p, from: p, r0, r: h && cur ? r0 : null, c0: center });
  };
  const move = (ev: PointerEvent<HTMLDivElement>) => {
    const d = drag; if (!d || d.pid !== ev.pointerId) return; const p = pt(ev);
    const moved2 = d.moved || Math.abs(p.px - d.from.px) + Math.abs(p.py - d.from.py) > 5;
    if (d.mode === "pan") { const hx = Math.min(.5, (dim.sw / 2 - 48) / view.w), hy = Math.min(.5, (dim.sh / 2 - 48) / view.h); setCenter([clamp(d.c0[0] - (p.px - d.from.px) / view.w, hx, 1 - hx), clamp(d.c0[1] - (p.py - d.from.py) / view.h, hy, 1 - hy)]); setDrag({ ...d, at: p, moved: moved2 }); return; }
    const X = clamp(p.x, 0, size[0]), Y = clamp(p.y, 0, size[1]);
    if (d.mode === "new") { setDrag({ ...d, at: p, moved: moved2, r: [Math.min(d.from.x, X), Math.min(d.from.y, Y), Math.abs(X - d.from.x), Math.abs(Y - d.from.y)] }); return; }
    let [x, y, w, h] = d.r0; const dx = p.x - d.from.x, dy = p.y - d.from.y;
    if (d.mode === "body") { x = clamp(x + dx, 0, Math.max(0, size[0] - w)); y = clamp(y + dy, 0, Math.max(0, size[1] - h)); }
    else {
      if (d.mode.includes("w")) { const n = clamp(x + dx, 0, x + w - 8); w += x - n; x = n; } if (d.mode.includes("e")) w = clamp(w + dx, 8, size[0] - x);
      if (d.mode.includes("n")) { const n = clamp(y + dy, 0, y + h - 8); h += y - n; y = n; } if (d.mode.includes("s")) h = clamp(h + dy, 8, size[1] - y);
    }
    setDrag({ ...d, at: p, r: [x, y, w, h], moved: moved2 });
  };
  const up = (ev: PointerEvent) => {
    const d = drag; if (!d || d.pid !== ev.pointerId) return; setDrag(null);
    if (d.mode === "new") {
      if (!d.r || d.r[2] * view.k < 8 && d.r[3] * view.k < 8) { tap(d.from); return; }
      if (d.r[2] * view.k < 4 || d.r[3] * view.k < 4) { setHint("框大一点"); return; }
      void begin(d.r); return;
    }
    if (!d.moved) { if (d.mode === "pan" || d.mode === "body") tap(d.from); return; }
    if (d.mode !== "pan" && d.r && cur) fixTo(d.r);
  };
  /** Dragged right on another screen: first whether docking elsewhere explains it, else the box itself moves. */
  const fixTo = (r: number[]) => {
    const e = cur!.e, p = placedOf(e); const dist = (a: number[]) => Math.abs(a[0] - r[0]) + Math.abs(a[1] - r[1]) + Math.abs(a[2] - r[2]) / 4 + Math.abs(a[3] - r[3]) / 4;
    if (p.layer === "ui" && Math.abs(size[0] / size[1] - 16 / 9) > .02) {
      const c = ANCHORS.map((a) => [dist(placeBox({ ...p, anchor: a }, size)), a] as const).sort((a, b) => a[0] - b[0])[0];
      if (c[1] !== p.anchor && c[0] < 60 && c[0] < dist(placeBox(p, size)) * .5) { put({ e: withPlace(e, "ui", c[1]) }, true); setHint(`改成${followText({ ...p, anchor: c[1] })}`); return; }
    }
    setHint(null); put({ e: { ...e, box: fitBox(toRefBox(r, size, p)) } }, true);
  };
  /** A thing pressed on the picture: the element that tells it, else (a word without one) framed at once. */
  const tap = (p: { x: number; y: number }) => {
    const hit = Object.keys(saved).flatMap((n) => { const l = looks.get(n)?.get(shape.id); return l && l.sample?.id === sample?.id ? l.hits.map((h) => ({ n, h })) : []; }).filter(({ h }) => p.x >= h[0] - 8 && p.y >= h[1] - 8 && p.x <= h[0] + h[2] + 8 && p.y <= h[1] + h[3] + 8).sort((a, b) => a.h[2] * a.h[3] - b.h[2] * b.h[3])[0];
    if (hit) { if (hit.n !== sel) open(hit.n); return; }
    if (neu) return;
    const t = sample?.texts.find((x) => x.box.length === 4 && p.x >= x.box[0] - 6 && p.y >= x.box[1] - 6 && p.x <= x.box[0] + x.box[2] + 6 && p.y <= x.box[1] + x.box[3] + 6);
    if (t) void begin([t.box[0] - 4, t.box[1] - 4, t.box[2] + 8, t.box[3] + 8]); else if (sel) open(null);
  };
  const nudge = (dx: number, dy: number, dw = 0, dh = 0) => { if (!cur) return; const b = cur.e.box; put({ e: { ...cur.e, box: fitBox([b[0] + dx, b[1] + dy, b[2] + dw, b[3] + dh]) } }); };
  const keys = (ev: KeyboardEvent) => {
    const k = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[ev.key], n = ev.shiftKey ? 10 : 1;
    if (k && cur) { ev.preventDefault(); if (ev.altKey) nudge(0, 0, k[0] * n, k[1] * n); else nudge(k[0] * n, k[1] * n); }
    if (ev.key === "Escape") { if (drag) setDrag(null); else if (tool === "frame") setTool("move"); else if (full) setFull(false); else return; ev.preventDefault(); }
  };
  // The browser's own page zoom must be stopped, which a passive listener cannot.
  useEffect(() => { const el = stage.current; if (!el) return; const on = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 1, 8)); };
    el.addEventListener("wheel", on, { passive: false }); return () => el.removeEventListener("wheel", on); }, [full, phone, !!refused]); // eslint-disable-line react-hooks/exhaustive-deps
  // In and out of the full screen the focus goes along; Tab stays in what covers the page.
  const wasFull = useRef(false);
  useEffect(() => { if (full === wasFull.current) return; wasFull.current = full; if (full) stage.current?.focus(); else root.current?.querySelector<HTMLElement>("button[aria-label=全屏选区]")?.focus(); if (!phone) { setZoom(1); setCenter([.5, .5]); } }, [full]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = (ev: KeyboardEvent) => {
    if (ev.key === "Escape" && full && !ev.defaultPrevented) { ev.preventDefault(); setFull(false); }
    if (ev.key !== "Tab" || !root.current) return;
    const all = [...root.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, select, [tabindex='0']")].filter((x) => x.offsetParent), end = ev.shiftKey ? all[0] : all[all.length - 1];
    if (document.activeElement === end) { ev.preventDefault(); (ev.shiftKey ? all[all.length - 1] : all[0]).focus(); }
  };
  // ---- how it is told
  const setWay = async (w: Way) => {
    if (!cur || !sample || state === "saving") return;
    // A new one is told by what was framed, on the picture it was framed on.
    const shot = neu ? live(neu.sample) : sample, on: Size = [shot.width, shot.height], r = neu ? neu.rect : inPicture(shown?.hits[0] ?? boxOn(cur.e)), id = now.current.id, k = curKey!;
    try {
      if (w === "文字") {
        const t = shot.texts.find((x) => x.box.length === 4 && overlap(x.box, r)); dropCut(k);
        put({ e: withWay(cur.e, { text: t?.text.trim() ?? str(cur.e.text) ?? cur.name }), cut: undefined });
      } else if (w === "取色") {
        const px = await pixelsOf(dev.sampleImage(shot.id)); if (now.current.id !== id || !now.current.e) return;
        dropCut(k); now.current.put({ e: colored(now.current.e, r, px), cut: undefined });
      } else {
        if (!canCut(on)) { setHint("图要在 16:9 或更宽的画面上截"); return; }
        if (r[2] > 400 || r[3] > 400) { setHint("框太大了，图最大 400×400"); return; }
        const b = await bitmapOf(shot, r), e = now.current.e; if (now.current.id !== id || !e) return;
        setCutBmp((was) => ({ ...was, [k]: b }));
        const box = fitBox(toRefBox([r[0] - 16, r[1] - 16, r[2] + 32, r[3] + 32], on, placedOf(e)));
        now.current.put({ e: { ...withWay(e, { template: "" }), box: wayOf(e) === "取色" || neu ? box : e.box }, cut: { sample: shot, rect: r, confirmed: [] } });
      }
    } catch (error) { setHint(sayFail(error)); }
  };
  /** A picture as it is known now: its words may have been read since. */
  const live = (x: Sample) => pool.list?.find((y) => y.id === x.id) ?? x;
  const textsIn = (x: Sample, rect: number[]) => Array.from(new Set(x.texts.filter((t) => t.box.length === 4 && overlap(t.box, rect)).map((t) => t.text)));
  const held = neu ? neu.e.template === "" ? { sample: neu.sample, rect: neu.rect, confirmed: neu.confirmed } : null : key ? drafts[key]?.cut ?? null : null;
  const cut = held && { ...held, sample: live(held.sample) };
  const cutTexts = cut ? textsIn(cut.sample, cut.rect) : [];
  const confirmTexts = (on: boolean) => { const confirmed = on ? cutTexts : []; if (neu) setNeu({ ...neu, confirmed }); else if (cut) put({ cut: { ...cut, confirmed } }); };

  // Lines of the saved scripts and of the text not saved, whichever names it more: neither may be left naming nothing.
  const uses = useMemo(() => { const names = Object.keys(saved).map((n) => `${page}.${n}`), a = countUses(scriptsOf(body, {}), names), b = countUses(scriptsOf(body, edits), names); return new Map(names.map((n) => [n, Math.max(a.get(n)!, b.get(n)!)])); }, [body, edits, saved, page]);
  // ---- the list
  const [filter, setFilter] = useState("全部"), [q, setQ] = useState("");
  const stand = (n: string): "miss" | "multi" | "none" | "ok" | "wait" | "unknown" => {
    const by = looks.get(n); const got = withShot.map((x) => by?.get(x.id)); if (!withShot.length) return "none"; if (got.some((l) => !l)) return "wait";
    const st = got.map((l) => l!.st); if (st.every((x) => x === "unknown")) return "unknown";
    // Found on no picture at all: none of them caught it, rather than it being told wrong.
    return st.includes("miss") ? st.some((x) => x === "ok" || x === "multi") ? "miss" : "none" : st.includes("multi") && wayOf(items[n]) === "图" ? "multi" : "ok";
  };
  const raw = Object.keys(saved).map((n) => ({ n, e: saved[n], use: uses.get(`${page}.${n}`) ?? 0, st: stand(n), ch: !!drafts[`${page}.${n}`] }));
  const groups: [string, (x: typeof raw[0]) => boolean][] = [["全部", () => true], ["要处理", (x) => x.st === "miss" || x.st === "multi"], ["缺样本", (x) => x.st === "none"], ["没人用", (x) => !x.use]];
  const rank = { miss: 0, multi: 1, wait: 2, ok: 2, unknown: 3, none: 4 };
  // ---- the answer, and what to do about it
  const told = withShot.map((x) => ({ x, l: mine?.get(x.id) })).filter((o): o is { x: Shape; l: Look } => !!o.l);
  const of = (st: Look["st"]) => told.filter((o) => o.l.st === st); const miss = of("miss"), multi = of("multi"), good = of("ok"), dark = of("unknown");
  const known = told.length - dark.length; const thinking = !!curKey && !ready.has(curKey);
  const isText = !!cur && wayOf(cur.e) === "文字";
  const best = cur && !thinking && miss.length && !isRare(cur.e) ? bestPlace(cur.e) : null;
  const head: { st: "ok" | "miss" | "multi" | "none"; t: string } = !cur ? { st: "none", t: "" } : thinking ? { st: "none", t: "正在认…" }
    : !withShot.length ? { st: "none", t: "没有拍到它的样本" } : !known ? { st: "none", t: dark[0]?.l.why ?? "认不了" }
    : multi.length ? { st: "multi", t: isText ? `认到 ${multi[0].l.hits.length} 处` : `认到 ${multi[0].l.hits.length} 处，点哪个？` } : miss.length ? { st: "miss", t: `${miss.map((o) => o.x.id).join("、")} 认不到` } : { st: "ok", t: `${good.length} 种屏幕都认到` };
  const shoot = async () => {
    if (!device) { setHint("顶栏选一台手机"); return; }
    setHint("已请手机采一张…");
    try { const got = await sampleNow(game, device, undefined, undefined, page); pool.put(got); setChosen(got.id); setShapeId(null); setHint(null); } catch (error) { setHint(sayFail(error)); }
  };
  // Framed over something the library already has.
  const twin = neu && sample && shown?.hits[0] ? raw.find((x) => { const l = looks.get(x.n)?.get(shape.id), h = l?.sample?.id === sample.id ? l.hits[0] : undefined, n = shown.hits[0]; if (!h) return false;
    const w = Math.min(h[0] + h[2], n[0] + n[2]) - Math.max(h[0], n[0]), v = Math.min(h[1] + h[3], n[1] + n[3]) - Math.max(h[1], n[1]); return w > 0 && v > 0 && w * v > .5 * Math.max(h[2] * h[3], n[2] * n[3]); }) : undefined;
  const fixes: { t: string; go: () => void }[] = !cur || thinking ? [] : [
    ...(twin ? [{ t: `改已有的 ${twin.n}`, go: () => { setNeu(null); dropCut("\u0000new"); reset(); setSel(twin.n); } }] : []),
    ...(neu && known > 0 && miss.length === known ? [{ t: "重新框", go: () => { setNeu(null); dropCut("\u0000new"); reset(); setTool("frame"); } }] : []),
    ...(miss.length && best && best.n > good.length + multi.length && (best.layer !== cur.e.layer || best.anchor !== cur.e.anchor) ? [{ t: `改成${followText({ layer: best.layer, anchor: best.anchor, box: [] })}`, go: () => put({ e: moved(cur.e, best) }) }] : []),
    ...(miss.length && wayOf(cur.e) !== "取色" && !isRare(cur.e) && !(best && best.n > good.length + multi.length) ? [{ t: "范围放大一圈", go: () => { const b = cur.e.box; put({ e: { ...cur.e, box: fitBox([b[0] - 40, b[1] - 40, b[2] + 80, b[3] + 80]) } }); } }] : []),
    ...(multi.length && isText ? [{ t: "改用图", go: () => void setWay("图") }] : []),
    ...(!withShot.length ? [{ t: "手机采一张", go: () => void shoot() }, { t: "从素材里选", go: () => navigate("/dev/assets", { force: true }) }] : []),
  ];

  // ---- saving
  const use = sel ? uses.get(`${page}.${sel}`) ?? 0 : 0;
  const name = cur?.name.trim() ?? ""; const nameWhy = cur ? nameProblem(body, game, name, sel) : null;
  const dirty = !!(neu || key && drafts[key]);
  const why = cur ? elementProblem(body, game, page, cur.e) : null;
  const cutWhy = cut && cutTexts.length && cut.confirmed.length !== cutTexts.length ? "先确认图里的字" : null;
  const choose = multi.length > 0 && wayOf(cur!.e) === "图" && !str(cur!.e.pick);
  const unmade = !!neu && wayOf(neu.e) === "答题";
  const can = !!cur && dirty && !nameWhy && !why && !cutWhy && !choose && !unmade && state !== "saving";
  /** Cut by a save that then failed: the next try uses it. */
  const cutDone = useRef<{ from: string; t: Awaited<ReturnType<typeof dev.cut>> } | null>(null);
  /** What a save sent, until the draft shows it: also when it got there by 用我的, or the answer was lost on the way. */
  const sent = useRef<{ page: string; was: string | null; name: string; value: Elem | null; to: string | null; uses: number; texts: Map<string, string>; turn: number } | null>(null);
  const settle = () => {
    const x = sent.current; if (!x) return; sent.current = null;
    const from = x.was && `${x.page}.${x.was}`, to = x.value ? `${x.page}.${x.name}` : x.to;
    if (from && to && from !== to) followEdits(from, to, x.texts);
    if (from) setDrafts((all) => { const n = { ...all }; delete n[from]; return n; });
    if (x.turn !== turn.current) { setState("idle"); return; }
    cutDone.current = null; dropCut(x.was ?? "\u0000new"); if (!x.value) reset(); turn.current++; setState("idle"); setHint(null); setNeu(null); setSel(x.value ? x.name : null);
    if (x.value) setDone({ name: x.name, neu: !x.was, uses: x.uses });
  };
  useEffect(() => {
    const x = sent.current; if (!x || state === "saving") return; const els = pageElements(body, game, x.page);
    if (x.value ? same(els[x.name], x.value) && (!x.was || x.was === x.name || !els[x.was]) : !els[x.was!]) settle();
  }, [body, state]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Sends one change; what went wrong in words is left in [state], with the draft read again to see whether it got there. */
  const send = async (x: NonNullable<typeof sent.current>, make: (b: Obj) => ReturnType<typeof applyChange> | string, extra: DraftPatch[]) => {
    sent.current = x; let own: string | null = null;
    const problem = await apply(async (b) => {
      const list = make(b); if (typeof list === "string") { own = list; return []; }
      return [...extra.filter((p) => !resources(b).some((r) => r.id === (p.value as Obj).id)), ...await Promise.all(list.map(async (c): Promise<DraftPatch> => ({ op: "put", path: c.path, expect: await nodeDigest(c.was), value: c.value })))];
    });
    if (own) { sent.current = null; setState(own); return; }
    if (problem) { setState(problem); void reload(); return; }
    settle();
  };
  /** The last thing sent was a deletion: what went wrong is said of that. */
  const dropping = useRef(false);
  const textsNow = () => new Map(scriptsOf(body, {}).map((x) => [x.key, x.text]));
  const commit = async () => {
    if (!cur || !can) return; setDialog(null); setState("saving"); setHint(null); dropping.current = false;
    const was = sel, d = key ? drafts[key] : undefined, extra: DraftPatch[] = []; let template: string | null = null;
    try {
      if (cut) {
        let shot = cut.sample;
        if (!shot.recognized) {
          if (!me?.serverRecognizer) { setState("这张还没读字，先到素材里读一下"); return; }
          shot = await dev.recognizeSample(shot.id); pool.put(shot);
          if (textsIn(shot, cut.rect).length !== cut.confirmed.length) { setState("先确认图里的字"); return; }
        }
        const from = JSON.stringify([shot.id, cut.rect]);
        const t = cutDone.current?.from === from ? cutDone.current.t : await dev.cut(game, { id: `el-${Date.now().toString(36)}`, sample: shot.id, rect: cut.rect, confirmedTexts: cut.confirmed, reason: cut.rect[2] > 64 || cut.rect[3] > 64 ? `界面库元素 ${page}.${name}` : undefined });
        cutDone.current = { from, t }; template = t.id;
        extra.push({ op: "insert", path: "", field: "resources", value: { id: t.id, assetName: t.assetName, bytes: t.bytes, sha256: t.sha256 } });
      }
      const x = { page, was, name, value: cur.e as Elem | null, to: null, uses: use, texts: textsNow(), turn: turn.current };
      await send(x, (b) => {
        const clash = nameProblem(b, game, name, was); if (clash) return clash;
        const there = was ? elementAt(b, game, `${page}.${was}`) : undefined; if (was && !there) return "这个元素在别处删掉了";
        const merged = d && there ? rebase(d.base, d.e, there) : cur.e; if (!merged) return "别处也改了同一处，先还原再改";
        const value = tidy(template ? { ...merged, template } : merged); x.value = value;
        return applyChange(b, game, { page, name, was, value });
      }, extra);
    } catch (error) { setState(sayFail(error)); }
  };
  const store = () => { if (!can) return; if (sel && name !== sel && use > 0) setDialog("rename"); else void commit(); };
  /** Unsaved script text follows as the saved scripts did ([all]: those before); one changed elsewhere keeps saying so. */
  const followEdits = (from: string, to: string, all: Map<string, string>) => {
    for (const [k, text] of Object.entries(edits)) {
      const next = renameIn(text, from, to), base = all.get(k), then = base === undefined ? undefined : renameIn(base, from, to);
      if (next === text && then === base) continue;
      if (base === undefined || editBases[k] !== base) { setEdit(k, next, undefined); continue; }
      setEdit(k, undefined, undefined); if (next !== then) setEdit(k, next, then);
    }
  };
  const [swap, setSwap] = useState("");
  const remove = async () => {
    if (!sel) return; const was = sel, to = use ? swap || null : null; setDialog(null); setState("saving"); dropping.current = true;
    try { await send({ page, was, name: was, value: null, to, uses: use, texts: textsNow(), turn: turn.current }, (b) => elementAt(b, game, `${page}.${was}`) ? applyChange(b, game, { page, was, swap: to }) : [], []); }
    catch (error) { setState(sayFail(error)); }
  };
  const finish = (made: string | null) => navigate(backFrom(query, made && `${page}.${made}`), { force: true });
  const list = raw.filter(groups.find(([g]) => g === filter)![1]).filter((x) => !q.trim() || x.n.includes(q.trim()) || str(x.e.text)?.includes(q.trim())).sort((a, b) => filter === "全部" ? rank[a.st] - rank[b.st] : 0);
  const at = list.findIndex((x) => x.n === sel);
  const step = (d: number) => list.length && open(list[(at + d + list.length) % list.length].n);
  const [pagesOpen, setPagesOpen] = useState(false);
  const goPage = (p: string) => void leaving(() => { reset(); setPage(p); setSel(null); setPagesOpen(false); setFilter("全部"); setQ(""); setChosen(null); setShapeId(null); });

  // ---- pieces
  const segments = !back && <SegmentTabs label="界面库" items={[["pages", "页面"], ["elements", "元素"]]} value="elements" onChange={(v) => { if (v === "pages") void leaving(() => navigate("/dev/pages", { force: true })); }} />;
  const WORD = { ok: "认到", miss: "认不到", multi: "认到多处", none: "缺样本", wait: "…", unknown: "要手机看" };
  const box = cur && sample ? drag?.r && drag.mode !== "new" ? drag.r : boxOn(cur.e) : null;
  const grip = tier === "n" ? 44 : tier === "m" ? 36 : 24;
  const handles = box ? ([["nw", 0, 0], ["n", .5, 0], ["ne", 1, 0], ["w", 0, .5], ["e", 1, .5], ["sw", 0, 1], ["s", .5, 1], ["se", 1, 1]] as [string, number, number][]).filter(([h]) => h.length === 2 || box[2] * view.k > 70 && box[3] * view.k > 40) : [];
  const others = !cur && sample ? raw.flatMap((x) => { const l = looks.get(x.n)?.get(shape.id); return l?.sample?.id === sample.id && l.hits[0] ? [{ n: x.n, h: l.hits[0] }] : []; }) : [];
  const loupe = phone && drag && drag.mode !== "pan" && sample;
  const stageView = <div className={s.stageWrap}>
    <div ref={stage} className={s.stage} role="group" tabIndex={0} aria-label="画面：拖一下框新的，点一下选中，方向键微调" data-tool={phone && tool === "move" ? "pan" : "frame"}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onKeyDown={keys}>
      {sample && <img className={s.shot} src={dev.sampleImage(sample.id)} alt={sample.name} draggable={false} style={css([0, 0, ...size])} />}
      {others.map((o) => <span key={o.n} className={s.other} style={css(o.h)} title={o.n} />)}
      {box && <span data-h="body" className={s.box} style={css(box)} />}
      {!drag && shown?.hits.map((h, i) => <span key={i} className={s.hit} data-first={i === 0 || shown.st === "multi" || undefined} style={css(h)}>{shown.st === "multi" && <i>{i + 1}</i>}</span>)}
      {handles.map(([h, x, y]) => <span key={h} data-h={h} className={s.grip} style={{ left: view.ox + (box![0] + box![2] * x) * view.k - grip / 2, top: view.oy + (box![1] + box![3] * y) * view.k - grip / 2, width: grip, height: grip, cursor: `${h === "n" || h === "s" ? "ns" : h === "e" || h === "w" ? "ew" : h === "nw" || h === "se" ? "nwse" : "nesw"}-resize` }}><i /></span>)}
      {drag?.mode === "new" && drag.r && <span className={s.drawing} style={css(drag.r)} />}
      {loupe && <span className={s.loupe} aria-hidden="true"><img src={dev.sampleImage(sample!.id)} alt="" draggable={false} style={{ width: size[0] * view.k * 2.4, height: size[1] * view.k * 2.4, left: 56 - drag!.at.x * view.k * 2.4, top: 56 - drag!.at.y * view.k * 2.4 }} /><i /><b /></span>}
    </div>
    {!sample && <div className={s.noShot}><b>{pool.list === null ? "读取样本…" : pool.failed ? "样本没读到" : withShot.length ? `${shape.id} 缺样本` : "缺样本 · 这页还没有自己的截图"}</b>{pool.list !== null && <button type="button" className={s.pillUp} onClick={() => pool.failed ? pool.reload() : void shoot()}>{pool.failed ? "再读一次" : "手机采一张"}</button>}</div>}
  </div>;
  const strip = <div className={s.strip} role="group" aria-label="屏幕">{shapes.map((x) => {
    const l = cur ? mine?.get(x.id) : undefined; const st = !x.samples.length ? "none" : cur ? l?.st ?? "wait" : "idle"; const p = x.samples[0];
    return <button key={x.id} type="button" aria-pressed={x.id === shape.id} className={s.shape} onClick={() => { setShapeId(x.id); setChosen(null); setHint(null); setZoom(1); autoDone.current = ""; }}>
      {tier !== "n" && !full && <span className={s.mini} style={{ aspectRatio: String(ratioOf(x)) }}>{p && <img src={dev.sampleThumb((l?.sample ?? p).id)} onError={thumbFallback((l?.sample ?? p).id)} alt="" loading="lazy" />}{p && cur && <i style={pctOf(placeBox(placedOf(cur.e), [(l?.sample ?? p).width, (l?.sample ?? p).height]), [(l?.sample ?? p).width, (l?.sample ?? p).height])} />}</span>}
      <span className={s.shapeText}><b>{x.id}</b><span>{st !== "idle" && <i className={s.dot} data-st={st} />}{tier !== "n" && !full && (st === "idle" ? "有样本" : WORD[st as keyof typeof WORD])}</span></span></button>; })}</div>;
  const zoomBar = <div className={s.zoom} role="group" aria-label="缩放"><button type="button" aria-label="缩小" className={s.round} onClick={() => setZoom((z) => clamp(z / 1.5, 1, 8))}>−</button>
    <button type="button" className={join(s.round, s.zoomText)} aria-label={`当前 ${Math.round(view.k * 100)}%，${zoom > 1.05 ? "看全图" : "放大"}`} onClick={near}>{Math.round(view.k * 100)}%</button>
    <button type="button" aria-label="放大" className={s.round} onClick={() => { if (zoom === 1 && cur) focusOn(cur.e); else setZoom((z) => clamp(z * 1.5, 1, 8)); }}>+</button></div>;
  const frameBtn = <IconButton icon="newframe" label="新建选区" look="raised" aria-pressed={tool === "frame"} className={s.tool} onClick={() => setTool(tool === "frame" ? "move" : "frame")} />;
  const fullBtn = <IconButton icon={full ? "shrink" : "full"} label={full ? "退出全屏" : "全屏选区"} look="raised" onClick={() => setFull(!full)} />;
  const nudges = cur && box && <div className={s.nudges} role="group" aria-label="微调">{([["←", -2, 0, "左移"], ["↑", 0, -2, "上移"], ["↓", 0, 2, "下移"], ["→", 2, 0, "右移"]] as [string, number, number, string][]).map(([t, x, y, l]) => <button key={t} type="button" aria-label={l} className={s.pill} onClick={() => nudge(x, y)}>{t}</button>)}</div>;
  const result = <span className={s.sign} data-st={head.st}>{{ ok: "✓", miss: "×", multi: String(multi[0]?.l.hits.length ?? ""), none: thinking ? "…" : "–" }[head.st]}</span>;
  const pageMenu = <div className={s.pageMenu}><button type="button" aria-expanded={pagesOpen} className={s.pageName} onClick={() => setPagesOpen(!pagesOpen)}>{fromAssets ? `素材 · ${page}` : page}<Icon name="down" /></button>
    {pagesOpen && <><div className={s.veil} onClick={() => setPagesOpen(false)} /><div role="dialog" aria-label="换一页" className={s.menu}>{pages.map((p) => <button key={p} type="button" aria-pressed={p === page} onClick={() => goPage(p)}><span>{p}</span><span>{Object.keys(pageElements(body, game, p)).length}</span></button>)}</div></>}</div>;

  const listView = <><div className={s.listHead}><label className={s.search}><Icon name="search" size={18} /><input type="search" aria-label="找元素" placeholder="找元素" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className={s.filters} role="group" aria-label="筛选">{groups.map(([g, f]) => <button key={g} type="button" aria-pressed={filter === g} className={s.pill} onClick={() => setFilter(g)}>{g} {raw.filter(f).length}</button>)}</div></div>
    <div className={s.rows}>{list.map((x) => { const way = wayOf(x.e); return <button key={x.n} type="button" className={s.row} onClick={() => open(x.n)}><Tile icon={WAY_LOOK[way][0]} hue={WAY_LOOK[way][1]} />
      <span className={s.rowText}><b>{x.ch && <i className={s.changed} role="img" aria-label="未保存" />}<span>{x.n}</span></b><span>{way} · {x.use ? `用在 ${x.use} 行` : "没人用"}</span></span><span className={s.rowEnd}>{WORD[x.st]}<i className={s.dot} data-st={x.st} /></span></button>; })}
      {!list.length && <b className={s.empty}>没有</b>}</div></>;

  const ways: [Way, string][] = !cur || isRare(cur.e) && !unmade ? [] : [...(isText || (neu?.texts.length ?? 0) > 0 || sample?.texts.some((t) => t.box.length === 4 && box && overlap(t.box, box)) ? [["文字", `「${str(cur.e.text) ?? sample?.texts.find((t) => t.box.length === 4 && box && overlap(t.box, box))?.text ?? ""}」`] as [Way, string]] : []), ["图", cut || !str(cur.e.template) ? "框里这块" : str(cur.e.template)!], ["取色", "几个点的颜色"]];
  const note = cur && !costOf(cur.e) ? needsNote(body, game, page, cur.e) : null;
  const place = cur ? placedOf(cur.e) : null;
  const oddLayer = place && !LAYERS.some(([l]) => l === place.layer) ? place.layer : null;
  const setCost = (kind: string) => { const e = { ...cur!.e }; if (kind) e.danger = kind; else if (needsNote(body, game, page, e)) e.danger = "none"; else delete e.danger; put({ e }); };
  const editView = cur && <>
    {tier !== "n" && <div className={s.editHead}><IconButton icon="back" label="回到列表" look="raised" onClick={() => back ? void leaving(() => finish(done?.name ?? null)) : open(null)} /><b>{neu ? "新元素" : sel}</b>
      {at >= 0 && <><IconButton icon="back" label="上一个" onClick={() => step(-1)} /><span className={s.pos}>{at + 1} / {list.length}</span><IconButton icon="next" label="下一个" onClick={() => step(1)} /></>}</div>}
    <div className={s.fields}>
      {state !== "idle" && state !== "saving" && <div role="alert" className={s.failed}><i className={s.dot} data-st="miss" /><span>{state.startsWith("先") ? "还差一步" : dropping.current ? "没删掉" : "没存上，改动还在"}<small>{state}</small></span></div>}
      {done && !dirty && <section aria-label="已保存" className={s.saved}><b role="status">{done.neu ? "已存进界面库" : done.uses ? `已保存，${done.uses} 行一起生效` : "已保存"}</b>
        {done.neu && ["等", "点", "如果"].map((v) => <button key={v} type="button" onClick={() => { void navigator.clipboard?.writeText(`${v} ${page}.${done.name}`); setHint("已复制"); }}><code>{v} {page}.{done.name}</code><span>复制</span></button>)}
        {back && !fromAssets && <button type="button" className={s.primary} onClick={() => finish(done.name)}>回到脚本</button>}</section>}
      <section aria-label="结果" className={s.result}><div className={s.resultCard}><div role="status">{result}<b>{head.t}</b>{!thinking && known > 0 && <span className={s.tally}><b>{good.length}</b>/ {known}</span>}</div>
        <div className={s.rings}>{shapes.map((x) => { const l = mine?.get(x.id); return <span key={x.id}><i data-st={!x.samples.length ? "none" : l?.st ?? "wait"} style={{ aspectRatio: String(ratioOf(x)) }}>{l ? { ok: "✓", miss: "×", multi: String(l.hits.length), unknown: "" }[l.st] : ""}</i>{x.id}</span>; })}</div></div>
        {!thinking && wayOf(cur.e) === "图" && (multi.length > 0 || !!cur.e.pick) && <div className={s.picks} role="group" aria-label="点哪个">{PICKS.map(([v, t]) => <button key={v} type="button" aria-pressed={cur.e.pick === v} className={s.pill} onClick={() => { const e = { ...cur.e }; if (e.pick === v) delete e.pick; else e.pick = v; put({ e }); }}>{t}</button>)}</div>}
        {typeof cur.e.pick === "string" && cur.e.pick.startsWith("near:") && <span className={s.hint}>挨着图 {cur.e.pick.slice(5)} 的那个</span>}
        {fixes.length > 0 && <div className={s.fixes}>{fixes.map((f) => <button key={f.t} type="button" className={s.pill} onClick={f.go}>{f.t}</button>)}</div>}
        {dirty && (cutWhy ?? (choose ? "选一下点哪个" : why)) && <span className={s.hint}>{cutWhy ?? (choose ? "选一下点哪个" : why)}</span>}
        {hint && <span role="status" className={s.hint}>{hint}</span>}</section>
      {tier !== "w" && nudges}
      <label className={s.field}><span>名字</span><input value={cur.name} onChange={(e) => put({ name: e.target.value })} placeholder="起个名" aria-invalid={!!nameWhy && !!name} />{nameWhy && name && <span className={s.bad}>{nameWhy}</span>}</label>
      <section className={s.field}><span>怎么认</span>{!ways.length ? <div className={s.rare}>{wayOf(cur.e)}</div> : <div className={s.ways} role="group" aria-label="怎么认">{ways.map(([w, sub]) => { const on = !unmade && wayOf(cur.e) === w;
          return <button key={w} type="button" aria-pressed={on} onClick={() => { if (!on || w === "图" && (neu || !cut)) void setWay(w); }} title={on && w === "图" ? "换成现在框里这块" : undefined}><Tile icon={WAY_LOOK[w][0]} hue={WAY_LOOK[w][1]} size={36} /><span><b>{w}</b><span>{sub}</span></span>{on && known > 0 && <span className={s.n}>{good.length} / {known}</span>}</button>; })}</div>}
        {!unmade && isText && <div className={s.textWay}><input aria-label="要找的字" value={str(cur.e.text) ?? ""} onChange={(e) => put({ e: { ...cur.e, text: e.target.value } })} /><label><input type="checkbox" checked={cur.e.exact === true} onChange={(e) => { const n = { ...cur.e }; if (e.target.checked) n.exact = true; else delete n.exact; put({ e: n }); }} />整行都是它</label></div>}
        {cut && cutTexts.length > 0 && <label className={s.check}><input type="checkbox" checked={cut.confirmed.length === cutTexts.length} onChange={(e) => confirmTexts(e.target.checked)} />「{cutTexts.join("」「")}」是游戏里的字</label>}
      </section>
      <section className={s.field}><div className={s.follow}><span><span>换屏幕时</span><b>{followText(place!)}</b></span>{spots.size > 0 && !isRare(cur.e) && <span className={s.n}>{fitsWith(cur.e, place!, spots)} / {spots.size}</span>}<button type="button" className={s.textBtn} aria-expanded={adv} onClick={() => setAdv(!adv)}>{adv ? "收起" : "改"}</button></div>
        {adv && <><div className={s.grid} role="group" aria-label="贴着哪边">{ANCHORS.map((a) => { const on = place!.layer === "ui" && place!.anchor === a; const t = moved(cur.e, { layer: "ui", anchor: a }); const n = spots.size && !isRare(cur.e) ? fitsWith(t, placedOf(t), spots) : null;
            return <button key={a} type="button" aria-label={followText({ layer: "ui", anchor: a, box: [] })} title={followText({ layer: "ui", anchor: a, box: [] })} aria-pressed={on} data-all={n === spots.size && n !== null && n > 0 || undefined} onClick={() => put({ e: moved(cur.e, { layer: "ui", anchor: a }) }, true)}>{n === null ? "" : `${n}/${spots.size}`}</button>; })}</div>
          <div className={s.layers} role="group" aria-label="怎么变">{LAYERS.map(([l, t]) => <button key={l} type="button" aria-pressed={place!.layer === l} className={s.pill} onClick={() => put({ e: moved(cur.e, { layer: l, anchor: place!.anchor ?? thirdOf(cur.e.box) }) }, true)}>{t}</button>)}{oddLayer && <button type="button" aria-pressed className={s.pill}>{followText(place!)}</button>}</div></>}</section>
      <section className={s.field}><div className={s.follow}><span>{neu ? "" : use ? `用在 ${use} 行` : "没人用"}</span><button type="button" className={s.textBtn} aria-expanded={more || !!note} onClick={() => setMore(!more)}>{more ? "收起" : "更多"}</button></div>
        {(more || note) && <><span className={s.sub}>点它要花什么</span><div className={s.picks} role="group" aria-label="点它要花什么">{COSTS.map(([v, t]) => <button key={v} type="button" aria-pressed={costOf(cur.e) === v} className={s.pill} onClick={() => setCost(v)}>{t}</button>)}</div>
          {note && <label className={s.field}><span>{note}</span><input value={str(cur.e.note) ?? ""} onChange={(e) => put({ e: { ...cur.e, danger: "none", note: e.target.value } })} /></label>}</>}
        {more && <><div className={s.nums}>{["左", "上", "宽", "高"].map((t, i) => <label key={t}><span>{t}</span><input type="number" inputMode="numeric" value={cur.e.box[i]} onChange={(e) => { const b = [...cur.e.box]; b[i] = Math.round(Number(e.target.value)) || 0; put({ e: { ...cur.e, box: b } }); }} onBlur={() => { const b = fitBox(cur.e.box); if (!same(b, cur.e.box)) put({ e: { ...cur.e, box: b } }); }} /></label>)}</div>
          {!neu && <button type="button" className={join(s.textBtn, s.danger)} onClick={() => { setSwap(""); setDialog("delete"); }}>删除元素</button>}</>}</section>
    </div>
    {tier !== "n" && dirty && <div className={s.foot}><button type="button" className={s.textBtn} onClick={undo}>{neu ? "不要了" : "还原"}</button><button type="button" className={s.save} disabled={!can} title={nameWhy ?? why ?? cutWhy ?? undefined} onClick={store}>{saveWord()}</button></div>}
  </>;
  function undo() { turn.current++; sent.current = null; if (neu) { setNeu(null); dropCut("\u0000new"); reset(); return; } if (key) { setDrafts((all) => { const n = { ...all }; delete n[key]; return n; }); dropCut(sel!); setState("idle"); setHint(null); } }
  function saveWord() { return state === "saving" ? "保存中…" : state !== "idle" ? "再试一次" : "保存"; }

  // ---- dialogs
  const swaps = sel ? pages.flatMap((p) => Object.keys(pageElements(body, game, p)).map((n) => `${p}.${n}`)).filter((n) => n !== `${page}.${sel}`).sort((a, b) => Number(b.startsWith(`${page}.`)) - Number(a.startsWith(`${page}.`))) : [];
  const alone = !!sel && onlyTeller(body, game, page, sel) && !(swap.startsWith(`${page}.`) && !isRare(saved[swap.slice(page.length + 1)] ?? {}));
  const dialogs = dialog && <Modal label={dialog === "rename" ? "一起改名" : "删除元素"} onClose={() => setDialog(null)}>
    {dialog === "rename" ? <><h2>{use} 行脚本一起改名？</h2><div className={s.names}><code>{page}.{sel}</code><code>{page}.{name}</code></div>
        <div className={s.dlgFoot}><button type="button" className={s.pill} onClick={() => setDialog(null)}>取消</button><button type="button" className={s.save} onClick={() => void commit()}>一起改</button></div></>
      : <><h2>删除「{sel}」？</h2>{use > 0 && <label className={s.field}><span>{use} 行在用，换成</span><select value={swap} onChange={(e) => setSwap(e.target.value)}><option value="">选一个元素</option>{swaps.map((n) => <option key={n}>{n}</option>)}</select></label>}
        {alone && <span className={s.bad}>{page}只靠它认出来，先换掉或改页面的认法</span>}
        <div className={s.dlgFoot}><button type="button" className={s.pill} onClick={() => setDialog(null)}>取消</button><button type="button" className={join(s.save, s.dangerBtn)} disabled={use > 0 && !swap || alone} onClick={() => void remove()}>{use ? "换掉并删除" : "删除"}</button></div></>}
  </Modal>;

  // ---- phone: the panel is a sheet over the picture
  const sheetH = sheet ?? (tool === "frame" ? 148 : Math.round((dim.H || window.innerHeight) * (cur ? .55 : .62)));
  const ring = <span className={s.headLine}>{cur && <>{result}<b role="status">{head.t}</b></>}</span>;
  const main = full ? <div ref={root} role="dialog" aria-modal="true" aria-label="全屏选区" onKeyDown={cover} inert={state === "saving"} className={s.fullView} data-phone={phone || undefined} style={rot ? { width: window.innerHeight, height: vw, left: 0, top: 0, right: "auto", bottom: "auto", transformOrigin: "0 0", transform: `translateX(${vw}px) rotate(90deg)` } : undefined}>
      {!phone && <div className={s.fullTop}><b>{neu ? "新元素" : sel ?? page}</b><span className={s.grow} />{zoomBar}{frameBtn}{fullBtn}</div>}
      {stageView}
      {!phone ? <div className={s.fullFoot}>{strip}<span className={s.grow} />{ring}{nudges}<button type="button" className={s.save} onClick={() => setFull(false)}>好了</button></div>
        : float ? <section aria-label="选区操作" className={s.float} data-fade={!!drag || undefined} data-left={spot.left || undefined} style={spot.y === null ? undefined : { top: spot.y, transform: "none" }}><div className={join(s.floatHead, s.floatGrip)}
            onPointerDown={(e) => { if ((e.target as HTMLElement).closest("button")) return; e.currentTarget.setPointerCapture(e.pointerId); const q = pt(e), b = e.currentTarget.parentElement!; floating.current = q.py - b.offsetTop + (spot.y === null ? b.offsetHeight / 2 : 0); }}
            onPointerMove={(e) => { if (floating.current === null) return; const q = pt(e), h = e.currentTarget.parentElement!.offsetHeight; setSpot({ left: q.px < dim.sw / 2, y: clamp(q.py - floating.current, 8, Math.max(8, dim.sh - h - 8)) }); }}
            onPointerUp={() => { floating.current = null; }} onPointerCancel={() => { floating.current = null; }}>{ring}<IconButton icon="next" label="收起操作" onClick={() => setFloat(false)} /><IconButton icon="shrink" label="退出全屏" onClick={() => setFull(false)} /></div>{zoomBar}{nudges}{strip}<div className={s.floatHead}>{frameBtn}<button type="button" className={join(s.save, s.grow)} onClick={() => setFull(false)}>好了</button></div></section>
          : <button type="button" aria-label="展开操作" data-left={spot.left || undefined} className={s.floatTab} onClick={() => setFloat(true)}><i data-st={head.st} className={s.dot} /></button>}
    </div>
    : phone ? <div ref={root} role="dialog" aria-modal="true" aria-label="元素" onKeyDown={cover} inert={state === "saving"} className={s.phone} data-land={land || undefined}>
      <div className={s.phoneCol}><div className={s.phoneHead}><IconButton icon="back" label={cur ? "回到列表" : "返回"} look="raised" onClick={() => cur && !back ? open(null) : void leaving(() => back ? finish(done?.name ?? null) : navigate("/dev/pages", { force: true }))} />{cur ? <b>{neu ? "新元素" : sel}</b> : pageMenu}<span className={s.grow} />
        {cur && dirty && <><button type="button" className={s.textBtn} onClick={undo}>{neu ? "不要了" : "还原"}</button><button type="button" className={s.save} disabled={!can} onClick={store}>{saveWord()}</button></>}</div>
      {stageView}
      <div className={s.phoneTools}>{frameBtn}{fullBtn}<button type="button" className={s.pill} onClick={near}>{zoom > 1.05 ? "看全图" : "放大"}</button>{strip}</div></div>
      <div className={s.sheet} style={land ? undefined : { height: sheetH }}>{!land && <button type="button" className={s.sheetBar} aria-expanded={sheetH > 200} aria-label={sheetH > 200 ? "收起面板" : "展开面板"}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); sheetDrag.current = { y: e.clientY, h: sheetH }; }}
          onPointerMove={(e) => { const d = sheetDrag.current; if (!d || !d.moved && Math.abs(e.clientY - d.y) < 6) return; d.moved = true; setSheet(clamp(d.h + d.y - e.clientY, 60, window.innerHeight - 160)); }}
          onPointerCancel={() => { sheetDrag.current = null; }}
          onClick={() => { const d = sheetDrag.current; sheetDrag.current = null; if (!d?.moved) setSheet(sheetH > 200 ? 148 : Math.round((dim.H || window.innerHeight) * .55)); }}><i /></button>}
        <div className={s.sheetBody}>{cur ? editView : <>{segments && <div className={s.sheetSeg}>{segments}</div>}{listView}</>}</div></div>
    </div>
    : <div ref={root} inert={state === "saving"} className={s.editor} data-tier={tier} data-side={tier === "m" && dim.W >= 720 && vw > window.innerHeight ? "" : undefined}>
      <section aria-label="画面" className={s.left}><div className={s.bar}>{pageMenu}{segments}<span className={s.grow} />{zoomBar}{frameBtn}{fullBtn}</div>{stageView}{strip}</section>
      <aside aria-label="元素" className={s.side}><div className={s.sideIn}>{cur ? editView : listView}</div></aside>
    </div>;
  // 先选用哪边 is asked in the page below: the cover makes way until it is answered.
  return <>{!(phone || full) ? main : refused ? null : createPortal(main, document.body)}{dialogs}</>;
}

const bitmapOf = async (shot: Sample, r: number[]): Promise<Bitmap> => {
  const px = await pixelsOf(dev.sampleImage(shot.id)); const [x, y, w, h] = r; const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) data.set(px.data.subarray(((y + j) * px.width + x) * 4, ((y + j) * px.width + x + w) * 4), j * w * 4);
  return { w, h, data };
};
/** A template is cut as it will be matched at 16:9: from a picture where the interface has its own size. */
const canCut = ([w, h]: Size) => Math.abs(Math.min(w / 1920, h / 1080) - 1) < .01;
const pctOf = (r: number[], [w, h]: Size) => ({ left: `${r[0] / w * 100}%`, top: `${r[1] / h * 100}%`, width: `${r[2] / w * 100}%`, height: `${r[3] / h * 100}%` });
function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label={label} className={s.dialog} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><div>{children}</div></dialog>;
}
