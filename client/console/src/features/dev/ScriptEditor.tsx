import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { autocompletion, closeCompletion, startCompletion, type Completion, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { EditorState, Prec, RangeSet, StateEffect, StateField, Transaction, type Range } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, WidgetType, closeHoverTooltips, gutter, highlightActiveLine, hoverTooltip, keymap, lineNumbers, type DecorationSet } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { Stepper, Switch, join } from "../../components/ui";
import { href as hrefOf, match, navigate, usePath } from "../../router";
import type { Json, Obj } from "./api";
import { DevContext } from "./context";
import type { Placed } from "./layout";
import { elementNote, type LibElement, type UiLib } from "./library";
import { objs, str, tasks } from "./model";
import { branchLines, inQuote, readsOf, roleOf, slotOf, slotWhileTyping, stripComment, type SettingView, type Slot } from "./settingUse";
import { ConfigForm } from "./config/ConfigForm";
import { NewConfigDialog, type ConfigPreset } from "./config/NewConfigDialog";
import { fallbackValue, idProblem, isNumeric, labelForRole, numberPreset, rangeText, typeName, typeOf, valueText } from "./config/fields";
import { useFieldOps } from "./config/ops";
import { useTestValues } from "./config/testValues";
import { fieldUses, usesCount, usesText, withEdits } from "./config/uses";
import k from "./config/config.module.css";
import w2 from "./Wb.module.css";
import { HOLE } from "./element/path";
import { ICON, IconButton } from "./kit";
import { isVerb, kindHue, verbLook } from "./verbs";
import { ElementPanel, FailPanel, PagePanel, TextPanel, type FailHost, type SpotHost } from "./SpotPanels";
import ps from "./Picker.module.css";

/** What the cursor is on that a picture answers: a text condition, a page, or (from the gutter) the failed line. Offsets are the document's. */
type Spot =
  | { kind: "text"; key: string; line: number; anchor: number; text: string; textFrom: number; textTo: number; region: string; whole: boolean; absent: boolean }
  | { kind: "page"; key: string; line: number; anchor: number; page: string }
  | { kind: "element"; key: string; line: number; anchor: number; name: string }
  | { kind: "fail"; key: string; line: number; anchor: number };
/** `页面.元素` as scripts write it; a setting, a counter, a flag or a number is none. */
const ELEMENT = /(?<![^\s@“"])(?!(?:设置|计|标志|见过)\.)[^\s"“”@{}=!<>.,，\d+\-~(（][^\s"“”@{}=!<>.,，]*\.[^\s"“”@{}=!<>.,，]+/g;
/** The spot at [pos] of [state], when there is one; [pages]: the names a condition may write. */
function spotAt(state: EditorState, pos: number, pages: string[]): Spot | null {
  const line = state.doc.lineAt(pos);
  const text = stripComment(line.text);
  const at = pos - line.from;
  if (at > text.length) return null;
  for (const m of text.matchAll(/(?:"([^"]*)"|“([^”]*)”)@([^\s"“”]+)/g)) {
    // 文字条件: the quoted text and the area it is looked for in. A setting's text (`"{设置.x}"`) is the account's, not shown.
    const from = m.index!, to = from + m[0].length, said = m[1] ?? m[2];
    if (at < from || at > to || /^\{设置\./.test(said)) continue;
    return { kind: "text", key: `text:${line.number}:${from}`, line: line.number, anchor: line.from + from, text: said, textFrom: line.from + from + 1, textTo: line.from + from + 1 + said.length,
      region: m[3], whole: /^\s+整段(?=\s|$)/.test(text.slice(to)), absent: /(^|\s)没\s+$/.test(text.slice(0, from)) };
  }
  for (const m of text.matchAll(ELEMENT)) {
    // `页面.元素` (after @ too): how it is told, or 框一个 when the library has none.
    const from = m.index!, to = from + m[0].length;
    if (at < from || at > to || !text.slice(0, from).trim() || inQuote(text, from)) continue;
    return { kind: "element", key: `element:${line.number}:${from}`, line: line.number, anchor: line.from + from, name: m[0] };
  }
  for (const m of text.matchAll(/[^\s"“”@]+/g)) {
    // 页面引用: `去 结界突破`, `等 庭院`: a page's name standing alone, past the line's statement word.
    const from = m.index!, to = from + m[0].length;
    if (at < from || at > to || !text.slice(0, from).trim() || inQuote(text, from) || text[from - 1] === "@") continue;
    if (!/^\s*去\s+$/.test(text.slice(0, from)) && !pages.includes(m[0])) continue;
    return { kind: "page", key: `page:${line.number}:${from}`, line: line.number, anchor: line.from + from, page: m[0] };
  }
  return null;
}

/** Words a line starts with (docs/design/task-script.md), with what each does, for completion. */
export const STATEMENTS: [string, string][] = [
  ["去", "按页面图走过去"], ["等", "等到画面有这些，或干等几秒"], ["点", "等它出现，找到，点它"], ["拖", "从目标拖到另一处"],
  ["如果", "成立走这支，不成立走否则"], ["否则", "如果不成立时"], ["分情况", "取第一个成立的"], ["扫描", "看网格每一格"],
  ["反复", "最多 N 次，可写 直到"], ["用完", "次数用完、没跳出时"], ["跳出", "结束所在的反复"], ["逐个", "对每个值做一遍，{名} 换成值"],
  ["用", "调用片段"], ["结果", "写一句结果"], ["停下", "写明原因停下"], ["清零", "计数归零"], ["上报", "让服务端排后续任务"],
  ["答题", "看题点答案"], ["启动游戏", "启动并等到前台"], ["重启游戏", "关掉再打开"], ["设标志", "流程里做个记号"], ["记", "流程里当场记 胜 或 败"], ["流程", "每轮认阶段再处理"],
];
/** The lines right under a 流程. */
const FLOW_LINES: [string, string][] = [
  ["入口", "认不出阶段时先做"], ["阶段", "认到它时做什么"], ["用", "并入阶段片段"], ["完成", "看到就算做完"], ["结束", "正常结束，写原因"], ["停", "失败停下，写原因"],
  ["输了", "按配置项再打、跳过或停"], ["跳过", "输了选跳过时做"], ["善后", "结束后做"], ["标志", "声明一个记号"], ["收尾", "某个停因说什么"],
];
const LEADING = new Set([...STATEMENTS, ...FLOW_LINES].map(([w]) => w).concat("超出"));
const MODIFIERS = new Set(["且", "或", "没", "整段", "看刚才", "偏", "大小", "随", "空白", "到", "用时", "最多", "最长", "连败", "无进展", "直到", "计", "在", "里的", "命中格",
  "可停", "记", "胜", "败", "轮末", "类", "弹窗", "战斗", "页面", "开", "关", "没有值", "其他", "秒", "次", "局", "轮", "分钟", "次停"]);

/** Colors each part of a line: its statement word, quoted text, names of the library, @area, settings, numbers, comments, and a case's name. */
const scriptLanguage = StreamLanguage.define<{ first: boolean }>({
  startState: () => ({ first: true }),
  token(stream, state) {
    if (stream.sol()) state.first = true;
    if (stream.eatSpace()) return null;
    if (stream.match(/^\{[^{}]+\}/)) { state.first = false; return "propertyName"; }
    if (stream.peek() === "#") { stream.skipToEnd(); return "comment"; }
    const ch = stream.next()!;
    if (ch === "\"" || ch === "“") {
      const close = ch === "\"" ? "\"" : "”";
      while (!stream.eol() && stream.next() !== close) { /* to the closing quote */ }
      state.first = false; return "string";
    }
    if (ch === "@") { stream.eatWhile(/[^\s]/); return "atom"; }
    if (/[=!<>]/.test(ch)) { stream.eatWhile(/[=]/); return "operator"; }
    if (/[-0-9]/.test(ch) && /^-?[0-9]/.test(ch + (stream.peek() ?? ""))) {
      stream.eatWhile(/[0-9.,，秒次局轮胜分钟停-]/);
      state.first = false; return "number";
    }
    stream.eatWhile(/[^\s@"“#=!<>{]/);
    const word = stream.current();
    const wasFirst = state.first; state.first = false;
    if (/^(设置|计|标志|见过)\../.test(word)) return "propertyName";
    if (wasFirst && LEADING.has(word)) return "keyword";
    if (MODIFIERS.has(word)) return "operator";
    // The first word of a line that is no statement names a case; `页面.元素` is the library's, like an area.
    return wasFirst ? "labelName" : word.includes(".") ? "atom" : "variableName";
  },
});

// Colours come from the page (Workspace.module.css .script): dark mode has its own, lighter ones.
const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--hl-keyword)", fontWeight: "500" },
  { tag: tags.string, color: "var(--hl-string)" },
  { tag: tags.atom, color: "var(--hl-region)" },
  { tag: tags.number, color: "var(--hl-number)" },
  { tag: tags.comment, color: "var(--hl-comment)" },
  { tag: tags.operator, color: "var(--hl-operator)" },
  { tag: tags.labelName, color: "var(--hl-label)", fontWeight: "500" },
  // A setting read ({x}, 设置.x): a 配置项, as a small tag (the border comes from cfgField).
  { tag: tags.propertyName, color: "var(--color-ink)", fontWeight: "500" },
]);

/** A setting offered after `{`: [bad] says why it does not suit this place (shown greyed), [needDefault] the `{x|n}` it needs. */
export interface BraceOption { id: string; label: string; detail: string; bad?: string; needDefault?: string | null }
/** A value offered after `设置.x =`: what to write, and what the player sees. */
export interface ValueOption { word: string; label: string }
/** What completion offers: names scripts may write, by place. */
export interface ScriptNames { snippets: string[]; fields: string[];
  /** Pages 去 can go to (the page graph's); [pages] and the library's own may stand in a condition. */
  pages: string[]; condPages: string[];
  lib: UiLib;
  /** Settings offered after `{`, judged for the line's statement ([head]), what stands before it and what follows the cursor ([after]). */
  braces?: (head: string, after: string, before: string) => BraceOption[];
  /** The values `设置.x` can be compared with; null when x is no setting. */
  values?: (field: string) => ValueOption[] | null;
  /** 文字条件 and 页面引用's samples and page library; given, the cursor on `"字"@区域` or a page opens them. */
  spots?: SpotHost | null;
  /** Opens the element editor for a name the line lacks, typed [from]–[to] so far. */
  newElement?: (typed: string, from: number, to: number) => void;
  /** Set by the editor in a task's step: opens 新建配置项 from a completion (after `{`, or after `设置.`). */
  newConfig?: (req: NewRequest) => void }
/** A problem on a line, as a wavy underline; [col]/[len] narrow it to part of the line. */
export interface ScriptProblem { line: number; reason: string; severity?: "error" | "warning"; col?: number; len?: number }

/** How a line went in the trial shown: ran, or stopped there. */
export type LineMark = { line: number; tone: "ok" | "bad" };
/** Where the trial stopped, said under that line. */
export type LineFailure = { line: number; text: string };
/** What hovering an element's name shows: how it is told, with its template's picture when it has one. */
export type ElementView = { src: string | null; meta: string; name: string; kind: string; box: Placed };

class Dot extends GutterMarker {
  constructor(readonly tone: LineMark["tone"]) { super(); }
  eq(other: Dot) { return other.tone === this.tone; }
  toDOM() { const d = document.createElement("span"); d.className = `cm-run-dot cm-run-${this.tone}`; return d; }
}
class Why extends WidgetType {
  constructor(readonly text: string) { super(); }
  eq(other: Why) { return other.text === this.text; }
  toDOM() { const d = document.createElement("div"); d.className = "cm-run-why"; d.textContent = this.text; return d; }
}
const setRun = StateEffect.define<{ marks: LineMark[]; failure: LineFailure | null }>();
/** The trial's marks in the gutter, and its failure as a red line with the reason under it; kept in place while typing. */
const runField = StateField.define<{ dots: RangeSet<GutterMarker>; deco: DecorationSet }>({
  create: () => ({ dots: RangeSet.empty, deco: Decoration.none }),
  update(value, tr) {
    let { dots, deco } = value;
    if (tr.docChanged) { dots = dots.map(tr.changes); deco = deco.map(tr.changes); }
    for (const e of tr.effects) if (e.is(setRun)) {
      const doc = tr.state.doc;
      const inDoc = (n: number) => n >= 1 && n <= doc.lines;
      const marks: Range<GutterMarker>[] = e.value.marks.filter((m) => inDoc(m.line)).map((m) => new Dot(m.tone).range(doc.line(m.line).from));
      dots = RangeSet.of(marks, true);
      const f = e.value.failure;
      deco = f && inDoc(f.line) ? Decoration.set([
        Decoration.line({ class: "cm-run-failed" }).range(doc.line(f.line).from),
        Decoration.widget({ widget: new Why(f.text), block: true, side: 1 }).range(doc.line(f.line).to),
      ]) : Decoration.none;
    }
    return { dots, deco };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});
/** What a click on a line's run mark does, per editor (失败行现场 opens on the failed line's). */
const gutterClicks = new WeakMap<EditorView, (line: number) => boolean>();
const runGutter = gutter({ class: "cm-run-gutter", markers: (view) => view.state.field(runField).dots,
  domEventHandlers: { mousedown: (view, block) => gutterClicks.get(view)?.(view.state.doc.lineAt(block.from).number) ?? false } });

/** How an element is told when the pointer rests on `页面.元素` (after @ too). */
function elementHover(look: () => ((name: string) => ElementView | null)) {
  return hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const text = stripComment(line.text);
    for (const m of text.matchAll(/[^\s"“”@.]+\.[^\s"“”@.]+/g)) {
      const from = line.from + m.index!, to = from + m[0].length;
      if (pos < from || pos > to || inQuote(text, m.index!)) continue;
      const shown = look()(m[0]); if (!shown) return null;
      return { pos: from, end: to, above: true, create: () => {
        const dom = document.createElement("div"); dom.className = "cm-template-tip";
        if (shown.src) { const img = document.createElement("img"); img.src = shown.src; img.alt = ""; dom.append(img); }
        const words = document.createElement("div"); words.append(Object.assign(document.createElement("b"), { textContent: m[0] }), Object.assign(document.createElement("span"), { textContent: shown.meta }));
        dom.append(words); return { dom };
      } };
    }
    return null;
  });
}

