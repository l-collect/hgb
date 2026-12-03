/**
 * 画板's reading of a task script: each line a statement (its word, line number and the lines indented under it), the
 * way the engine's compiler reads it (language v3, TaskScript.kt: indentation makes the tree, `#` starts a comment outside
 * quotes, `否则` belongs to the 如果 right above it and `用完` to the 反复). The script text stays the only data: every edit here is a
 * change to a few lines of the text, and every line not touched is kept exactly as it was.
 */
import { stripComment } from "../settingUse";

export type Kind =
  | "go" | "wait" | "pause" | "launch" | "restart"
  | "tap" | "drag" | "scan" | "quiz" | "reset" | "flag" | "record"
  | "if" | "cases"
  | "repeat" | "each" | "exit"
  | "use" | "result" | "stop" | "report"
  /** 流程, the lines right under it (入口, 阶段, 完成, 结束, 停, 输了, 跳过, 善后, 标志, 收尾), and a 阶段's 超出. */
  | "flow" | "clause" | "overflow"
  /** A line of a 分情况 / 扫描 block: a case, or a label (有 / 最后 / 无). */
  | "case"
  /** 否则 under the 如果 right above it, or 用完 under the 反复. */
  | "else"
  /** A line this reading does not know: shown as it is, edited in the script. */
  | "raw";

/** What a node is for: its colour on the board (走到哪 · 操作 · 判断 · 反复 · 复用与收尾). */
export type Group = "run" | "act" | "if" | "loop" | "end" | "raw";

const WORDS: Record<string, Kind> = {
  去: "go", 等: "wait", 启动游戏: "launch", 重启游戏: "restart",
  点: "tap", 拖: "drag", 扫描: "scan", 答题: "quiz", 清零: "reset", 设标志: "flag", 记: "record",
  如果: "if", 分情况: "cases", 反复: "repeat", 逐个: "each", 跳出: "exit",
  用: "use", 结果: "result", 停下: "stop", 上报: "report", 流程: "flow",
};
/** The lines a 流程 holds, with whether each has statements under it ("may": it can do without). */
export const CLAUSES: Record<string, "yes" | "may" | "no"> = {
  入口: "yes", 阶段: "yes", 善后: "yes", 跳过: "yes", 结束: "may", 停: "may", 完成: "no", 输了: "no", 标志: "no", 收尾: "no",
};
export const GROUP: Record<Kind, Group> = {
  go: "run", wait: "run", pause: "run", launch: "run", restart: "run",
  tap: "act", drag: "act", scan: "if", quiz: "act", reset: "act", flag: "act", record: "act",
  if: "if", cases: "if", repeat: "loop", each: "loop", exit: "end",
  use: "end", result: "end", stop: "end", report: "end", flow: "loop", clause: "if", overflow: "if", case: "if", else: "if", raw: "raw",
};
/** Statements whose indented lines are statements again. */
export const BLOCKS = new Set<Kind>(["if", "repeat", "each", "clause", "overflow"]);
/** Statements whose indented lines are cases (each with statements under it). */
export const CASES = new Set<Kind>(["cases", "scan"]);
/** The word of the second way written right after a block, by the block's kind. */
export const ELSE_WORD: Partial<Record<Kind, string>> = { if: "否则", repeat: "用完" };
export const LOOPS = new Set<Kind>(["repeat", "each"]);
export const BRANCHES = new Set<Kind>(["if", ...CASES]);
/** A pause (`等 2秒`, `等 {x}秒`) rather than a wait for the screen, as the engine tells them apart. */
export function isPause(code: string): boolean {
  const rest = tokens(code).slice(1);
  return rest.length > 0 && rest.every((t) => !t.quoted && t.at === null && t.text !== "最多") && rest.map((t) => t.text).join("").endsWith("秒");
}

export interface Stmt {
  /** `L<line>`: the engine's action ids start the same way, so a trial's place finds the node. */
  id: string;
  /** 1-based. */
  line: number;
  indent: number;
  /** The statement word (for a case: its name or value). */
  word: string;
  kind: Kind;
  /** The line without its indentation and comment. */
  text: string;
  children: Stmt[];
  /** The 否则 of a 如果, or the 用完 of a 反复, when written. */
  else?: Stmt;
  /** The last line of this statement with everything under it (its 否则 / 用完 too). */
  end: number;
  parent: Stmt | null;
}

