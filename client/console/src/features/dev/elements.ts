import type { Json, Obj } from "./api";
import { REF, writeAnchor, type Placed } from "./layout";
import { arr, isObj, objs, snippets, str, target, tasks } from "./model";
import { inQuote, stripComment } from "./settingUse";

/**
 * The UI library's elements as the editor reads and writes them (`library.ui.pages[页].elements[名]`): what each is told
 * by, where scripts name it, and the changes saving makes. The rules are the engine's (UiLibrary.kt, DangerRules.kt).
 */

/** An element as written, with the fields this editor does not touch kept as they are. */
export type Elem = Obj & { box: number[] };
export type Way = "文字" | "图" | "取色" | "红点" | "列表" | "网格" | "答题";
export const wayOf = (e: Obj): Way => str(e.text) !== undefined ? "文字" : str(e.template) !== undefined ? "图" : isObj(e.color) ? "取色" : e.redDot ? "红点" : isObj(e.list) ? "列表" : isObj(e.grid) ? "网格" : "答题";
/** Told by something this editor only shows (its place can still be changed). */
export const isRare = (e: Obj) => !["文字", "图", "取色"].includes(wayOf(e));
export const placedOf = (e: Obj): Placed => ({ layer: str(e.layer) ?? "ui", anchor: str(e.anchor), box: arr(e.box).map(Number), bar: Array.isArray(e.bar) ? e.bar.map(Number) : undefined, pivot: Array.isArray(e.pivot) ? e.pivot.map(Number) : undefined });

export const ANCHORS = ["左上", "中上", "右上", "左中", "中中", "右中", "左下", "中下", "右下"];
export const LAYERS: [string, string][] = [["ui", "固定在屏幕上"], ["scene", "跟着场景动"], ["span", "横着拉满"], ["screen", "整个画面"]];
/** Where it goes on another screen, in words. */
export function followText(p: Placed): string {
  if (p.layer === "ui") { const a = p.anchor ?? "中中"; return ({ 左上: "贴着左上角", 中上: "贴着上边中间", 右上: "贴着右上角", 左中: "贴着左边中间", 中中: "贴着正中间", 右中: "贴着右边中间", 左下: "贴着左下角", 中下: "贴着下边中间", 右下: "贴着右下角" } as Record<string, string>)[a] ?? a; }
  return LAYERS.find(([l]) => l === p.layer)?.[1] ?? (p.layer === "scene-ui" ? "场景上的图标" : "横条里按格子排");
}
/** [e] on another layer: the anchor the layer needs, and none of another layer's own fields. */
export function withPlace(e: Elem, layer: string, anchor: string): Elem {
  const next: Elem = { ...e, layer };
  delete next.anchor; if (layer !== "bar") delete next.bar; if (layer !== "scene-ui") delete next.pivot;
  if (layer === "ui") next.anchor = anchor;
  if (layer === "span" || layer === "bar") next.anchor = `中${anchor[1]}`;
  return next;
}
/** The same thing said another way: the ways exclude each other, and what belongs to one goes with it. */
export function withWay(e: Elem, way: { text: string } | { template: string } | { color: Obj }): Elem {
  const next: Elem = { ...e };
  for (const k of ["text", "exact", "row", "minimumConfidence", "template", "pick", "minimumScore", "color"]) delete next[k];
  return { ...next, ...way } as Elem;
}
/** Boxes stay inside 1920×1080 and at least 4 wide and high. */
export function fitBox([x, y, w, h]: number[]): number[] {
  const n = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo)));
  const bx = n(x, 0, REF[0] - 4), by = n(y, 0, REF[1] - 4);
  return [bx, by, n(w, 4, REF[0] - bx), n(h, 4, REF[1] - by)];
}

// ---- Names