/** What the editor knows of the task's settings, read when it draws: none in a snippet (it reads no {x}). */
interface CfgLook {
  on: boolean;
  field: (id: string) => Obj | undefined;
  /** The test value a trial runs with. */
  value: (id: string) => Json | undefined;
  /** How many lines of the task read it, and where. */
  uses: (id: string) => { count: number; countText: string; text: string };
  /** 变成配置项 / ⌥↵ on a number, 改测试值 / 改配置项 / 全部改名 on a card. */
  act: (what: "number" | "test" | "form" | "rename", id: string, pos: number) => void;
}

/** A setting's card when the pointer rests on 设置.x or {x}: what it is, its test value, where it is read, and what to do with it. */
function settingHover(look: () => ((id: string) => SettingView | null), cfg: () => CfgLook) {
  return hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const at = pos - line.from;
    const found = [...line.text.matchAll(/设置\.([^=!<>{}\s"”]+)/g)].map((m) => ({ id: m[1], from: m.index! + 3 }))
      .concat([...line.text.matchAll(/\{\s*([^{}|/\s]+)[^{}]*\}/g)].map((m) => ({ id: m[1], from: m.index! + m[0].indexOf(m[1], 1) })))
      .find((x) => at >= x.from && at <= x.from + x.id.length);
    if (!found) return null;
    const shown = look()(found.id);
    const c = cfg(); const f = c.on ? c.field(found.id) : undefined;
    if (!shown && !f) return null;
    const start = line.from + found.from;
    return { pos: start, end: start + found.id.length, above: true, create: () => {
      const dom = document.createElement("div"); dom.className = "cm-setting-tip";
      const el = (tag: string, text: string, cls?: string) => Object.assign(document.createElement(tag), { textContent: text, className: cls ?? "" });
      const head = el("div", "", "cm-setting-head");
      if (f) head.append(el("span", typeOf(f.widget)?.glyph ?? "#", "cm-cfg-glyph"));
      head.append(el("b", shown?.label ?? str(f?.label) ?? found.id), el("code", found.id, "cm-setting-muted"));
      dom.append(head);
      if (f) {
        const fallback = fallbackValue(f);
        const test = c.value(found.id);
        dom.append(el("div", [typeName(f.widget), isNumeric(f.widget) ? rangeText(f) : shown?.values ?? "", `默认 ${valueText(f, fallback)}`, `测试值 ${valueText(f, test)}`].filter(Boolean).join(" · "), "cm-setting-muted"));
        const u = c.uses(found.id);
        dom.append(el("div", u.count ? `用在 ${u.countText}：${u.text}` : "还没有脚本读它", "cm-setting-muted"));
        const row = el("div", "", "cm-cfg-actions");
        const button = (text: string, what: "test" | "form" | "rename") => {
          const b = el("button", text) as HTMLButtonElement; b.type = "button";
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => { view.dispatch({ effects: closeHoverTooltips }); cfg().act(what, found.id, start); });
          row.append(b);
        };
        button("改测试值", "test"); button("改配置项 ›", "form"); button("全部改名", "rename");
        dom.append(row);
      } else if (shown) {
        const row = (key: string, v: string) => { if (!v) return; const r = el("div", "", "cm-setting-row"); r.append(el("span", key, "cm-setting-muted"), el("span", v)); dom.append(r); };
        row("取值", shown.values); row("推荐", shown.recommended); row("归在", shown.step);
        const a = el("a", "去配置项 ›", "cm-setting-link") as HTMLAnchorElement; a.href = hrefOf(shown.href);
        a.addEventListener("click", (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(shown.href); });
        dom.append(a);
      }
      return { dom };
    } };
  });
}

/** A number written where a setting could be read instead (反复 最多 5 次, 等 2秒): what 变成配置项 / ⌥↵ turns into a 配置项. */
export interface NumberSpot { from: number; to: number; text: string; n: number; unit: string; head: string; line: number; role: string; slot: Slot }
/** What 新建配置项 was opened for: a number to replace, a `{` being completed, or a `如果 设置.` line to become branches on it. */
export type NewRequest = { kind: "number"; spot: NumberSpot } | { kind: "brace"; from: number; to: number; head: string; after: string; before: string } | { kind: "branch"; line: number };
const FIXED_NUMBER = /(?<![\d.,，@|{}\w-])(\d+(?:\.\d+)?)(?=\s*(秒|次停|次|局|轮|胜|分钟))/gu;
/** The fixed number at [pos], when it stands where the engine can read a setting. */
function numberAt(state: EditorState, pos: number): NumberSpot | null {
  const line = state.doc.lineAt(pos);
  const text = stripComment(line.text);
  const at = pos - line.from;
  const head = text.trim().split(/\s+/)[0] ?? "";
  for (const m of text.matchAll(FIXED_NUMBER)) {
    const from = m.index!, to = from + m[1].length;
    if (at < from || at > to || inQuote(text, from)) continue;
    const before = text.slice(0, from).trimStart();
    const slot = slotOf(head, m[2], before);
    if (!slot) return null;
    const role = roleOf(head, before, m[2]);
    return { from: line.from + from, to: line.from + to, text: m[1], n: Number(m[1]), unit: m[2], head, line: line.number, role, slot };
  }
  return null;
}

const refreshCfg = StateEffect.define<null>();
/** The test value after a line reading settings: 「= 5 测试值」. */
class TestTail extends WidgetType {
  constructor(readonly text: string) { super(); }
  eq(other: TestTail) { return other.text === this.text; }
  toDOM() { return Object.assign(document.createElement("span"), { className: "cm-cfg-tail", textContent: this.text }); }
}
/** 变成配置项 after a fixed number that could be a setting. */
class Bulb extends WidgetType {
  /** [from] / [text]: the number it is for; another number gets a new one, so a click never acts on an old one. */
  constructor(readonly from: number, readonly text: string, readonly open: (from: number) => void) { super(); }
  eq(other: Bulb) { return other.from === this.from && other.text === this.text; }
  toDOM() {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "cm-cfg-bulb", title: "变成配置项（⌥↵）", textContent: "变成配置项" });
    b.setAttribute("aria-label", "变成配置项");
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => this.open(this.from));
    const wrap = Object.assign(document.createElement("span"), { className: "cm-cfg-bulbs" });
    wrap.append(b, Object.assign(document.createElement("span"), { className: "cm-cfg-key", textContent: "⌥↵" }));
    return wrap;
  }
  ignoreEvent() { return true; }
}
/** {x} and 设置.x as tags, the test values after their lines, and 变成配置项 on the number the cursor is on. */
function cfgField(look: () => CfgLook) {
  const build = (state: EditorState): DecorationSet => {
    const c = look();
    if (!c.on) return Decoration.none;
    const doc = state.doc;
    const ranges: Range<Decoration>[] = [];
    const tails = new Map<number, { id: string; v: string }[]>();
    for (const r of readsOf(doc.toString()).reads) {
      if (r.line > doc.lines) continue;
      const line = doc.line(r.line);
      const f = c.field(r.field);
      const cls = f ? "cm-cfg-tag" : "cm-cfg-tag cm-cfg-unknown";
      if (r.kind === "number") {
        const open = line.text.lastIndexOf("{", r.col), close = line.text.indexOf("}", r.col);
        if (open < 0 || close < 0) continue;
        ranges.push(Decoration.mark({ class: cls }).range(line.from + open, line.from + close + 1));
      } else for (const at of r.names) if (at.line <= doc.lines) { const on = doc.line(at.line); ranges.push(Decoration.mark({ class: cls }).range(on.from + at.col - 3, on.from + at.col + at.len)); }
      if (!f) continue;
      const v = c.value(r.field) ?? (r.kind === "number" && r.fallback !== null ? Number(r.fallback) : undefined);
      if (v === undefined || v === null) continue;
      const list = tails.get(r.line) ?? [];
      if (!list.some((x) => x.id === r.field)) list.push({ id: r.field, v: valueText(f, v) });
      tails.set(r.line, list);
    }
    for (const [n, list] of tails) ranges.push(Decoration.widget({ widget: new TestTail(list.length === 1 ? `= ${list[0].v} 测试值` : list.map((x) => `${x.id} = ${x.v}`).join(" · ")), side: 1 }).range(doc.line(n).to));
    const sel = state.selection.main;
    const spot = sel.empty ? numberAt(state, sel.head) : null;
    if (spot) {
      ranges.push(Decoration.mark({ class: "cm-cfg-num" }).range(spot.from, spot.to));
      // At the line's end, after its test values, so the line itself does not move.
      ranges.push(Decoration.widget({ widget: new Bulb(spot.from, spot.text, (from) => look().act("number", "", from)), side: 2 }).range(doc.lineAt(spot.to).to));
    }
    return Decoration.set(ranges, true);
  };
  return StateField.define<DecorationSet>({
    create: build,
    update: (value, tr) => tr.docChanged || tr.selection || tr.effects.some((e) => e.is(refreshCfg)) ? build(tr.state) : value,
    provide: (f) => EditorView.decorations.from(f),
  });
}