export interface Doc {
  text: string;
  lines: string[];
  roots: Stmt[];
  /** Why the lines do not make a tree (indentation, tabs), with where; nothing can be drawn then. */
  error: { line: number; reason: string } | null;
  /** Every statement (cases and 否则 too) by its line. */
  byLine: Map<number, Stmt>;
}

/** The statement word of a line's text: up to the first space or `@` (a quoted start has none). */
export function wordOf(text: string): string {
  if (text.startsWith("\"") || text.startsWith("“")) return "";
  return /^[^\s@]+/.exec(text)?.[0] ?? "";
}
const indentOf = (s: string) => s.length - s.trimStart().length;

/** Reads [text] into statements. Never throws: lines that do not make a tree are said in [Doc.error]. */
export function read(text: string): Doc {
  const lines = text.split("\n");
  const byLine = new Map<number, Stmt>();
  type Raw = { line: number; indent: number; text: string; kids: Raw[] };
  const roots: Raw[] = []; const stack: Raw[] = [];
  let error: Doc["error"] = null;
  for (let i = 0; i < lines.length && !error; i++) {
    const code = stripComment(lines[i].replace(/\r$/, "")).trimEnd();
    if (!code.trim()) continue;
    const indent = indentOf(code);
    if (code.slice(0, indent).includes("\t")) { error = { line: i + 1, reason: "请用空格缩进，不要用 Tab" }; break; }
    const node: Raw = { line: i + 1, indent, text: code.trim(), kids: [] };
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (!stack.length) {
      if (roots.length && indent !== roots[0].indent) { error = { line: i + 1, reason: "缩进对不齐" }; break; }
      roots.push(node);
    } else {
      const siblings = stack[stack.length - 1].kids;
      if (siblings.length && siblings[0].indent !== indent) { error = { line: i + 1, reason: "缩进和上面同一层的行对不齐" }; break; }
      siblings.push(node);
    }
    stack.push(node);
  }
  if (error) return { text, lines, roots: [], error, byLine };

  const make = (r: Raw, parent: Stmt | null, asCase: boolean): Stmt => {
    const word = asCase ? (/^("[^"]*"|“[^”]*”|[^\s@]+)/.exec(r.text)?.[0] ?? r.text).replace(/[:：]$/, "") : wordOf(r.text);
    let kind: Kind = asCase ? "case" : WORDS[word] ?? "raw";
    // Under a 流程: its own lines, and 用 of a phase snippet. At the top of a phase snippet: 阶段 lines.
    if (!asCase && parent?.kind === "flow") kind = word in CLAUSES ? "clause" : word === "用" ? "use" : "raw";
    else if (!asCase && !parent && word === "阶段") kind = "clause";
    else if (!asCase && parent?.kind === "clause" && parent.word === "阶段" && r.text === "超出") kind = "overflow";
    if (kind === "wait" && isPause(r.text)) kind = "pause";
    // A statement that may not have lines under it, with some, is shown as it is.
    if (!asCase && kind !== "raw" && r.kids.length && (!BLOCKS.has(kind) || kind === "clause" && CLAUSES[word] === "no") && !CASES.has(kind) && kind !== "flow") kind = "raw";
    const s: Stmt = { id: `L${r.line}`, line: r.line, indent: r.indent, word, kind, text: r.text, children: [], end: r.line, parent };
    byLine.set(r.line, s);
    if (kind === "raw") s.children = r.kids.map((k) => rawTree(k, s));
    else if (CASES.has(kind)) s.children = r.kids.map((k) => make(k, s, true));
    else s.children = list(r.kids, s);
    return s;
  };
  const rawTree = (r: Raw, parent: Stmt): Stmt => {
    const s: Stmt = { id: `L${r.line}`, line: r.line, indent: r.indent, word: wordOf(r.text), kind: "raw", text: r.text, children: [], end: r.line, parent };
    byLine.set(r.line, s);
    s.children = r.kids.map((k) => rawTree(k, s));
    return s;
  };
  /** Sibling lines: 否则 joins the 如果 above it, 用完 the 反复. */
  const list = (rs: Raw[], parent: Stmt | null): Stmt[] => {
    const out: Stmt[] = [];
    for (const r of rs) {
      const prev = out[out.length - 1];
      if (prev && ELSE_WORD[prev.kind] === r.text && !prev.else) {
        const e: Stmt = { id: `L${r.line}`, line: r.line, indent: r.indent, word: r.text, kind: "else", text: r.text, children: [], end: r.line, parent: prev };
        byLine.set(r.line, e);
        e.children = list(r.kids, e);
        prev.else = e;
        continue;
      }
      out.push(make(r, parent, false));
    }
    return out;
  };
  const top = list(roots, null);
  const ends = (s: Stmt): number => {
    let end = s.line;
    for (const c of s.children) end = Math.max(end, ends(c));
    if (s.else) end = Math.max(end, ends(s.else));
    s.end = end; return end;
  };
  top.forEach(ends);
  return { text, lines, roots: top, error: null, byLine };
}

/** The statement lines in the order the tree holds them (a statement, what is under it, its 否则). */
export function walkOrder(doc: Doc): number[] {
  const out: number[] = [];
  const go = (s: Stmt) => { out.push(s.line); s.children.forEach(go); if (s.else) go(s.else); };
  doc.roots.forEach(go);
  return out;
}

/**
 * The text back from the tree: each statement's line where the tree puts it, and the lines that are no statement
 * (blank, comments) kept in their places. Unchanged, it is the text read, character for character.
 */
export function write(doc: Doc): string {
  if (doc.error) return doc.text;
  const out: string[] = []; let next = 1;
  const isStmt = new Set(doc.byLine.keys());
  for (const n of walkOrder(doc)) {
    for (; next < n; next++) if (!isStmt.has(next)) out.push(doc.lines[next - 1]);
    out.push(doc.lines[n - 1]); next = Math.max(next, n + 1);
  }
  for (; next <= doc.lines.length; next++) if (!isStmt.has(next)) out.push(doc.lines[next - 1]);
  return out.join("\n");
}

/** Every statement, depth first (cases and 否则 included). */
export function allStmts(doc: Doc): Stmt[] {
  const out: Stmt[] = [];
  const go = (s: Stmt) => { out.push(s); s.children.forEach(go); if (s.else) go(s.else); };
  doc.roots.forEach(go);
  return out;
}
/** The innermost statement a line belongs to (the line itself when it is one). */
export function stmtAt(doc: Doc, line: number): Stmt | null {
  let best: Stmt | null = null;
  for (const s of allStmts(doc)) if (s.line <= line && s.end >= line && (!best || s.line >= best.line)) best = s;
  return best;
}

// ---- A line split into its parts, and its words with where they are

/** [raw] = indent + code + tail (spaces and the comment after the statement). */
export function splitLine(raw: string): { indent: string; code: string; tail: string } {
  const stripped = stripComment(raw);
  const code = stripped.trimEnd();
  const indent = code.slice(0, indentOf(code));
  return { indent, code: code.slice(indent.length), tail: raw.slice(code.length) };
}

export interface Tok { text: string; quoted: boolean; at: string | null; from: number; to: number; atFrom: number; atTo: number }
/** The engine's tokens of a statement's code (offsets into it): words and quoted texts, each with its `@region`. */
export function tokens(code: string): Tok[] {
  const out: Tok[] = []; let i = 0;
  const at = (): [string | null, number, number] => {
    if (i < code.length && code[i] === "@") { const start = ++i; while (i < code.length && !/\s/.test(code[i])) i++; return [code.slice(start, i) || null, start, i]; }
    return [null, i, i];
  };
  while (i < code.length) {
    const c = code[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "\"" || c === "“") {
      const close = c === "\"" ? "\"" : "”";
      const from = i; let end = code.indexOf(close, i + 1); if (end < 0) end = code.length;
      const value = code.slice(i + 1, end); i = Math.min(code.length, end + 1);
      const [a, af, at2] = at();
      out.push({ text: value, quoted: true, at: a, from, to: a ? at2 : i, atFrom: af, atTo: at2 });
    } else {
      const from = i;
      while (i < code.length && !/\s/.test(code[i]) && code[i] !== "@") i++;
      const word = code.slice(from, i);
      const [a, af, at2] = at();
      out.push({ text: word, quoted: false, at: a, from, to: a !== null ? at2 : i, atFrom: af, atTo: at2 });
    }
  }
  return out;
}

/** A line with its code replaced, its indentation and comment kept. */
export function withCode(raw: string, code: string): string {
  const p = splitLine(raw);
  return p.indent + code + p.tail;
}

// ---- Numbers: 最多 N秒 / 最多 N 次, and a 流程's 最多 N 局, 最长 N分钟, 连败 N 次停, 无进展 N 轮

export interface Limit { value: string; unit: string; from: number; to: number; valueFrom: number; valueTo: number; spaced: boolean }
const NUMBER = /^([0-9]+(?:\.[0-9]+)?|\{[^{}]*\})$/;
/** Every `[word] N unit` of [code], the number and its unit put together from the words as the engine does (`{x | 3} 次`). */
export function numbersAfter(code: string, word: string, units: string[]): Limit[] {
  const toks = tokens(code); const out: Limit[] = [];
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].quoted || toks[i].at !== null || toks[i].text !== word) continue;
    let joined = "";
    for (let j = i + 1; j < toks.length && !toks[j].quoted && toks[j].at === null; j++) {
      joined += toks[j].text;
      const unit = units.find((u) => joined.endsWith(u));
      if (!unit) continue;
      const value = joined.slice(0, -unit.length);
      if (NUMBER.test(value)) {
        const spaced = toks[j].text === unit;
        const valueTo = spaced ? toks[j - 1].to : toks[j].to - unit.length;
        out.push({ value: code.slice(toks[i + 1].from, valueTo), unit, from: toks[i].from, to: toks[j].to, valueFrom: toks[i + 1].from, valueTo, spaced });
      }
      break;
    }
  }
  return out;
}
/** Every `最多 …` of [code]. */
export const limits = (code: string): Limit[] => numbersAfter(code, "最多", ["秒", "次", "局", "轮", "胜"]);
export const limitOf = (code: string, unit: string) => limits(code).find((l) => l.unit === unit) ?? null;
/** [code] with the number [l] set to [value], or taken away with its word (null). */
export function setNumber(code: string, l: Limit, value: string | null): string {
  return value === null ? code.slice(0, l.from).replace(/\s+$/, "") + code.slice(l.to) : code.slice(0, l.valueFrom) + value + code.slice(l.valueTo);
}
/** [code] with its `最多 …unit` set to [value] (added when missing: before 直到, else at the end), or taken away (null). */
export function setLimit(code: string, unit: string, value: string | null): string {
  const l = limitOf(code, unit);
  if (l) {
    const next = setNumber(code, l, value);
    // `计 名` counts for 最多 N 次: without it, it goes too.
    if (value !== null || unit !== "次") return next;
    const toks = tokens(next); const i = toks.findIndex((t) => !t.quoted && t.text === "计");
    return i < 0 ? next : next.slice(0, toks[i].from).replace(/\s+$/, "") + next.slice(toks[i + 1]?.to ?? toks[i].to);
  }
  if (value === null) return code;
  const add = `最多 ${value}${unit === "秒" ? "" : " "}${unit}`;
  const until = tokens(code).find((t) => !t.quoted && t.at === null && t.text === "直到");
  return until ? `${code.slice(0, until.from)}${add} ${code.slice(until.from)}` : `${code} ${add}`;
}