const NAME = /^[^0-9没.\s"“”@:：,，{}、][^.\s"“”@:：,，{}、]{0,23}$/;
const RESERVED = ["设置", "其他", "命中格", "且", "或", "没"];
const uiOf = (body: Obj, game: string): Obj => { const lib = target(body, game)?.library; return isObj(lib) && isObj(lib.ui) ? lib.ui : {}; };
const pagesOf = (ui: Obj): Record<string, Obj> => isObj(ui.pages) ? Object.fromEntries(Object.entries(ui.pages).filter((x): x is [string, Obj] => isObj(x[1]))) : {};
const elementsOf = (page: Obj | undefined): Record<string, Elem> => isObj(page?.elements) ? Object.fromEntries(Object.entries(page.elements).filter((x): x is [string, Elem] => isObj(x[1]) && Array.isArray(x[1].box))) : {};
export const libraryPages = (body: Obj, game: string): string[] => Object.keys(pagesOf(uiOf(body, game)));
export const pageElements = (body: Obj, game: string, page: string): Record<string, Elem> => elementsOf(pagesOf(uiOf(body, game))[page]);
export const elementAt = (body: Obj, game: string, name: string): Elem | undefined => { const [p, e] = name.split("."); return pageElements(body, game, p)[e]; };
/** What tells page [page] (`is`), for choosing the pictures that show it. */
/** An `is` entry of [page]: `探索` (this page's), `公共.获得奖励` (another's), `没 …` (must be absent). */
export const isRef = (page: string, entry: string): { ref: string; not: boolean } => {
  const not = /^没[ \u3000]/.test(entry); const name = (not ? entry.slice(1) : entry).trim();
  return { ref: name.includes(".") ? name : `${page}.${name}`, not };
};
export const pageIs = (body: Obj, game: string, page: string): string[] => arr(pagesOf(uiOf(body, game))[page]?.is).map(String);