/** The line's sign before its first word, in its kind's light color. */
class LineSign extends WidgetType {
  constructor(readonly word: string) { super(); }
  eq(other: LineSign) { return !other.word === !this.word && verbLook(other.word)[0] === verbLook(this.word)[0]; }
  toDOM() {
    const [icon, hue] = verbLook(this.word);
    const el = document.createElement("span"); el.className = `cm-sign cm-sign-${hue}`; el.setAttribute("aria-hidden", "true");
    // A case's name or a comment: the room only, so the words stay in line.
    if (!this.word) { el.style.visibility = "hidden"; return el; }
    el.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[icon]}"/></svg>`;
    return el;
  }
  ignoreEvent() { return false; }
}
const refreshLook = StateEffect.define<null>();
/** Each line as a sentence: its sign, rails for what it is under, quoted text and elements as small blocks. */
function sentenceField(lib: () => UiLib) {
  const build = (state: EditorState): DecorationSet => {
    const ranges: Range<Decoration>[] = [];
    const known = lib().elements;
    for (let n = 1; n <= state.doc.lines; n++) {
      const line = state.doc.line(n);
      const text = stripComment(line.text);
      const indent = line.text.length - line.text.trimStart().length;
      if (indent) ranges.push(Decoration.mark({ class: "cm-rails" }).range(line.from, line.from + indent));
      const word = text.trim().split(/\s+/)[0] ?? "";
      // A wrapped line goes on under its own words, not under the signs.
      if (line.text.trim()) ranges.push(Decoration.line({ attributes: { style: `padding-left:calc(${indent} * var(--rail) + 42px);text-indent:calc(${-indent} * var(--rail) - 38px)` } }).range(line.from));
      if (line.text.trim()) ranges.push(Decoration.widget({ widget: new LineSign(isVerb(word) ? word : ""), side: -1 }).range(line.from + indent));
      for (const m of text.matchAll(/"[^"]*"|“[^”]*”/g)) ranges.push(Decoration.mark({ class: "cm-quoted" }).range(line.from + m.index!, line.from + m.index! + m[0].length));
      for (const m of text.matchAll(ELEMENT)) {
        if (inQuote(text, m.index!) || !text.slice(0, m.index!).trim()) continue;
        const e = known.get(m[0]);
        ranges.push(Decoration.mark({ class: e ? `cm-el cm-el-${kindHue(e.kind)}` : "cm-el cm-el-none" }).range(line.from + m.index!, line.from + m.index! + m[0].length));
      }
    }
    return Decoration.set(ranges, true);
  };
  return StateField.define<DecorationSet>({ create: build, update: (v, tr) => tr.docChanged || tr.effects.some((e) => e.is(refreshLook)) ? build(tr.state) : v, provide: (f) => EditorView.decorations.from(f) });
}

/** A completion with a class of its own on its row (greyed, or the ＋ 新建 one). */
type Opt = Completion & { class?: string };

/** The line a line of [indent] is under (the nearest above indented less), and what that one is under; null at the top. */
function above(doc: EditorState["doc"], lineNo: number, indent: number): { text: string; line: number; indent: number } | null {
  for (let n = lineNo - 1; n >= 1; n--) {
    const text = stripComment(doc.line(n).text);
    if (!text.trim()) continue;
    const own = text.length - text.trimStart().length;
    if (own < indent) return { text: text.trim(), line: n, indent: own };
  }
  return null;
}
/** What follows these words (or a case's name) is a condition or a target. */
const LOOKS = /(?:^\s*(?:等|如果|点|拖|扫描|答题)|\s(?:直到|且|或|没)|^\s*(?:阶段|完成|结束|停)\s+\S+)\s+$/;

/** Completes by place: statement words at a line's start, areas after @, names of the library where a condition or target goes, snippets after 用, settings after 设置. */
function completer(names: () => ScriptNames) {
  return (context: CompletionContext) => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const list = (words: string[], type: string, from: number): { from: number; options: Completion[] } => ({ from, options: words.map((label) => ({ label, type })) });
    // Nothing in a comment.
    if (stripComment(before) !== before) return null;
    const lib = names().lib;
    const indent = before.length - before.trimStart().length;
    let m = /@([^\s@]*)$/.exec(before);
    if (m) return { from: context.pos - m[1].length, options: [...[...lib.areas.keys()].map((label) => ({ label, type: "constant" })),
      ...[...lib.elements.values()].map((e) => ({ label: e.name, detail: elementNote(e), type: "variable", boost: -10 }))] };
    m = /^\s*用\s+(\S*)$/.exec(before);
    if (m) return list(names().snippets, "function", context.pos - m[1].length);
    m = /^\s*去\s+(\S*)$/.exec(before);
    if (m) return list(names().pages, "constant", context.pos - m[1].length);
    m = /\{([^{}\s|]*)$/.exec(before);
    // In quotes: what a 收尾 may say of the flow; elsewhere the text is as written.
    if (m && inQuote(before, before.length)) return /^\s*收尾\s/.test(before) ? list(["战绩", "局", "胜", "败", "没认出", "轮", "连败", "下一层", "分钟", "阶段", "停因", "重做"], "constant", context.pos - m[1].length) : null;
    if (m) {
      const after = line.text.slice(context.pos - line.from);
      const closed = after.startsWith("}");
      const head = before.trim().split(/\s+/)[0] ?? "";
      const lead = before.slice(0, m.index).trimStart();
      const typed = m[1].toLowerCase();
      const from = context.pos - m[1].length;
      const options: Opt[] = (names().braces?.(head, after, lead) ?? [])
        .filter((f) => !typed || f.id.toLowerCase().includes(typed) || f.label.toLowerCase().includes(typed)).map((f) => ({
        label: f.id, type: "property", class: f.bad ? "cm-option-off" : undefined,
        detail: f.bad ? `${f.detail} · ${f.bad}` : f.needDefault ? `${f.detail} · 要默认值` : f.detail,
        apply: f.needDefault ? `${f.id}|${f.needDefault}${closed ? "" : "}"}` : closed ? f.id : `${f.id}}` }));
      // Last: a new setting made for this place (its type and unit from the line), written in when saved.
      const make = names().newConfig;
      if (make) {
        const unit = UNIT_AFTER.exec(after)?.[1] ?? "";
        options.push({ label: "＋ 新建配置项…", type: "text", class: "cm-option-new", detail: `数字${unit ? ` · ${unit}` : ""}`,
          apply: (_v, _c, a, b) => make({ kind: "brace", from: a, to: b, head, after, before: lead }) });
      }
      // Filtered here, so the new one stays last whatever is typed.
      return { from, options, filter: false };
    }
    m = /设置\.([^=!<>{}\s]+)\s*(?:!=|>=|<=|=|>|<)\s*(\S*)$/.exec(before);
    if (m) {
      const values = names().values?.(m[1]);
      return values ? { from: context.pos - m[2].length, options: [...values.map((v) => ({ label: v.word, detail: v.label !== v.word && `"${v.label}"` !== v.word ? v.label : undefined, type: "enum",
        // Between quotes already there: the closing one is written over.
        apply: (view: EditorView, _c: Completion, a: number, b: number) => { const to = v.word.endsWith("\"") && view.state.sliceDoc(b, b + 1) === "\"" ? b + 1 : b; view.dispatch({ changes: { from: a, to, insert: v.word }, selection: { anchor: a + v.word.length } }); } })),
        { label: "没有值", detail: "没设值时", type: "keyword" }], filter: !m[2].startsWith("\"") } : null;
    }
    m = /设置\.([^=!<>{}\s]*)$/.exec(before);
    if (m) {
      const typed = m[1].toLowerCase();
      const options: Opt[] = names().fields.filter((x) => !typed || x.toLowerCase().includes(typed)).map((label) => ({ label, type: "property" }));
      const make = names().newConfig;
      if (make && /^\s*如果\s+设置\.\S*$/.test(before)) options.push({ label: "＋ 新建开关 / 单选", type: "text", class: "cm-option-new", detail: "写出分支",
        apply: () => make({ kind: "branch", line: line.number }) });
      return { from: context.pos - m[1].length, options, filter: false };
    }
    m = /(标志|见过)\.(\S*)$/.exec(before);
    if (m) return m[1] === "见过" ? { from: context.pos - m[2].length, options: lib.interruptions.map((x) => ({ label: x.id, detail: x.name, type: "constant" })) }
      : list([...context.state.doc.toString().matchAll(/^\s*标志\s+(\S+)/gm)].map((x) => x[1]), "constant", context.pos - m[2].length);
    const over = above(context.state.doc, line.number, indent);
    const inCases = !!over && /^分情况(\s|$)/.test(over.text);
    // A condition or a target: pages (conditions only), then the library's elements.
    m = /(\S*)$/.exec(before)!;
    const lead = before.slice(0, before.length - m[1].length);
    if (!/["“]/.test(m[1]) && lead.trim() && (LOOKS.test(lead) || inCases && /^\s*\S+\s+$/.test(lead)) && (m[1] || context.explicit)) {
      const tap = /^\s*(点|拖|扫描|答题)\s+$/.test(lead);
      const fits = (e: LibElement) => /^\s*扫描/.test(lead) ? e.kind === "网格" : /^\s*答题/.test(lead) ? e.kind === "答题区" : tap ? !["网格", "答题区", "红点"].includes(e.kind) : !["列表", "网格", "答题区"].includes(e.kind);
      const typed = m[1], make = names().newElement;
      const fitting = ([
        ...(tap ? [] : [...names().condPages.map((label) => ({ label, detail: "页面", type: "constant" })), { label: "没", detail: "取反，后面空一格", type: "keyword" }, { label: "设置.", detail: "比较配置项", type: "keyword" }]),
        ...[...lib.elements.values()].filter(fits).map((e) => ({ label: e.name, detail: elementNote(e), type: "variable" }))] as Opt[])
        .filter((o) => !typed || o.label.toLowerCase().includes(typed.toLowerCase()));
      // Last, so Enter takes a name there is; alone (and so first) only when nothing fits.
      const fresh: Opt[] = make ? [{ label: "框一个新元素", type: "text", class: "cm-option-new", apply: (_v: EditorView, _c: Completion, a: number, b: number) => make(typed, a, b) }] : [];
      return { from: context.pos - typed.length, filter: false, options: [...fitting, ...fresh] };
    }
    m = /^\s*(\S*)$/.exec(before);
    if (m && (m[1] || context.explicit)) {
      const words: [string, string][] = over && /^流程(\s|$)/.test(over.text) ? FLOW_LINES : over && /^扫描(\s|$)/.test(over.text) ? [["有", "还有格子"], ["最后", "只剩一格"], ["无", "一格都没有"]]
        : inCases ? [["其他", "都不成立时，写在最后"]] : over && /^阶段(\s|$)/.test(over.text) ? [...STATEMENTS, ["超出", "连续认到太多次时"]] : STATEMENTS;
      return { from: context.pos - m[1].length, options: words.map(([label, info]) => ({ label, detail: info, type: "keyword" })) };
    }
    return null;
  };
}
const UNIT_AFTER = /^[^{}\s]*\}?\s*(秒|次停|次|局|轮|胜|分钟)/;

/**
 * The script editor: [value] edited in place, [onChange] on every edit, Ctrl/⌘+S calls [onSave]. [problems] (line,
 * reason) are drawn as wavy underlines on their lines. [names] feeds completion and is read when it is asked for.
 */
export function ScriptEditor({ value, onChange, onSave, problems, names, goTo, onJumped, onCursor, marks = [], failure = null, fail = null, element = () => null, setting = () => null, uses = () => 0, onFrame }: { value: string; onChange: (text: string) => void; onSave: () => void;
  problems: ScriptProblem[]; names: ScriptNames; goTo: { line: number; at: number } | null;
  marks?: LineMark[]; failure?: LineFailure | null; element?: (name: string) => ElementView | null; onJumped?: () => void;
  /** 失败行现场: what a click on the failed line's mark shows. */
  fail?: FailHost | null;
  /** What hovering a setting's name shows; null when there is no such setting. */
  setting?: (id: string) => SettingView | null;
  /** How many lines of this script name an element. */
  uses?: (name: string) => number;
  /** To the element editor; [lineText] is the line with HOLE where the name goes. */
  onFrame?: (line: number, lineText: string, name: string, isNew: boolean) => void;
  /** The line the cursor is on, as it moves. */
  onCursor?: (line: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // The popover: what is open, the spot closed (not opened again till the cursor leaves it), and a redraw on scroll.
  // [uid] names the panel for React: a new spot gets a fresh one (no state carried from the last @ or 图), the same spot
  // keeps it while its text moves.
  const [spot, setSpotState] = useState<(Spot & { uid: number }) | null>(null);
  const spotNow = useRef<(Spot & { uid: number }) | null>(null); spotNow.current = spot;
  const uid = useRef(0);
  const setSpot = (next: Spot | null, same = false) => {
    const open = spotNow.current;
    const keep = !!next && !!open && (same || open.key === next.key);
    const shown = next ? { ...next, uid: keep ? open!.uid : ++uid.current } : null;
    spotNow.current = shown; setSpotState(shown);
  };
  const dismissed = useRef<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [, setScrolled] = useState(0);
  const close = () => { const v = view.current; if (spotNow.current) dismissed.current = spotNow.current.key; setSpot(null); v?.focus(); };
  const closeRef = useRef(close); closeRef.current = close;
  // 失败行现场 goes with its trial: a new one started (重跑这一步) or none to show closes it, no empty frame left.
  useEffect(() => { if (!fail && spotNow.current?.kind === "fail") setSpot(null); }, [fail]); // eslint-disable-line react-hooks/exhaustive-deps
  const follow = (state: EditorState, moved: boolean, mapped: number | null) => {
    if (moved) setNotice(null);
    const pages = latest.current.names.condPages;
    const here = latest.current.names.spots ? spotAt(state, state.selection.main.head, pages) : null;
    // While an element's name is typed, the completions stay: its card opens when the cursor is put on it.
    const found = here?.kind === "element" && !moved ? null : here;
    const open = spotNow.current;
    if (found) {
      // A spot closed before stays closed, and the panel of another spot does not stay open over it.
      if (dismissed.current === found.key) { if (open && open.key !== found.key) setSpot(null); return; }
      if (open?.key !== found.key || !moved) { setSpot(found); if (view.current) closeCompletion(view.current); }
      return;
    }
    if (moved) dismissed.current = null;
    // Typed elsewhere: an open spot follows its text, or closes when it is gone (or another one now stands there).
    if (!open || mapped === null) return;
    // 失败行现场 stays open while typing elsewhere, following its line.
    if (open.kind === "fail") { setSpot({ ...open, anchor: mapped, line: state.doc.lineAt(mapped).number }, true); return; }
    const again = spotAt(state, mapped, pages);
    setSpot(again && again.kind === open.kind && again.anchor === mapped ? again : null, true);
  };
  // The line the cursor was put on: its 加一行 and 删 stand at its end.
  const [at, setAt] = useState<number | null>(null);
  const toFrame = (from: number, to: number, name: string, isNew: boolean) => {
    const v = view.current; if (!v) return;
    const line = v.state.doc.lineAt(from);
    onFrameNow.current?.(line.number, line.text.slice(0, from - line.from) + HOLE + line.text.slice(to - line.from), name, isNew);
  };
  const onFrameNow = useRef(onFrame); onFrameNow.current = onFrame;
  const followRef = useRef(follow); followRef.current = follow;
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ onChange, onSave, names, element, onCursor, setting, failure, fail });
  latest.current = { onChange, onSave, names: { ...names }, element, onCursor, setting, failure, fail };

  // ---- 配置项: in a task's own step, {x} are tags with their test values, a fixed number can become one, and `{` /
  // `设置.` offer a new one. The task and step are the page's (/dev/tasks/<task>/steps/<step>).
  const ctx = useContext(DevContext);
  const path = usePath();
  const route = match("/dev/tasks/:task/steps/:step", path) ?? match("/dev/tasks/:task", path);
  const cfgTask = ctx?.draft && route ? tasks(ctx.draft.body).find((t) => t.id === route.task) : undefined;
  const cfgStep = cfgTask ? cfgTask.steps.find((st) => st.id === route?.step) ?? cfgTask.steps[0] : undefined;
  const cfgOn = !!cfgStep && !str(cfgStep.use);
  const taskId = cfgTask?.id ?? "";
  const test = useTestValues(taskId);
  const ops = useFieldOps(taskId);
  const cfgBody = useMemo(() => ctx?.draft && cfgTask ? withEdits(ctx.draft.body, taskId, ctx.edits) : null, [ctx?.draft, ctx?.edits, taskId, !!cfgTask]); // eslint-disable-line react-hooks/exhaustive-deps
  const [newReq, setNewReq] = useState<NewRequest | null>(null);
  // A branch is written once its new setting is in the draft (it needs the options).
  const [pendingBranch, setPendingBranch] = useState<{ line: number; id: string } | null>(null);
  const [pop, setPop] = useState<{ kind: "test" | "rename"; id: string; pos: number } | null>(null);
  const [formId, setFormId] = useState<string | null>(null);
  const fieldOf = (id: string) => cfgTask?.fields.find((x) => String(x.id) === id);
  const cfg = useRef<CfgLook>(null!);
  const closePop = useRef(() => setPop(null));
  cfg.current = {
    on: cfgOn, field: fieldOf, value: (id) => test.values[id] as Json | undefined,
    uses: (id) => { const list = cfgBody ? fieldUses(cfgBody, taskId, id) : []; return { count: list.length, countText: usesCount(list), text: cfgBody ? usesText(cfgBody, taskId, list) : "" }; },
    act: (what, id, pos) => {
      const v = view.current; if (!v) return;
      if (what === "number") { const spot = numberAt(v.state, pos); if (spot) setNewReq({ kind: "number", spot }); return; }
      if (what === "form") { setFormId(id); return; }
      setPop({ kind: what, id, pos });
    },
  };
  if (onFrame) latest.current.names.newElement = (typed, from, to) => toFrame(from, to, typed, true);
  if (cfgOn) latest.current.names.newConfig = (req) => setNewReq(req);
  const cfgKey = cfgOn ? JSON.stringify([cfgTask?.fields, test.values]) : "";
  useEffect(() => { view.current?.dispatch({ effects: refreshCfg.of(null) }); }, [cfgKey]);

  useEffect(() => {
    if (!host.current) return;
    const created = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          runField, runGutter, lineNumbers(), highlightActiveLine(), history(), lintGutter(), elementHover(() => latest.current.element), settingHover(() => latest.current.setting, () => cfg.current), cfgField(() => cfg.current), sentenceField(() => latest.current.names.lib), EditorView.lineWrapping,
          indentUnit.of("  "), EditorState.tabSize.of(2),
          scriptLanguage, syntaxHighlighting(highlight),
          autocompletion({ override: [completer(() => latest.current.names)], optionClass: (c) => (c as Opt).class ?? "" }),
          keymap.of([{ key: "Mod-s", preventDefault: true, run: () => { latest.current.onSave(); return true; } }, indentWithTab, ...defaultKeymap, ...historyKeymap]),
          Prec.highest(keymap.of([{ key: "Escape", run: () => { if (!spotNow.current) return false; closeRef.current(); return true; } },
            // ⌥↵ on a fixed number: make it a 配置项.
            { key: "Alt-Enter", run: (v) => { if (!cfg.current.on) return false; const spot = numberAt(v.state, v.state.selection.main.head); if (!spot) return false; cfg.current.act("number", "", spot.from); return true; } },
            // ⌥↓ goes into the open panel (it opens without taking the keyboard, so moving through lines is not caught).
            { key: "Alt-ArrowDown", run: () => { const el = wrap.current?.querySelector<HTMLElement>("[data-panel] [role=listbox], [data-panel] [role=dialog][tabindex]"); if (!el) return false; el.focus(); return true; } }])),
          EditorView.contentAttributes.of({ "aria-label": "脚本", spellcheck: "false", autocapitalize: "off" }),
          EditorView.domEventHandlers({ mousedown: () => { dismissed.current = null; closePop.current(); return false; } }),
          EditorView.updateListener.of((update) => {
            if (update.selectionSet || update.docChanged) {
              const open = spotNow.current;
              followRef.current(update.state, update.selectionSet && !update.docChanged, open && update.docChanged ? update.changes.mapPos(open.anchor) : null);
            }
            if (update.geometryChanged || update.viewportChanged) setScrolled((n) => n + 1);
            if (update.docChanged) latest.current.onChange(update.state.doc.toString());
            if (update.selectionSet || update.docChanged) { const n = update.state.doc.lineAt(update.state.selection.main.head).number; latest.current.onCursor?.(n); setAt(update.state.selection.main.empty ? n : null); }
          }),
          EditorView.theme({
            "&": { height: "100%", minHeight: "320px", fontSize: "14px", background: "transparent" },
            ".cm-scroller": { fontFamily: "var(--font-body)", lineHeight: "26px" },
            ".cm-content": { "--rail": "13px", padding: "4px 0 120px", minWidth: "0" },
            ".cm-line": { padding: "6px 108px 6px 4px" },
            ".cm-gutters": { background: "transparent", border: "none", color: "var(--color-faint)", fontSize: "12px" },
            ".cm-lineNumbers .cm-gutterElement": { padding: "6px 6px 0 8px", minWidth: "28px" },
            ".cm-gutter-lint": { width: "14px" },
            ".cm-activeLine": { background: "var(--color-sunken)", borderRadius: "14px" },
            ".cm-activeLineGutter": { background: "transparent" },
            "&.cm-focused": { outline: "none" },
            ".cm-run-gutter": { width: "16px" },
            ".cm-run-dot": { display: "inline-block", width: "8px", height: "8px", borderRadius: "50%", margin: "15px 0 0 8px" },
            ".cm-run-ok": { background: "var(--color-ok)" },
            ".cm-run-bad": { background: "var(--color-danger)", cursor: "pointer", boxShadow: "0 0 0 3px var(--color-track)" },
            ".cm-run-failed": { background: "var(--color-sunken)", borderRadius: "14px" },
            ".cm-run-why": { margin: "2px 12px 8px 4px", padding: "8px 14px", borderRadius: "14px", background: "var(--color-sunken)", color: "var(--color-danger)", fontWeight: "500", whiteSpace: "pre-wrap", lineHeight: "20px" },
            // Each step in is a rail wide: two spaces, each spread to --rail.
            ".cm-rails": { letterSpacing: "calc(var(--rail) - 4px)", backgroundImage: "linear-gradient(90deg, transparent calc(var(--rail) - 2px), var(--color-line) calc(var(--rail) - 2px), var(--color-line) var(--rail), transparent var(--rail))", backgroundSize: "calc(var(--rail) * 2) 100%", padding: "9px 0" },
            ".cm-sign": { textIndent: "0", display: "inline-grid", placeItems: "center", width: "28px", height: "28px", marginRight: "10px", borderRadius: "50%", verticalAlign: "middle", background: "var(--color-sunken)", color: "var(--color-ink)" },
            ".cm-sign-1": { background: "var(--color-tint-1)", color: "var(--color-accent-1)" }, ".cm-sign-2": { background: "var(--color-tint-2)", color: "var(--color-accent-2)" },
            ".cm-sign-3": { background: "var(--color-tint-3)", color: "var(--color-accent-3)" }, ".cm-sign-4": { background: "var(--color-tint-4)", color: "var(--color-accent-4)" },
            ".cm-sign-5": { background: "var(--color-tint-5)", color: "var(--color-accent-5)" },
            ".cm-activeLine .cm-sign-0": { background: "var(--color-surface)" },
            ".cm-quoted, .cm-el": { padding: "3px 8px", borderRadius: "10px", background: "var(--color-sunken)", color: "var(--color-ink)" },
            ".cm-activeLine .cm-quoted": { background: "var(--color-surface)" },
            ".cm-quoted *, .cm-el *": { color: "inherit !important" },
            ".cm-el": { fontWeight: "500" },
            ".cm-el-1": { background: "var(--color-tint-1)" }, ".cm-el-4": { background: "var(--color-tint-4)" }, ".cm-el-5": { background: "var(--color-tint-5)" },
            ".cm-el-none": { background: "none", color: "var(--color-danger)", boxShadow: "inset 0 0 0 1.5px var(--color-danger)" },
            ".cm-template-tip": { display: "flex", gap: "12px", alignItems: "center", padding: "12px", maxWidth: "320px" },
            ".cm-template-tip img": { maxWidth: "96px", maxHeight: "72px", borderRadius: "10px", background: "#2A2522", imageRendering: "pixelated" },
            ".cm-template-tip div": { display: "flex", flexDirection: "column", fontSize: "13px" },
            ".cm-template-tip b": { fontWeight: "500" },
            ".cm-setting-tip": { display: "flex", flexDirection: "column", gap: "4px", padding: "14px 16px", color: "var(--color-ink)", maxWidth: "360px", fontSize: "13px", lineHeight: "20px", fontFamily: "var(--font-body)" },
            ".cm-setting-head": { display: "flex", gap: "8px", alignItems: "center" },
            ".cm-setting-head b": { fontSize: "15px", fontWeight: "500" },
            ".cm-setting-row": { display: "flex", gap: "8px" },
            ".cm-setting-row > :first-child": { flex: "none", width: "28px" },
            ".cm-setting-muted": { color: "var(--color-muted)" },
            ".cm-setting-link": { color: "var(--color-ink)", marginTop: "2px" },
            // Tooltips and the completion list in the page's colours: the light base theme's #f5f5f5 left dark mode's light text unreadable.
            // On a phone only the line with the tools keeps their room, and the rails draw in.
            "@media (max-width: 599px)": { ".cm-content": { "--rail": "5px" }, ".cm-line": { paddingRight: "12px" }, ".cm-line.cm-activeLine": { paddingRight: "108px" } },
            "& .cm-tooltip": { background: "var(--color-raised)", color: "var(--color-ink)", border: "0", borderRadius: "20px", boxShadow: "var(--shadow-lg)" },
            "& .cm-tooltip-lint": { padding: "6px", fontFamily: "var(--font-body)", fontSize: "13px" },
            "& .cm-diagnostic": { border: "0", padding: "6px 10px" },
            "& .cm-tooltip.cm-tooltip-autocomplete": { padding: "6px" },
            "& .cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-body)", maxHeight: "280px", minWidth: "min(300px, 80vw)" },
            "& .cm-tooltip-autocomplete ul li": { display: "flex", alignItems: "center", gap: "8px", minHeight: "40px", padding: "0 12px", borderRadius: "12px", color: "var(--color-ink)", fontSize: "14px" },
            "& .cm-tooltip-autocomplete ul li[aria-selected]": { background: "var(--color-primary-soft)", color: "var(--color-ink)" },
            "& .cm-completionIcon": { display: "none" },
            "& .cm-completionLabel": { flex: "1" },
            "& .cm-completionMatchedText": { textDecoration: "none", fontWeight: "500" },
            "& .cm-completionDetail": { color: "var(--color-muted)", fontStyle: "normal", fontSize: "13px" },
            "& .cm-option-off": { opacity: ".55" },
            "& .cm-option-new .cm-completionLabel": { fontWeight: "500", textDecoration: "underline", textUnderlineOffset: "3px", textDecorationColor: "var(--color-control)" },
            ".cm-cfg-tag": { borderRadius: "10px", padding: "3px 6px", background: "var(--color-tint-3)", color: "var(--color-ink)", fontWeight: "500" },
            ".cm-cfg-tag *": { background: "transparent !important", color: "inherit !important" },
            ".cm-cfg-unknown": { background: "none", boxShadow: "inset 0 0 0 1.5px var(--color-danger)", color: "var(--color-danger)" },
            ".cm-cfg-tail": { color: "var(--color-muted)", marginLeft: "14px", fontSize: "13px", userSelect: "none" },
            ".cm-cfg-num": { borderBottom: "2px dotted var(--color-control)" },
            ".cm-cfg-bulbs": { display: "inline-flex", alignItems: "center", gap: "4px", marginLeft: "8px", verticalAlign: "middle", userSelect: "none" },
            ".cm-cfg-bulb": { position: "relative", minHeight: "26px", padding: "0 10px", border: "0", borderRadius: "999px", background: "var(--color-surface)", color: "var(--color-ink)", font: "inherit", fontSize: "12px", lineHeight: "26px", cursor: "pointer" },
            ".cm-cfg-bulb::after, .cm-cfg-actions button::after": { content: "''", position: "absolute", left: "0", right: "0", top: "50%", height: "44px", transform: "translateY(-50%)" },
            ".cm-cfg-key": { fontSize: "12px", color: "var(--color-faint)" },
            ".cm-cfg-glyph": { width: "28px", height: "28px", borderRadius: "50%", background: "var(--color-tint-3)", color: "var(--color-accent-3)", display: "inline-grid", placeItems: "center", fontSize: "12px", fontWeight: "500", flex: "none" },
            ".cm-cfg-actions": { display: "flex", gap: "6px", marginTop: "8px", flexWrap: "wrap" },
            ".cm-cfg-actions button": { position: "relative", minHeight: "36px", padding: "0 14px", borderRadius: "999px", border: "0", background: "var(--color-sunken)", color: "var(--color-ink)", font: "inherit", fontSize: "13px", fontWeight: "500", cursor: "pointer" },
          }),
        ],
      }),
    });
    view.current = created;
    // 失败行现场: the failed line's red mark opens what the screen was there.
    gutterClicks.set(created, (n) => {
      // The marks move with the text while it is typed in: the click goes by the red mark at this line, not the number.
      if (!latest.current.fail || n > created.state.doc.lines) return false;
      const at = created.state.doc.line(n).from;
      let bad = false;
      created.state.field(runField).dots.between(at, at, (_f, _t, mark) => { if (mark instanceof Dot && mark.tone === "bad") bad = true; });
      if (!bad) return false;
      setSpot({ kind: "fail", key: "fail", line: n, anchor: at });
      return true;
    });
    const scrolled = () => setScrolled((n) => n + 1);
    created.scrollDOM.addEventListener("scroll", scrolled);
    return () => { created.scrollDOM.removeEventListener("scroll", scrolled); created.destroy(); view.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A value changed from outside (a save elsewhere, a reload, a 配置项 renamed or deleted) replaces the text when it
  // differs: only the part that changed, and out of the undo history, so ⌘Z never puts back an id the 配置项 no
  // longer has (undoing a rename is done on the 配置项); edits typed before it are still undone around it.
  useEffect(() => {
    const v = view.current; if (!v) return;
    const now = v.state.doc.toString();
    if (now === value) return;
    let head = 0;
    while (head < now.length && head < value.length && now[head] === value[head]) head++;
    let tail = 0;
    while (tail < now.length - head && tail < value.length - head && now[now.length - 1 - tail] === value[value.length - 1 - tail]) tail++;
    v.dispatch({ changes: { from: head, to: now.length - tail, insert: value.slice(head, value.length - tail) }, annotations: Transaction.addToHistory.of(false) });
  }, [value]);

  useEffect(() => {
    const v = view.current; if (!v) return;
    const doc = v.state.doc;
    const diagnostics: Diagnostic[] = problems.filter((p) => p.line >= 1 && p.line <= doc.lines).map((p) => {
      const line = doc.line(p.line);
      const severity = p.severity ?? "error";
      if (p.col !== undefined && p.len && p.col + p.len <= line.length) return { from: line.from + p.col, to: line.from + p.col + p.len, severity, message: p.reason };
      const start = line.from + (line.text.length - line.text.trimStart().length);
      return { from: start, to: Math.max(start + 1, line.to), severity, message: p.reason };
    });
    v.dispatch(setDiagnostics(v.state, diagnostics));
  }, [problems]);

  useEffect(() => { view.current?.dispatch({ effects: refreshLook.of(null) }); }, [names.lib]);
  useEffect(() => {
    const v = view.current; if (!v) return;
    v.dispatch({ effects: setRun.of({ marks, failure }) });
  }, [marks, failure]);

  useEffect(() => {
    const v = view.current; if (!v || !goTo || goTo.line < 1 || goTo.line > v.state.doc.lines) return;
    const line = v.state.doc.line(goTo.line);
    v.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true });
    v.focus();
    onJumped?.();
  }, [goTo]);

  /** Writes into the line the open spot is on (found again where it is now), then closes and goes back to the text. */
  const write = (make: (now: Spot) => { from: number; to: number; insert: string }[]) => {
    const v = view.current, open = spotNow.current; if (!v || !open) return;
    const now = spotAt(v.state, open.anchor, latest.current.names.condPages);
    if (now) {
      const list = make(now);
      const changes = v.state.changes(list);
      // The cursor after what was written, so typing goes on from there.
      const end = list.length ? changes.mapPos(Math.max(...list.map((c) => c.to)), 1) : v.state.selection.main.head;
      v.dispatch({ changes, selection: { anchor: end } });
    }
    dismissed.current = open.key; setSpot(null); v.focus();
  };
  /** Writes the new setting [id] where 新建配置项 was opened for [req] (a number or a `{` being completed). */
  const writeNew = (req: NewRequest, id: string) => {
    const v = view.current; if (!v) return;
    const doc = v.state.doc;
    if (req.kind === "number") {
      const at = req.spot;
      if (doc.sliceString(at.from, at.to) !== at.text) { setNotice("那一行变了，没替换"); v.focus(); return; }
      v.dispatch({ changes: { from: at.from, to: at.to, insert: `{${id}}` }, selection: { anchor: at.from + id.length + 2 } });
    } else if (req.kind === "brace") {
      if (req.from < 1 || doc.sliceString(req.from - 1, req.from) !== "{") { setNotice("那一行变了，没写进去"); v.focus(); return; }
      const closed = doc.sliceString(req.to, req.to + 1) === "}";
      v.dispatch({ changes: { from: req.from, to: req.to, insert: closed ? id : `${id}}` }, selection: { anchor: req.from + id.length + 1 } });
    }
    v.focus();
  };
  /** Line [n] (a `如果 设置.…` being written) becomes a 分情况 on the new setting: 开 / 关, or each option and 其他. */
  const writeBranch = (n: number, id: string, f: Obj) => {
    const v = view.current; if (!v) return;
    const line = n <= v.state.doc.lines ? v.state.doc.line(n) : null;
    const m = line ? /^(\s*)如果\s+设置\.\S*\s*$/.exec(line.text) : null;
    if (!line || !m) { setNotice("那一行变了，没写分支"); v.focus(); return; }
    // With lines under it already, they would be left hanging.
    const next = v.state.doc.sliceString(line.to).split("\n").slice(1).find((l) => stripComment(l).trim());
    if (next && (next.length - next.trimStart().length > m[1].length || next.trim() === "否则")) { setNotice("下面已有内容，没写分支"); v.focus(); return; }
    const out = branchLines(f, id).map((l) => m[1] + l);
    v.dispatch({ changes: { from: line.from, to: line.to, insert: out.join("\n") }, selection: { anchor: line.from + out.slice(0, 3).join("\n").length } });
    v.focus();
  };
  useEffect(() => {
    if (!pendingBranch) return;
    const f = fieldOf(pendingBranch.id); if (!f) return;
    writeBranch(pendingBranch.line, pendingBranch.id, f); setPendingBranch(null);
  }, [pendingBranch, cfgTask]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What 新建配置项 starts from for [req]: the type, range and default the place suggests (settingUse's slots). */
  const presetOf = (req: NewRequest): { preset: ConfigPreset; place: string; kinds?: ("number" | "switch" | "choice" | "multi" | "other")[] } => {
    if (req.kind === "number") {
      const at = req.spot;
      return { preset: { label: labelForRole(at.role), widget: "NUMBER", ...numberPreset(at.slot, at.n, at.unit === "次" && at.head === "反复" ? "轮" : at.unit === "次停" ? "次" : at.unit), recommended: at.n },
        place: `替换第 ${at.line} 行的 ${at.text}` };
    }
    if (req.kind === "brace") {
      const unit = (UNIT_AFTER.exec(req.after)?.[1] ?? "").replace("次停", "次");
      const slot = slotWhileTyping(req.head, req.after, req.before);
      const p = numberPreset(slot, null, unit);
      const n = view.current ? view.current.state.doc.lineAt(Math.min(req.from, view.current.state.doc.length)).number : 0;
      return { preset: { widget: "NUMBER", ...p, recommended: slot?.integer ? 3 : p.minimum }, place: `第 ${n} 行的 {…}`, kinds: ["number"] };
    }
    return { preset: { widget: "SWITCH" }, place: `第 ${req.line} 行 · 写出分支`, kinds: ["switch", "choice", "multi"] };
  };
  const popAt = (() => {
    const v = view.current, box = wrap.current;
    if (!pop || !v || !box) return null;
    const c = v.coordsAtPos(Math.min(pop.pos, v.state.doc.length)); if (!c) return null;
    const r = box.getBoundingClientRect();
    return { left: Math.max(8, Math.min(c.left - r.left, r.width - 308)), top: c.bottom - r.top + 6 };
  })();
  const popField = pop ? fieldOf(pop.id) : undefined;
  const placed = (() => {
    const v = view.current, box = wrap.current;
    if (!spot || !v || !box) return null;
    const c = v.coordsAtPos(Math.min(spot.anchor, v.state.doc.length)); if (!c) return null;
    const r = box.getBoundingClientRect();
    const width = spot.kind === "fail" ? 592 : 560;
    const tall = spot.kind === "fail" ? 600 : spot.kind === "text" ? 520 : spot.kind === "element" ? 260 : 420;
    const left = Math.max(8, Math.min(c.left - r.left, r.width - width - 8));
    const below = c.bottom - r.top + 12;
    // On the side with room, else the larger one, where it scrolls.
    const under = Math.min(r.height, window.innerHeight - r.top) - below - 8, over = c.top - r.top - 18;
    const above = under < tall && over > under;
    return { width, left, maxHeight: Math.max(220, above ? over : under), overflow: "auto", borderRadius: 24, boxShadow: "var(--shadow-lg)", ...(above ? { bottom: r.height - (c.top - r.top) + 12 } : { top: below }) };
  })();
  const tools = (() => {
    const v = view.current, box = wrap.current;
    if (at === null || !v || !box || at > v.state.doc.lines || pop) return null;
    const c = v.coordsAtPos(v.state.doc.line(at).from); if (!c) return null;
    const top = c.top - box.getBoundingClientRect().top - 4;
    return top < -8 || top > box.clientHeight - 24 ? null : top;
  })();
  /** A new line under the cursor's, as deep as it (a line deeper under 如果, 反复…), with the words it can start with offered. */
  const addLine = () => {
    const v = view.current; if (!v || at === null) return;
    const line = v.state.doc.line(at), text = line.text;
    const deep = /^\s*(如果|否则|分情况|反复|逐个|扫描|用完|流程|阶段)(\s|$)/.test(text) ? "  " : "";
    const insert = "\n" + " ".repeat(text.length - text.trimStart().length) + deep;
    v.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length }, scrollIntoView: true });
    v.focus(); startCompletion(v);
  };
  const dropLine = () => {
    const v = view.current; if (!v || at === null) return;
    const line = v.state.doc.line(at);
    const from = line.number > 1 && line.to === v.state.doc.length ? line.from - 1 : line.from;
    v.dispatch({ changes: { from, to: Math.min(v.state.doc.length, line.to + 1) } }); v.focus();
  };
  return <div ref={wrap} style={{ height: "100%", position: "relative" }}>
    <div ref={host} style={{ height: "100%" }} />
    {tools !== null && <div className={ps.lineTools} style={{ top: tools }} onMouseDown={(e) => e.preventDefault()}>
      <IconButton icon="plus" size={16} label="加一行" onClick={addLine} /><IconButton icon="trash" size={16} label="删这行" onClick={dropLine} /></div>}
    {notice && <div className={ps.notice} role="status">{notice}</div>}
    {spot && placed && <div key={spot.uid} className={ps.shell} style={placed} data-panel>
      {spot.kind === "text" && names.spots ? <TextPanel line={spot.line} text={spot.text} region={spot.region} whole={spot.whole} absent={spot.absent} host={names.spots} onClose={close}
            onReplace={(word) => write((now) => now.kind !== "text" ? [] : [{ from: now.textFrom, to: now.textTo, insert: word }])} />
        : spot.kind === "page" && names.spots ? <PagePanel key={spot.page} line={spot.line} page={spot.page} host={names.spots} onClose={close} />
        : spot.kind === "element" && names.spots ? <ElementPanel key={spot.name} line={spot.line} name={spot.name} view={element(spot.name)} uses={uses(spot.name)} host={names.spots} onClose={close}
            onFrame={onFrame ? (isNew) => toFrame(spot.anchor, spot.anchor + spot.name.length, spot.name, isNew) : undefined} />
        : spot.kind === "fail" && fail ? <FailPanel line={spot.line} host={fail} onClose={close} /> : null}
    </div>}
    {pop && popAt && popField && (pop.kind === "test"
      ? <TestPop style={popAt} f={popField} value={test.values[pop.id]} own={pop.id in test.own} set={(x) => test.set(pop.id, x)} onClose={() => { setPop(null); view.current?.focus(); }} />
      : <RenamePop style={popAt} f={popField} taken={(cfgTask?.fields ?? []).map((x) => String(x.id)).filter((x) => x !== pop.id)} count={cfg.current.uses(pop.id).count}
          onRename={(to) => ops.rename(pop.id, to)} onClose={() => { setPop(null); view.current?.focus(); }} />)}
    {newReq && cfgOn && (() => { const p = presetOf(newReq);
      return <NewConfigDialog taskId={taskId} stepId={cfgStep ? String(cfgStep.id) : undefined} preset={p.preset} place={p.place} kinds={p.kinds}
        onDone={(id) => { const req = newReq; setNewReq(null);
          if (!id) { view.current?.focus(); return; }
          if (req.kind === "branch") setPendingBranch({ line: req.line, id }); else writeNew(req, id); }} />; })()}
    {formId && cfgOn && <ConfigForm taskId={taskId} fieldId={formId} onClose={() => { setFormId(null); view.current?.focus(); }} />}
  </div>;
}