// ---- Conditions and targets: names of the UI library, or `"文字"@区域名`

/** Where a statement's condition ends: at its limits and options. */
const COND_END = new Set(["最多", "看刚才"]);
const PHASE_END = new Set(["可停", "最多", "记", "轮末", "类"]);
export interface Span { value: string; from: number; to: number }
/**
 * The condition of [s]'s line as written: after 等 / 如果, after a case's or a 流程 line's name, after 直到 in a 反复. Null
 * where the line has none (`其他`, 入口, a 反复 without 直到).
 */
export function condOf(s: Pick<Stmt, "kind" | "word">, code: string): Span | null {
  const toks = tokens(code);
  const plain = (t: Tok | undefined, w: Set<string>) => !!t && !t.quoted && t.at === null && w.has(t.text);
  let from = 1, end = toks.length;
  if (s.kind === "repeat") { const i = toks.findIndex((t) => plain(t, new Set(["直到"]))); if (i < 0) return null; from = i + 1; }
  else if (s.kind === "clause") {
    if (!["阶段", "完成", "结束", "停"].includes(s.word)) return null;
    from = 2;
    if (s.word === "阶段") { const i = toks.findIndex((t, k) => k >= 2 && plain(t, PHASE_END)); if (i >= 0) end = i; }
    else if (s.word !== "完成" && toks.at(-1)?.quoted && toks.at(-1)!.at === null) end = toks.length - 1;
  } else if (s.kind === "wait" || s.kind === "if") { const i = toks.findIndex((t) => plain(t, COND_END)); if (i >= 0) end = i; }
  else if (s.kind !== "case") return null;
  // A limit may be written first (`等 最多 8秒 页.a`): the condition is what follows it.
  if (from === end && plain(toks[from], new Set(["最多"]))) {
    while (plain(toks[from], new Set(["最多"]))) { const l = limits(code).find((x) => x.from === toks[from].from); if (!l) return null; from = toks.findIndex((t) => t.from >= l.to); if (from < 0) return null; }
    const next = toks.findIndex((t, k) => k >= from && plain(t, s.kind === "clause" ? PHASE_END : COND_END));
    end = next < 0 ? toks.length : next;
  }
  if (from >= end) return null;
  const a = toks[from].from, b = toks[end - 1].to;
  return { value: code.slice(a, b), from: a, to: b };
}
/** A condition of one thing, taken apart: `[没] 名字` or `[没] "文字"@区域 [整段]`; null for more than one, settings and counters. */
export interface OneCond { not: boolean; name: string | null; text: string | null; at: string | null; whole: boolean }
export function oneCond(cond: string): OneCond | null {
  const toks = tokens(cond);
  const not = !!toks[0] && !toks[0].quoted && toks[0].text === "没";
  const rest = not ? toks.slice(1) : toks;
  const whole = rest.length === 2 && rest[0].quoted && !rest[1].quoted && rest[1].text === "整段";
  if (!rest.length || rest.length > 1 && !whole) return null;
  const t = rest[0];
  if (t.quoted) return t.at === null ? null : { not, name: null, text: t.text, at: t.at, whole };
  if (t.at !== null || /^(设置|计|标志|见过)\./.test(t.text)) return null;
  return { not, name: t.text, text: null, at: null, whole: false };
}
export const writeCond = (x: OneCond) => `${x.not ? "没 " : ""}${x.name ?? `${quote(x.text ?? "")}@${x.at ?? ""}${x.whole ? " 整段" : ""}`}`;
/** What a 点 / 拖 line is aimed at: `页面.元素`, `页面.列表 里的 "文字"`, `页面.列表 第 N 项`, `"文字"@区域`, `命中格`. */
export function targetOf(code: string): (Span & { one: OneCond | null }) | null {
  const toks = tokens(code); const t = toks[1];
  if (!t) return null;
  let last = t;
  if (toks[2] && !toks[2].quoted && toks[2].text === "里的" && toks[3]) last = toks[3];
  else if (toks[2] && /^第\d+项$/.test(toks[2].text)) last = toks[2];
  else if (toks[2]?.text.startsWith("第")) last = toks.slice(2, 5).find((x) => x.text.endsWith("项")) ?? t;
  const value = code.slice(t.from, last.to);
  return { value, from: t.from, to: last.to, one: last === t && t.text !== "命中格" ? oneCond(value) : null };
}
export const putSpan = (code: string, at: { from: number; to: number }, value: string) => code.slice(0, at.from) + value + code.slice(at.to);
/** Text in quotes, with the marks that do not end it: what holds a `"` goes in “…” when it can. */
export const quote = (text: string) => { const x = text.replace(/[\r\n]+/g, " "); return !x.includes("\"") ? `"${x}"` : !x.includes("”") ? `“${x}”` : `"${x.replace(/"/g, "")}"`; };