/** Why an element cannot be called [name] ([was]: its name now); null when it can. Pages, elements and areas share one set of names. */
export function nameProblem(body: Obj, game: string, name: string, was: string | null): string | null {
  if (!name) return "起个名";
  if (name === was) return null;
  if (name.length > 24) return "最长 24 个字";
  if (!NAME.test(name) || RESERVED.includes(name)) return "名字不能有空格、点号、引号，也不能以数字或“没”开头";
  const ui = uiOf(body, game), lib = target(body, game)?.library;
  const graph = isObj(lib) ? objs(lib.pages).map((p) => str(p.name) ?? String(p.id)) : [];
  for (const [p, def] of Object.entries(pagesOf(ui))) { if (p === name) return "和页面重名"; if (name in elementsOf(def)) return `重名了（${p}）`; }
  if (graph.includes(name)) return "和页面重名";
  return isObj(ui.areas) && name in ui.areas ? "和区域重名" : null;
}
/** [base] made into a name nobody has. */
export function freeName(body: Obj, game: string, base: string): string {
  const clean = base.replace(/[.\s"“”@:：,，{}、]/g, "").replace(/^[0-9没]+/, "").slice(0, 20) || "元素";
  let n = 1, name = clean;
  while (nameProblem(body, game, name, null)) name = `${clean}${++n}`;
  return name;
}

// ---- Danger (7.2): what pressing it costs

export const COSTS: [string, string][] = [["", "不花"], ["spend", "消耗"], ["destroy", "销毁"], ["recharge", "充值"]];
const WORDS: [string, string[]][] = [["recharge", ["充值", "¥", "￥", "礼包", "月卡", "开通", "续费"]],
  ["destroy", ["奉纳", "喂养", "出售", "分解", "献祭", "技能", "育成", "升级", "合成", "放生", "回收", "弃置", "上交", "吞噬", "强化", "升星", "前往整理"]],
  ["spend", ["购买", "兑换", "勾玉", "魂玉", "召唤", "补签", "刷新", "解锁", "加速", "重置"]]];
/** The kind a text's words say it is, costliest first; null when none. */
export function costOfText(text: string): { kind: string; word: string } | null {
  for (const [kind, list] of WORDS) {
    const word = list.find((x) => text.includes(x)); if (word) return { kind, word };
    if (kind === "recharge") { const price = /\d+\s*元/.exec(text); if (price) return { kind, word: price[0] }; }
  }
  return null;
}
/** Whether "costs nothing" has to be said with a reason here: a danger page, or a text with a word that usually costs. */
export function needsNote(body: Obj, game: string, page: string, e: Obj): string | null {
  if (pagesOf(uiOf(body, game))[page]?.dangerZone === true) return `${page}的按钮要说明为什么不花`;
  const hit = costOfText([str(e.text), isObj(e.list) && isObj(e.list.item) ? str(e.list.item.text) : ""].join(" "));
  return hit ? `有「${hit.word}」，要说明为什么不花` : null;
}
/** The cost as written, `none` (with its note) read as nothing. */
export const costOf = (e: Obj) => e.danger === "none" ? "" : str(e.danger) ?? "";
/** What keeps [e] from being saved as element of [page]; null when nothing does. */
export function elementProblem(body: Obj, game: string, page: string, e: Elem): string | null {
  if (str(e.text) !== undefined && !str(e.text)!.trim()) return "写上要找的字";
  const g = isObj(e.grid) ? e.grid : null, step = arr(g?.step).map(Number), cell = arr(g?.cell).map(Number);
  if (g && step.length === 2 && cell.length === 2) {
    const [x, y] = e.box, lx = x + (Number(g.cols) - 1) * step[0], ly = y + (Number(g.rows) - 1) * step[1];
    if (Math.min(x, lx) < 0 || Math.min(y, ly) < 0 || Math.max(x, lx) + cell[0] > REF[0] || Math.max(y, ly) + cell[1] > REF[1]) return "网格超出画面了";
  }
  if (!costOf(e) && needsNote(body, game, page, e) && !(e.danger === "none" && str(e.note)?.trim())) return needsNote(body, game, page, e);
  return null;
}

/** [e] as saved: 不花 without a reason is simply not said (the engine wants a note with every `none`). */
export function tidy(e: Elem): Elem { if (e.danger !== "none" || str(e.note)?.trim()) return e; const next = { ...e }; delete next.danger; return next; }
/**
 * [mine], edited from [base], on top of what is saved now: what was changed here over what was changed elsewhere. Null when
 * both changed the same field, differently.
 */
export function rebase(base: Elem, mine: Elem, now: Elem): Elem | null {
  const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (eq(base, now)) return mine;
  const out: Obj = { ...now };
  // How it is told is one thing: changed here and there, the two do not mix.
  const WAYS = ["text", "exact", "row", "template", "pick", "minimumScore", "minimumConfidence", "color", "redDot", "list", "grid", "quiz"], PLACE = ["layer", "anchor", "bar", "pivot", "box"], COST = ["danger", "note"];
  const rest = Object.keys({ ...base, ...mine, ...now }).filter((k) => ![...WAYS, ...PLACE, ...COST].includes(k)).map((k) => [k]);
  for (const group of [WAYS, PLACE, COST, ...rest]) {
    const of = (o: Obj) => group.map((k) => o[k] ?? null);
    if (eq(of(base), of(mine)) || eq(of(mine), of(now))) continue;
    if (!eq(of(base), of(now))) return null;
    for (const k of group) if (mine[k] === undefined) delete out[k]; else out[k] = mine[k];
  }
  return out as Elem;
}

// ---- Where scripts name an element

/** The places `页面.元素` stands in [script], outside comments and quotes (after @ too). */
export function usesIn(script: string, name: string): { line: number; col: number }[] {
  const out: { line: number; col: number }[] = [];
  script.split("\n").forEach((raw, i) => {
    const text = stripComment(raw.replace(/\r$/, ""));
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + name.length)) {
      const before = text[at - 1], after = text[at + name.length];
      if (before !== undefined && !/[\s@]/.test(before) || after !== undefined && !/\s/.test(after) || inQuote(text, at)) continue;
      out.push({ line: i + 1, col: at });
    }
  });
  return out;
}
export function renameIn(script: string, from: string, to: string): string {
  const at = usesIn(script, from); if (!at.length) return script;
  const lines = script.split("\n");
  for (const u of [...at].reverse()) lines[u.line - 1] = lines[u.line - 1].slice(0, u.col) + to + lines[u.line - 1].slice(u.col + from.length);
  return lines.join("\n");
}
/** Every script of the draft, the unsaved text ([edits]) in the saved one's place. Keys as the workbench keeps edits. */
export function scriptsOf(body: Obj, edits: Record<string, string>): { key: string; text: string }[] {
  return [...tasks(body).flatMap((t) => t.steps.filter((st) => typeof st.script === "string" && !str(st.use)).map((st) => ({ key: `step:${t.id}/${String(st.id)}`, text: String(st.script) }))),
    ...snippets(body).filter((sn) => typeof sn.script === "string").map((sn) => ({ key: `snippet:${String(sn.id)}`, text: String(sn.script) }))]
    .map((x) => ({ key: x.key, text: edits[x.key] ?? x.text }));
}
/** How many lines name each `页面.元素` of [names]. */
export function countUses(scripts: { text: string }[], names: string[]): Map<string, number> {
  const out = new Map(names.map((n) => [n, 0]));
  for (const { text } of scripts) for (const raw of text.split("\n")) {
    const line = stripComment(raw.replace(/\r$/, "")); if (!line.includes(".")) continue;
    const seen = new Set<string>();
    for (const m of line.matchAll(/(?:^|[\s@])([^\s"“”@.]+\.[^\s"“”@.]+)(?=\s|$)/g)) if (out.has(m[1]) && !inQuote(line, m.index! + m[0].length - 1)) seen.add(m[1]);
    for (const n of seen) out.set(n, out.get(n)! + 1);
  }
  return out;
}