/** 改测试值 over the script: the setting's own control, 改回默认, 完成. */
function TestPop({ f, value, own, set, onClose, style }: { f: Obj; value: unknown; own: boolean; set: (v: unknown) => void; onClose: () => void; style: React.CSSProperties }) {
  const label = str(f.label) ?? String(f.id);
  const n = (x: unknown) => typeof x === "number" ? x : undefined;
  let control: React.ReactNode;
  if (isNumeric(f.widget)) control = <Stepper label={`${label} 测试值`} value={n(value)} min={n(f.minimum)} max={n(f.maximum)} step={n(f.step) && n(f.step)! > 0 ? n(f.step) : 1} unit={str(f.unit)} onChange={(x) => set(x)} />;
  else if (f.widget === "SWITCH") control = <Switch label={`${label} 测试值`} checked={value === true} onChange={(on) => set(on)} />;
  else if (f.widget === "SINGLE_CHOICE") control = <select className={k.select} aria-label={`${label} 测试值`} value={JSON.stringify(value ?? null)} onChange={(e) => set(JSON.parse(e.target.value))}>
    {value === undefined || value === null ? <option value="null">—</option> : null}
    {objs(f.options).map((o) => <option key={String(o.value)} value={JSON.stringify(o.value)}>{str(o.label) ?? String(o.value)}</option>)}</select>;
  else if (f.widget === "MULTI_CHOICE") { const cur = Array.isArray(value) ? value : [];
    control = <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{objs(f.options).map((o) => { const on = cur.includes(o.value);
      return <button key={String(o.value)} type="button" aria-pressed={on} className={k.seg} style={{ flex: "none", padding: "4px 10px", border: "1px solid var(--color-line)" }}
        onClick={() => set(on ? cur.filter((x) => x !== o.value) : [...cur, o.value])}>{str(o.label) ?? String(o.value)}</button>; })}</div>; }
  else control = <input className={join(k.input, k.fill)} aria-label={`${label} 测试值`} value={typeof value === "string" ? value : ""} onChange={(e) => set(e.target.value)} />;
  return <div className={k.pop} style={style} role="dialog" aria-label={`${label} 的测试值`} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } }}>
    <div className={k.popHead}><b>{label}</b><code>{String(f.id)}</code><span className={k.grow} /><span className={k.hint}>测试值 · 只给试跑</span></div>
    <div className={k.fv}>{control}</div>
    <div className={k.buttons}>{own && <button type="button" className={k.link} style={{ marginRight: "auto" }} onClick={() => set(undefined)}>改回默认 {valueText(f, fallbackValue(f))}</button>}
      <button type="button" className={join(w2.btn, w2.sm)} onClick={onClose}>完成</button></div>
  </div>;
}