/** The first `@…` of [code] (where to look). */
export function regionOf(code: string): Span | null {
  const t = tokens(code).find((x) => x.at !== null);
  return t ? { value: t.at!, from: t.atFrom, to: t.atTo } : null;
}
export function setRegion(code: string, value: string): string {
  const r = regionOf(code);
  return r ? putSpan(code, r, value) : code;
}
/** The first quoted text that stands alone (结果, 停下, 收尾, the reason of 结束 and 停), else the first one. */
export function quotedOf(code: string): (Span & { close: string }) | null {
  const toks = tokens(code);
  const t = toks.find((x) => x.quoted && x.at === null) ?? toks.find((x) => x.quoted);
  return t ? { value: t.text, from: t.from + 1, to: t.from + 1 + t.text.length, close: code[t.from] === "“" ? "”" : "\"" } : null;
}
/** Only the mark that ends the text is left out of [value]: “” inside "…" are text. */
export function setQuoted(code: string, value: string): string {
  const q = quotedOf(code);
  return q ? putSpan(code, q, value.split(q.close).join("").replace(/[\r\n]+/g, " ")) : code;
}
/** The word right after the statement word (去 页面 / 用 片段 / 清零 名 / 阶段 名). */
export function argOf(code: string): Span | null {
  const t = tokens(code)[1];
  return t ? { value: t.text, from: t.from + (t.quoted ? 1 : 0), to: t.from + (t.quoted ? 1 : 0) + t.text.length } : null;
}
export function setArg(code: string, value: string): string {
  const a = argOf(code);
  return a ? putSpan(code, a, value) : `${code} ${value}`;
}
/** `等 2秒`: the seconds as written (a number or `{x}`). */
export function secondsOf(code: string): Span | null {
  const m = /^(等\s+)(.+?)(\s*秒)\s*$/.exec(code);
  return m ? { value: m[2], from: m[1].length, to: m[1].length + m[2].length } : null;
}
export function setSeconds(code: string, value: string): string {
  const s = secondsOf(code);
  return s ? putSpan(code, s, value) : `等 ${value}秒`;
}
/** The one setting a 分情况 is told apart by (`名 设置.x = 值` on every line that has a condition); null when it looks at the screen. */
export function settingOfCases(s: Stmt): string | null {
  if (s.kind !== "cases") return null;
  const conds = s.children.map((k) => condOf(k, k.text)).filter((x): x is Span => !!x);
  const fields = conds.map((x) => /^(?:没\s+)?设置\.([^=!<>\s]+)/.exec(x.value)?.[1]);
  return fields.length && fields.every((f) => f && f === fields[0]) ? fields[0]! : null;
}