// ---- Changes to the draft

export type Change = { page: string; name: string; was: string | null; value: Elem } | { page: string; was: string; swap: string | null };
/**
 * The target (and the tasks and snippets whose scripts change) after [c]: a new element, one changed, renamed (scripts and
 * the page's `is` follow), or taken away, with what named it naming [Change.swap] instead. Order is kept.
 */
export function applyChange(body: Obj, game: string, c: Change): { path: string; was: Obj; value: Obj }[] {
  const now = target(body, game); if (!now) return [];
  const library = isObj(now.library) ? now.library : {}; const ui = isObj(library.ui) ? library.ui : {}; const pages = isObj(ui.pages) ? ui.pages : {};
  const page: Obj = isObj(pages[c.page]) ? pages[c.page] as Obj : { is: [], elements: {} };
  const old = isObj(page.elements) ? page.elements : {};
  const gone = !("value" in c);
  const entries: [string, Json][] = Object.entries(old).flatMap(([k, v]): [string, Json][] => k !== c.was ? [[k, v as Json]] : gone ? [] : [[c.name, c.value]]);
  if (!gone && (c.was === null || !(c.was in old))) entries.push([c.name, c.value]);
  const to = gone ? c.swap : c.was !== null && c.name !== c.was ? `${c.page}.${c.name}` : null;
  const next: Obj = { ...page, elements: Object.fromEntries(entries) };
  // A page is told by its own elements: the new name there, or nothing (one of another page cannot tell it).
  if (c.was !== null && (gone || to)) next.is = Array.from(new Set(arr(page.is).flatMap((x) => x !== c.was ? [x] : gone ? c.swap?.startsWith(`${c.page}.`) && isObj(old[c.swap.slice(c.page.length + 1)]) && !isRare(old[c.swap.slice(c.page.length + 1)] as Obj) ? [c.swap.slice(c.page.length + 1)] : [] : [c.name])));
  // `is` entries naming it from elsewhere (`公共.获得奖励`, `没 公共.获得奖励`, or `没 获得奖励` on its own page) follow too.
  const allPages: Obj = { ...pages, [c.page]: next };
  if (c.was !== null && (gone || to)) {
    const from = `${c.page}.${c.was}`;
    for (const [pn, pv] of Object.entries(allPages)) {
      if (!isObj(pv) || !arr(pv.is).length) continue;
      const is = arr(pv.is).map(String).flatMap((x) => {
        const { ref, not } = isRef(pn, x);
        if (ref !== from || (!not && !x.includes("."))) return [x];
        if (!to) return [];
        return [(not ? "没 " : "") + (to.startsWith(`${pn}.`) ? to.slice(pn.length + 1) : to)];
      });
      if (is.join("\n") !== arr(pv.is).map(String).join("\n")) allPages[pn] = { ...pv, is };
    }
  }
  const out: { path: string; was: Obj; value: Obj }[] = [{ path: `targets:${game}`, was: now, value: { ...now, library: { ...library, ui: { ...ui, pages: allPages } } } }];
  if (c.was === null || !to) return out;
  const from = `${c.page}.${c.was}`;
  for (const t of objs(body.tasks)) {
    const steps = objs(t.steps); const changed = steps.map((st) => typeof st.script === "string" ? { ...st, script: renameIn(st.script, from, to) } : st);
    if (changed.some((st, i) => st.script !== steps[i].script)) out.push({ path: `tasks:${String(t.id)}`, was: t, value: { ...t, steps: changed } });
  }
  for (const sn of objs(body.snippets)) if (typeof sn.script === "string") { const script = renameIn(sn.script, from, to); if (script !== sn.script) out.push({ path: `snippets:${String(sn.id)}`, was: sn, value: { ...sn, script } }); }
  return out;
}
/** Whether taking [name] away leaves its page with nothing to be told by. */
export const onlyTeller = (body: Obj, game: string, page: string, name: string) => { const is = pageIs(body, game, page); return is.length === 1 && is[0] === name; };

/** The element anchor a server request carries for [e] (`/api/dev/match`). */
export const anchorOf = (e: Obj) => writeAnchor(placedOf(e));