/** 全部改名 over the script: the new id, and every line reading the old one changes with it. */
function RenamePop({ f, taken, count, onRename, onClose, style }: { f: Obj; taken: string[]; count: number; onRename: (to: string) => Promise<string | null>; onClose: () => void; style: React.CSSProperties }) {
  const from = String(f.id);
  const [to, setTo] = useState(from);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (to === from) { onClose(); return; }
    const why = idProblem(to, taken); if (why) { setProblem(why); return; }
    setBusy(true); const result = await onRename(to); setBusy(false);
    if (result) setProblem(result); else onClose();
  };
  return <form className={k.pop} style={style} aria-label={`${str(f.label) ?? from} 改名`} onSubmit={(e) => { e.preventDefault(); void go(); }}
    onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } }}>
    <div className={k.popHead}><b>全部改名</b><code>{from}</code></div>
    <input autoFocus className={join(k.input, k.mono)} aria-label="新编号" value={to} spellCheck={false} onChange={(e) => { setTo(e.target.value.trim()); setProblem(null); }} />
    <span className={problem ? k.problem : k.hint}>{problem ?? `本任务里读它的 ${count} 处一起改；账号里已存的配置按旧编号存，会对不上`}</span>
    <div className={k.buttons}><button type="button" className={join(w2.btn, w2.sm)} onClick={onClose}>取消</button>
      <button type="submit" className={join(w2.btn, w2.sm, w2.primary)} disabled={busy}>{busy ? "改名中…" : "改名"}</button></div>
  </form>;
}