// ---- Edits: a few lines of the text changed, the rest kept

/** The lines of [text] from [from] to [to] (1-based, inclusive) replaced by [put]. */
export function splice(text: string, from: number, to: number, put: string[]): string {
  // A text whose every line ends in \r\n keeps doing so: new lines get the same ending.
  const crlf = text.includes("\r\n") && text.split("\n").length - 1 === text.split("\r\n").length - 1;
  const lines = crlf ? text.split("\r\n") : text.split("\n");
  lines.splice(from - 1, Math.max(0, to - from + 1), ...put.map((l) => crlf ? l.replace(/\r$/, "") : l));
  return lines.join(crlf ? "\r\n" : "\n");
}
/** Line [n] of [text] with its code replaced (indentation and comment kept). */
export function setCode(text: string, n: number, code: string): string {
  const lines = text.split("\n");
  if (n < 1 || n > lines.length) return text;
  lines[n - 1] = withCode(lines[n - 1], code);
  return lines.join("\n");
}

/**
 * Where a new statement goes. after: right after line [line] and all under it, at that line's own indentation (after a
 * case: one more case). first: first under [parent] (a block, a case, or with "else" its 否则 / 用完, written when missing).
 * top: first of the script.
 */
export type Place =
  | { kind: "after"; line: number }
  | { kind: "first"; parent: number | null; branch: "children" | "else" }
  | { kind: "top" };

/** The indentation one level in from [s], as the script already writes it (two spaces when nothing says). */
function innerIndent(doc: Doc, s: Stmt): number {
  const kid = s.children[0] ?? s.else?.children[0];
  if (kid) return kid.indent;
  const any = allStmts(doc).find((x) => x.parent && x.indent > x.parent.indent);
  return s.indent + (any ? any.indent - any.parent!.indent : 2);
}
/** Whether a line [code] may stand right under [parent] (null: the top), as the engine reads the tree. */
export function fits(doc: Doc, parent: Stmt | null, code: string): boolean {
  const word = wordOf(code);
  // A 流程 is the whole step: only lines that record before it, only 结果 after it.
  if (!parent && doc.roots.some((r) => r.kind === "flow")) return ["结果", "清零", "上报"].includes(word);
  if (parent?.kind === "flow") return word in CLAUSES || word === "用";
  if (!parent && doc.roots.length && doc.roots.every((r) => r.kind === "clause")) return word === "阶段";
  if (word in CLAUSES || word === "流程") return !parent && (word === "流程" || !doc.roots.length && word === "阶段");
  if (code === "超出") return parent?.kind === "clause" && parent.word === "阶段";
  if (word === "否则" || word === "用完") return false;
  return !parent || parent.kind === "case" || parent.kind === "else" || parent.kind === "clause" && CLAUSES[parent.word] !== "no" || BLOCKS.has(parent.kind) && parent.kind !== "clause";
}
/** What holds the lines a [place] puts a statement among: undefined when there is no such place. */
export function holderOf(doc: Doc, place: Place): Stmt | null | undefined {
  if (place.kind === "top" || place.kind === "first" && place.parent === null) return null;
  if (place.kind === "after") { const s = doc.byLine.get(place.line); return s ? s.kind === "else" ? s : s.parent : undefined; }
  return doc.byLine.get(place.parent!);
}

const pad = (n: number) => " ".repeat(n);
const isComment = (l: string) => /^\s*#/.test(l);
/**
 * [block] put at indentation [indent]: its statement lines keep their indentation relative to the first statement;
 * a comment written less indented than that (or with a tab) goes at [indent] itself.
 */
function indented(block: string[], indent: number): string[] {
  const code = block.filter((l) => l.trim() && !isComment(l));
  const base = code.length ? indentOf(code[0]) : Math.min(...block.filter((l) => l.trim()).map(indentOf));
  return block.map((l) => {
    if (!l.trim()) return l;
    const lead = l.slice(0, indentOf(l));
    if (indentOf(l) < base || lead.includes("\t")) return pad(indent) + l.trimStart();
    return pad(indent) + l.slice(base);
  });
}

/** [text] with [block] (one statement and what is under it, as lines) put at [place]; and the line it starts at. */
export function insert(text: string, place: Place, block: string[]): { text: string; line: number } { return insertLines(text, place, block); }
function insertLines(text: string, place: Place, block: string[]): { text: string; line: number } {
  const doc = read(text);
  if (doc.error) return { text, line: 0 };
  const holder = holderOf(doc, place);
  const firstCode = block.map((l) => splitLine(l).code).find((x) => x) ?? "";
  // After the 流程 only 结果 (before it 清零 and 上报 too).
  const flow = holder === null ? doc.roots.find((r) => r.kind === "flow") : undefined;
  if (flow && place.kind === "after" && place.line >= flow.line && wordOf(firstCode) !== "结果") return { text, line: 0 };
  if (holder === undefined || !(holder && CASES.has(holder.kind)) && !fits(doc, holder, firstCode)) return { text, line: 0 };
  const rootIndent = doc.roots[0]?.indent ?? 0;
  if (place.kind === "top" || (place.kind === "first" && place.parent === null)) {
    // First of the script: before its first statement (comments at the top stay on top).
    const first = doc.roots[0];
    if (!first && doc.text === "") return { text: indented(block, 0).join("\n"), line: 1 };
    // Only comments (or blank lines): after the last of them, the text's end (and its last newline) kept.
    let lastText = doc.lines.length; while (lastText > 0 && !doc.lines[lastText - 1].trim()) lastText--;
    const at = first ? leadOf(doc, first) : lastText + 1;
    const lines = indented(block, rootIndent);
    return { text: splice(text, at, at - 1, lines), line: at };
  }
  if (place.kind === "after") {
    const s = doc.byLine.get(place.line);
    if (!s) return { text, line: 0 };
    // After a 否则 / 用完: last in it. After anything else (a case too): next to it, at its own indentation.
    if (s.kind === "else") { const ind = innerIndent(doc, s); return { text: splice(text, s.end + 1, s.end, indented(block, ind)), line: s.end + 1 }; }
    return { text: splice(text, s.end + 1, s.end, indented(block, s.indent)), line: s.end + 1 };
  }
  const parent = doc.byLine.get(place.parent!);
  if (!parent) return { text, line: 0 };
  if (place.branch === "else") {
    if (parent.else) {
      const ind = innerIndent(doc, parent.else);
      return { text: splice(text, parent.else.line + 1, parent.else.line, indented(block, ind)), line: parent.else.line + 1 };
    }
    const ind = innerIndent(doc, parent);
    const lines = [pad(parent.indent) + (ELSE_WORD[parent.kind] ?? "否则"), ...indented(block, ind)];
    return { text: splice(text, parent.end + 1, parent.end, lines), line: parent.end + 2 };
  }
  const ind = innerIndent(doc, parent);
  return { text: splice(text, parent.line + 1, parent.line, indented(block, ind)), line: parent.line + 1 };
}

/** The first of the comment lines right above [s] (no blank between): they go with it when it is moved or taken away. */
export function leadOf(doc: Doc, s: Stmt): number {
  let n = s.line;
  while (n > 1 && /^\s*#/.test(doc.lines[n - 2]) && !doc.byLine.has(n - 1)) n--;
  return n;
}
/** [text] without statement [line], everything under it (its 否则 too) and the comment right above it. */
export function remove(text: string, line: number): string {
  const doc = read(text);
  const s = doc.byLine.get(line);
  if (!s || doc.error) return text;
  return splice(text, leadOf(doc, s), s.end, []);
}
/** Why [line] cannot be taken away alone (a block that would be left empty), or null. */
export function removeProblem(doc: Doc, line: number): string | null {
  const s = doc.byLine.get(line);
  if (!s) return "找不到这一句";
  const p = s.parent;
  if (p && (BLOCKS.has(p.kind) || p.kind === "else" && p.word === "用完") && (p.kind !== "clause" || CLAUSES[p.word] === "yes") && p.kind !== "if" && p.children.length === 1 && p.children[0] === s) return `「${p.word}」里至少要留一句`;
  if (p?.kind === "clause" && p.word === "阶段" && s.kind !== "overflow" && p.children.filter((k) => k.kind !== "overflow").length === 1) return "「阶段」里至少要留一句";
  if (s.kind === "case" && p && p.children.length === 1) return `「${p.word}」至少要留一种情况`;
  return null;
}
/** [text] with statement [line] (and what is under it) written once more right after itself. */
export function duplicate(text: string, line: number): { text: string; line: number } {
  const doc = read(text);
  const s = doc.byLine.get(line);
  // What may stand once only, or not under the same name, has no copy.
  if (!s || doc.error || s.kind === "else" || s.kind === "overflow" || s.kind === "flow" || s.kind === "clause" || s.kind === "case" && s.parent?.kind === "scan") return { text, line: 0 };
  const lines = doc.lines.slice(s.line - 1, s.end);
  return { text: splice(text, s.end + 1, s.end, lines), line: s.end + 1 };
}
/** [text] with statement [line] (and what is under it) moved to [place]: its lines re-indented, nothing else changed. */
export function move(text: string, line: number, place: Place): { text: string; line: number } {
  const doc = read(text);
  const s = doc.byLine.get(line);
  if (!s || doc.error || s.kind === "case" || s.kind === "else") return { text, line: 0 };
  if (place.kind === "after" && place.line >= s.line && place.line <= s.end) return { text, line: 0 };
  if (place.kind === "first" && place.parent !== null && place.parent >= s.line && place.parent <= s.end) return { text, line: 0 };
  // Where it already stands: nothing moves, not even the blank lines around it.
  const owner = s.parent, list = owner ? owner.children : doc.roots, i = list.indexOf(s);
  const here = place.kind === "after" ? i > 0 && list[i - 1].line === place.line
    : i === 0 && holderOf(doc, place) === (owner?.kind === "else" ? owner.parent : owner) && (place.kind === "first" && place.branch === "else") === (owner?.kind === "else");
  if (here) return { text, line: s.line };
  const lead = leadOf(doc, s);
  const block = doc.lines.slice(lead - 1, s.end);
  const without = splice(text, lead, s.end, []);
  // The only statement there is: the top is where it stands.
  if (!read(without).roots.length) return { text, line: s.line };
  const shift = (n: number) => n > s.end ? n - (s.end - lead + 1) : n;
  const moved: Place = place.kind === "after" ? { kind: "after", line: shift(place.line) }
    : place.kind === "first" ? { ...place, parent: place.parent === null ? null : shift(place.parent) } : place;
  const put = insertLines(without, moved, block);
  if (!put.line) return { text, line: 0 };
  return { text: put.text, line: put.line + (s.line - lead) };
}

// ---- What a script is made of, for the round trip

/** The text of [text]'s statements read, written back: the same, character for character, when nothing was changed. */
export const roundTrip = (text: string) => write(read(text));
