import type { Json, Obj } from "./api";
import { objs, str } from "./model";

/**
 * Where a task script (language v3) reads its settings (配置项), worked out from the text alone: `设置.x` conditions (a
 * 如果, the lines of a 分情况, a flow's 输了), the text setting in `"{设置.x}"@区域`, and each `{x}` in a number's place. The
 * workbench uses it to show a setting beside the line, to flag a wrong value before the server's check comes back, and
 * on 配置项 to say which value is handled where. It follows the engine's reading (TaskScript.kt): indentation makes the
 * tree, `#` starts a comment outside quotes, and `{名}` under `逐个 名 …` is that loop's value, not a setting.
 */

/**
 * A value a branch tests the setting for, where it stands ([otherwise]: 其他, or the side of a 如果 the value is not on).
 * [body]: the line whose block is done for it; null when nothing is written for it (a 如果 without 否则).
 */
export interface ReadCase { line: number; col: number; len: number; text: string; quoted: boolean; op: string; body: number | null; otherwise?: true }
export interface Loc { line: number; col: number; len: number }
/**
 * A branch on a setting ([form]: a 分情况 whose lines all test it, a 如果, or 输了, whose values the engine handles), a text
 * looked for, or an `{x}` standing where a number goes. [names]: each place the setting's id is written.
 */
export type SettingRead =
  | { kind: "branch"; form: "cases" | "if" | "loss"; field: string; line: number; names: Loc[]; cases: ReadCase[] }
  | { kind: "text"; field: string; line: number; names: Loc[] }
  | { kind: "number"; field: string; line: number; names: Loc[]; col: number; len: number; role: string; fallback: string | null; divide: number | null;
      /** The place's slot (null where the engine reads no setting). */
      slot: Slot | null };
/** Braces where a number goes that name no setting (`{}`, `{a b}`): the engine says how to write one. */
export interface BadBrace { line: number; col: number; len: number; unit: string }
export interface ScriptReads { reads: SettingRead[]; calls: { line: number; snippet: string }[]; bad: BadBrace[] }

/** `{x}`, `{x|3}` (the setting x, 3 when it has no value) or `{x/30}` (divided, rounded down): the engine's SETTING_REF. */
export const SETTING_REF = /^\{\s*([^{}|/\s]+)\s*(?:\/\s*([0-9]+)\s*)?(?:\|\s*([^{}|\s]*)\s*)?\}$/;

/** A line's text without its comment, as the engine strips it. */
export function stripComment(raw: string): string {
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quote) { if (c === quote || (quote === "“" && c === "”")) quote = null; }
    else if (c === "\"" || c === "“") quote = c;
    else if (c === "#") return raw.slice(0, i);
  }
  return raw;
}

/** Whether [at] in [text] is inside a quoted text. */
export function inQuote(text: string, at: number): boolean {
  let quote: string | null = null;
  for (let i = 0; i < at; i++) { const c = text[i]; if (quote) { if (c === quote || (quote === "“" && c === "”")) quote = null; } else if (c === "\"" || c === "“") quote = c; }
  return quote !== null;
}
const indentOf = (s: string) => s.length - s.trimStart().length;

/** `设置.x 比较 值` as a whole condition: the id, how it is compared, the value as written. */
const SETTING_COND = /^(\s*)(没\s+)?设置\.([^=!<>\s]+)\s*(!=|>=|<=|=|>|<)\s*("[^"]*"|“[^”]*”|\S+)\s*$/;
/** What a number in this place counts. */
export function roleOf(head: string, before: string, unit: string): string {
  if (unit === "秒") return head === "等" && !/最多\s*$/.test(before) ? "等待秒数" : "最多秒数";
  if (unit === "次") return head === "反复" ? "反复次数" : head === "点" ? "点击次数" : head === "阶段" ? "阶段次数" : "次数";
  if (head === "流程") return unit === "分钟" ? "最长分钟" : unit === "次停" ? "连败次数" : `最多${unit}数`;
  return /计\.\S+\s*<\s*$/.test(before) ? "计数上限" : "数值";
}
const UNIT = /^\s*(秒|次停|次|局|轮|胜|分钟)/;

/** Every setting read in [script], and every snippet it calls (`用 片段`), by line (1-based) and column. */
export function readsOf(script: string): ScriptReads {
  const raw = script.split("\n");
  const lines = raw.map((r) => { const t = stripComment(r.replace(/\r$/, "")); return { text: t, indent: indentOf(t), blank: !t.trim() }; });
  const reads: SettingRead[] = []; const calls: ScriptReads["calls"] = []; const bad: BadBrace[] = [];
  /** The setting condition written from [col] of line [i] on. */
  const condAt = (i: number, col: number): { field: string; not: boolean; name: Loc; value: ReadCase } | null => {
    const m = SETTING_COND.exec(lines[i].text.slice(col)); if (!m) return null;
    const at = col + m[1].length + (m[2]?.length ?? 0) + 3;
    const value = m[5]; const quoted = /^["“]/.test(value);
    const from = col + m[0].trimEnd().length - value.length;
    return { field: m[3], not: !!m[2], name: { line: i + 1, col: at, len: m[3].length },
      value: { line: i + 1, col: from, len: value.length, text: quoted ? value.slice(1, -1) : value, quoted, op: m[4], body: i + 1 } };
  };
  /** The next line at [indent] or less after [i]'s block. */
  const blockEnd = (i: number) => { let j = i + 1; while (j < lines.length && (lines[j].blank || lines[j].indent > lines[i].indent)) j++; return j; };
  /** Lines of a 分情况 already read as its branch. */
  const inBranch = new Set<number>();
  // The 逐个 loops around the line, innermost last: their names in {…} are values, not settings.
  const loops: { indent: number; name: string; line: number; from: number; list: string }[] = [];
  lines.forEach((l, i) => {
    if (l.blank) return;
    while (loops.length && loops[loops.length - 1].indent >= l.indent) loops.pop();
    const t = l.text;
    const head = t.trim().split(/\s+/)[0];
    const each = /^(\s*逐个\s+(\S+)\s+在\s+)(.+)$/.exec(t);
    const call = /^\s*用\s+([^\s#]+)/.exec(t);
    if (call) calls.push({ line: i + 1, snippet: call[1] });
    if (head === "分情况") {
      const kids: number[] = [];
      for (let j = i + 1, end = blockEnd(i), child = -1; j < end; j++) { if (lines[j].blank) continue; if (child < 0) child = lines[j].indent; if (lines[j].indent === child) kids.push(j); }
      const read = kids.map((j) => { const m = /^\s*(\S+)/.exec(lines[j].text)!;
        return m[1] === "其他" && lines[j].text.trim() === "其他" ? "other" as const : condAt(j, m[0].length); });
      const conds = read.filter((x) => x !== "other");
      const field = conds[0]?.field;
      if (field && !field.includes("{") && conds.every((c) => c && c.field === field && !c.not)) {
        kids.forEach((j) => inBranch.add(j));
        reads.push({ kind: "branch", form: "cases", field, line: i + 1, names: conds.map((c) => c!.name), cases: read.map((c, k): ReadCase => c === "other"
          ? { line: kids[k] + 1, col: lines[kids[k]].indent, len: 2, text: "其他", quoted: false, op: "", body: kids[k] + 1, otherwise: true } : c!.value) });
      }
    }
    // `设置.{名}` under 逐个 名: each of the loop's values that is the whole id is a setting read, written in the 逐个 line.
    for (const m of t.matchAll(/设置\.\{([^{}\s]+)\}/g)) {
      const loop = [...loops].reverse().find((x) => x.name === m[1]);
      if (loop) for (const v of loop.list.matchAll(/[^、,，\s]+/g)) reads.push({ kind: "text", field: v[0], line: i + 1, names: [{ line: loop.line, col: loop.from + v.index!, len: v[0].length }] });
    }
    const loss = /^(\s*输了\s+设置\.)(\S+)\s*$/.exec(t);
    if (loss) reads.push({ kind: "branch", form: "loss", field: loss[2], line: i + 1, names: [{ line: i + 1, col: loss[1].length, len: loss[2].length }],
      cases: [{ line: i + 1, col: l.indent, len: 2, text: "其他", quoted: false, op: "", body: null, otherwise: true }] });
    const cond = head === "如果" ? condAt(i, l.indent + 2) : null;
    if (cond && !cond.field.includes("{")) {
      // != and 没 test the value and take the other side: the value is handled on the 否则 side then.
      const ranged = !["=", "!="].includes(cond.value.op), flip = (cond.value.op === "!=") !== cond.not && !ranged;
      const next = blockEnd(i);
      const other = next < lines.length && lines[next].indent === l.indent && lines[next].text.trim() === "否则" ? next + 1 : null;
      const value: ReadCase = { ...cond.value, op: !ranged ? "=" : cond.not ? `没 ${cond.value.op}` : cond.value.op, body: flip ? other : i + 1 };
      const rest = flip ? i + 1 : other;
      reads.push({ kind: "branch", form: "if", field: cond.field, line: i + 1, names: [cond.name],
        cases: [value, { line: rest ?? i + 1, col: l.indent, len: 2, text: "其他", quoted: false, op: "", body: rest, otherwise: true }] });
    } else if (!loss && !inBranch.has(i)) for (const m of t.matchAll(/(^|\s)设置\.([^=!<>\s]+)/g)) {
      // A setting in a condition this reading does not know (mixed with others): named, the server says what is wrong.
      const at = m.index! + m[1].length + 3;
      if (!inQuote(t, at) && !m[2].includes("{")) reads.push({ kind: "text", field: m[2], line: i + 1, names: [{ line: i + 1, col: at, len: m[2].length }] });
    }
    // The text setting a line looks for.
    for (const m of t.matchAll(/["“]\{设置\.([^{}\s]+)\}["”]/g))
      reads.push({ kind: "text", field: m[1], line: i + 1, names: [{ line: i + 1, col: m.index! + 5, len: m[1].length }] });
    for (const m of t.matchAll(/\{[^{}]*\}/g)) {
      if (inQuote(t, m.index!)) continue;
      const before = t.slice(0, m.index!).trimStart(), after = t.slice(m.index! + m[0].length);
      const unit = UNIT.exec(after)?.[1] ?? "";
      const ref = SETTING_REF.exec(m[0]);
      if (!ref) { if (unit) bad.push({ line: i + 1, col: m.index!, len: m[0].length, unit }); continue; }
      const name = ref[1];
      if (loops.some((x) => name === x.name)) continue;
      const col = m.index! + m[0].indexOf(name, 1);
      reads.push({ kind: "number", field: name, line: i + 1, col, len: name.length, names: [{ line: i + 1, col, len: name.length }], role: roleOf(head, before, unit),
        fallback: ref[3] ? ref[3] : null, divide: ref[2] ? Number(ref[2]) : null, slot: slotOf(head, unit, before) });
    }
    if (each) loops.push({ indent: l.indent, name: each[2], line: i + 1, from: each[1].length, list: each[3] });
  });
  return { reads, calls, bad };
}

export const isNumberField = (f: Obj) => f.widget === "NUMBER" || f.widget === "RANGE";
const decimal = (v: unknown): number | null => {
  const t = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t) ? Number(t) : null;
};
/** Whether a `{x}` can read [f] as a number: a number, a range, or a single choice whose options are all numbers (the engine's readsAsNumber). */
export const readsAsNumber = (f: Obj) => isNumberField(f) ||
  (f.widget === "SINGLE_CHOICE" && objs(f.options).length > 0 && objs(f.options).every((o) => decimal(o.value) !== null));
/** The values a setting can take that a branch should handle: a switch's 开/关, a single choice's options; else none. */
export function valuesOf(f: Obj): { value: Json; label: string; word: string }[] {
  if (f.widget === "SWITCH") return [{ value: true, label: "开", word: "开" }, { value: false, label: "关", word: "关" }];
  if (f.widget === "SINGLE_CHOICE" || f.widget === "MULTI_CHOICE") return objs(f.options).map((o) => ({ value: o.value as Json, label: str(o.label) ?? String(o.value), word: String(o.value) }));
  return [];
}
/** What a case means for [f] (as the engine reads it): a value, 其他, 没有值, a range, or null when it can match nothing. */
export function caseValue(f: Obj | undefined, c: ReadCase): { value?: Json; otherwise?: true; missing?: true; range?: true } | null {
  if (c.otherwise) return { otherwise: true };
  if (!c.quoted && c.text === "没有值") return { missing: true };
  if (c.op !== "=") return { range: true };
  if (c.quoted || !f) return { value: c.text };
  if (f.widget === "SWITCH") return c.text === "开" || c.text === "true" ? { value: true } : c.text === "关" || c.text === "false" ? { value: false } : null;
  if (isNumberField(f)) return /^-?\d+(\.\d+)?$/.test(c.text) ? { value: Number(c.text) } : null;
  return { value: c.text };
}
/** Whether a case holds when the setting is [v]. */
export function caseTakes(f: Obj, c: ReadCase, v: Json | undefined): boolean {
  const said = caseValue(f, c);
  if (!said || said.otherwise) return false;
  if (said.missing) return v === undefined || v === null;
  if (!said.range) return Array.isArray(v) ? v.includes(said.value as Json) : JSON.stringify(said.value) === JSON.stringify(v);
  const op = c.op.replace(/^没 /, "");
  // The engine tests >= and <= only: > is "not <=", and without a value no test holds.
  if (v === undefined || v === null) return (op === ">" || op === "<") !== c.op.startsWith("没 ");
  const a = Number(v), b = Number(c.text);
  const holds = op === ">=" ? a >= b : op === "<=" ? a <= b : op === ">" ? a > b : a < b;
  return Number.isFinite(a) && Number.isFinite(b) && holds !== c.op.startsWith("没 ");
}
/** A value as a script writes it after `设置.x =`: 开 / 关, a number, else in quotes. */
export const valueWord = (v: Json) => v === true ? "开" : v === false ? "关" : typeof v === "number" ? String(v) : `"${String(v).replace(/"/g, "")}"`;
/** A case's name for a value: the value itself when it is one plain word not in [taken], else 情况N. */
export function caseName(v: Json, taken: string[]): string {
  const w = v === true ? "开" : v === false ? "关" : String(v);
  if (/^[^\s@#"“”]{1,30}$/.test(w) && w !== "其他" && !taken.includes(w)) return w;
  let n = taken.length + 1; while (taken.includes(`情况${n}`)) n++;
  return `情况${n}`;
}

/** A 分情况 on setting [id], one line per value of [f] with what to write under it, as a new block. */
export function branchLines(f: Obj, id: string): string[] {
  const values: [Json, string][] = f.widget === "SWITCH" ? [[true, "开着"], [false, "关着"]] : objs(f.options).map((o) => [o.value as Json, `选「${str(o.label) ?? String(o.value)}」`]);
  const taken: string[] = [];
  return ["分情况", ...values.flatMap(([v, said]) => { const name = caseName(v, taken); taken.push(name); return [`  ${name} 设置.${id} = ${valueWord(v)}`, `    # ${said}时做什么`]; }),
    ...(f.widget === "SWITCH" ? [] : ["  其他", "    # 别的情况（可空）"])];
}

/** A problem found on the spot, at a line's column range; the server's check replaces it when it comes back. */
export interface LocalProblem { line: number; col: number; len: number; severity: "error" | "warning"; reason: string }


/** Where a number goes, as the engine names it in messages (TaskScript.kt's Slot). */
export interface Slot { what: string; min: number; max: number; integer: boolean; above?: boolean }
const SECONDS: Slot = { what: "等待秒数", min: 0, max: 120, integer: false, above: true };
const PAUSE: Slot = { what: "“等”的秒数", min: 0, max: 600, integer: false, above: true };
const LOOP_TIMES: Slot = { what: "循环次数", min: 1, max: 100, integer: true };
const TAP_TIMES: Slot = { what: "最多点击次数", min: 1, max: 1000, integer: true };
const PHASE_TIMES: Slot = { what: "阶段连续次数", min: 1, max: 1000, integer: true };
const COUNTER: Slot = { what: "计数上限", min: 1, max: 1000, integer: true };
const FLOW_COUNT: Slot = { what: "流程的局、轮、胜数", min: 1, max: 100000, integer: true };
const FLOW_MINUTES: Slot = { what: "流程最长分钟", min: 5, max: 240, integer: true };
const FLOW_LOSSES: Slot = { what: "连败次数", min: 1, max: 100, integer: true };
/** Where `{x/N}` may be written: counts, never times or durations. */
const DIVIDABLE = new Set([TAP_TIMES, PHASE_TIMES, COUNTER]);
const rangeOf = (s: Slot) => s.above ? `大于 ${s.min}、不超过 ${s.max}` : `${s.min}–${s.max}`;
const holds = (s: Slot, n: number) => (s.above ? n > s.min : n >= s.min) && n <= s.max && (!s.integer || Number.isInteger(n));
/** The slot a number in [head]'s line fills, between [before] (the line up to it) and [unit]; null where the engine reads no setting. */
export function slotOf(head: string, unit: string, before = "最多 "): Slot | null {
  const most = /最多\s*$/.test(before);
  if (head === "流程") return most && ["局", "轮", "胜"].includes(unit) ? FLOW_COUNT : unit === "分钟" && /最长\s*$/.test(before) ? FLOW_MINUTES : unit === "次停" && /连败\s*$/.test(before) ? FLOW_LOSSES : null;
  if (unit === "秒") return head === "等" && !most ? PAUSE : most && ["点", "拖", "等", "分情况", "如果"].includes(head) ? SECONDS : null;
  if (unit === "次") return !most ? null : head === "反复" ? LOOP_TIMES : head === "点" ? TAP_TIMES : head === "阶段" ? PHASE_TIMES : null;
  return head === "如果" && /计\.\S+\s*<\s*$/.test(before) ? COUNTER : null;
}
/** The engine's words for a widget (TaskScript.kt's WIDGET_NAMES). */
const ENGINE_WIDGETS: Record<string, string> = { SINGLE_CHOICE: "单选", MULTI_CHOICE: "多选", NUMBER: "数值", RANGE: "范围", TIME: "时刻", DATE: "日期", DATE_RANGE: "日期范围", TEXT: "文字", SWITCH: "开关" };
const labelOf = (f: Obj) => { const id = String(f.id); const l = str(f.label); return l && l.trim() && l !== id ? `${id}（${l}）` : id; };
const unknownSetting = (id: string, fields: Obj[]) =>
  `没有配置项“${id}”` + (fields.length ? `。本任务的配置项：${fields.map(labelOf).join("、")}` : "：这个任务还没有配置项");
/** The slot an engine [SettingUse] fills (repeat / until counts, an action's seconds or taps); null when it reads no number. */
export function slotOfUse(kind: string, input?: string | null, capability?: string | null): Slot | null {
  if (kind === "repeat" || kind === "until") return LOOP_TIMES;
  if (kind !== "input") return null;
  if (input === "durationMs") return capability === "control.wait" || !capability ? PAUSE : SECONDS;
  if (input === "timeoutMs") return SECONDS;
  if (input === "maximum") return TAP_TIMES;
  return null;
}
/** The slot a line's number fills, guessed while it is still being typed: from the line before it and the unit after the cursor. */
export function slotWhileTyping(head: string, after: string, before = "最多 "): Slot | null {
  const unit = /^[^{}\s]*\}?\s*(秒|次停|次|局|轮|胜|分钟)/.exec(after)?.[1] ?? "";
  if (unit) return slotOf(head, unit, before);
  if (head === "反复") return LOOP_TIMES;
  if (head === "阶段") return PHASE_TIMES;
  if (head === "流程") return /最长\s*$/.test(before) ? FLOW_MINUTES : /连败\s*$/.test(before) ? FLOW_LOSSES : FLOW_COUNT;
  if (head === "等") return /最多\s*$/.test(before) ? SECONDS : PAUSE;
  if (head === "分情况") return SECONDS;
  return head === "如果" ? slotOf(head, "", before) ?? SECONDS : null;
}
/** The numbers [f] can be (lo–hi), as the engine judges it; null when it says nothing (a side is missing). */
export function spanOf(f: Obj): [number, number] | null {
  const choice = f.widget === "SINGLE_CHOICE";
  const nums = choice ? objs(f.options).map((o) => decimal(o.value)).filter((n): n is number => n !== null) : [];
  const low = choice ? (nums.length ? Math.min(...nums) : null) : decimal(f.minimum);
  const high = choice ? (nums.length ? Math.max(...nums) : null) : decimal(f.maximum);
  return low === null || high === null ? null : [low, high];
}
/** How `{id}` suits [slot]: fine, fine only with a default (`{id|low}`), or not, with a short reason for the completion list. */
export function braceFit(f: Obj, slot: Slot | null): { ok: boolean; needDefault: string | null; short: string } {
  if (!readsAsNumber(f)) return { ok: false, needDefault: null, short: "不是数字" };
  if (!slot) return { ok: true, needDefault: null, short: "" };
  const reason = settingReason(String(f.id), null, slot, [f]);
  if (!reason) return { ok: true, needDefault: null, short: "" };
  const span = spanOf(f);
  if (reason.includes("可能没有值")) return { ok: true, needDefault: String(span?.[0] ?? 1), short: "要默认值" };
  if (!span) return { ok: false, needDefault: null, short: "没写最小/最大" };
  if (reason.includes("超出")) return { ok: false, needDefault: null, short: `${slot.what}只能 ${rangeOf(slot)}` };
  return { ok: false, needDefault: null, short: "可能是小数" };
}
/** What the engine says of `{id|written}` (with [divide], `{id/N}`) read for [slot] (TaskScript.kt's setting()), in its order; null when it is fine. */
export function settingReason(id: string, written: string | null, slot: Slot, fields: Obj[], divide: number | null = null): string | null {
  if (divide !== null && !DIVIDABLE.has(slot)) return `{${id}/${divide}} 只能写在次数里（阶段的 最多 N 次、点的 最多 N 次、计数条件）`;
  if (divide !== null && (divide < 2 || divide > 3600)) return `{${id}/…} 斜线后面写 2–3600 的整数，如 {${id}/30}`;
  const f = fields.find((x) => String(x.id) === id);
  if (!f) return unknownSetting(id, fields);
  const name = labelOf(f);
  if (!readsAsNumber(f)) return `配置项 ${name} 是${ENGINE_WIDGETS[String(f.widget)] ?? String(f.widget)}，${slot.what}要读数字：只能用数值、范围，或选项全是数字的单选`;
  const fallback = written === null ? null : decimal(written);
  if (written !== null && fallback === null) return `{${id}|…} 竖线后面写默认的数字，如 {${id}|3}`;
  if (fallback !== null && !holds(slot, fallback)) return `默认值 ${written} 不行：${slot.what}要${slot.integer ? "整数，" : ""}${rangeOf(slot)}`;
  const choice = f.widget === "SINGLE_CHOICE";
  const nums = choice ? objs(f.options).map((o) => decimal(o.value)).filter((n): n is number => n !== null) : [];
  const per = (n: number | null) => n === null || divide === null ? n : Math.floor(n / divide);
  const low = per(choice ? (nums.length ? Math.min(...nums) : null) : decimal(f.minimum));
  const high = per(choice ? (nums.length ? Math.max(...nums) : null) : decimal(f.maximum));
  if (low === null || high === null)
    return `配置项 ${name} 没写${low === null && high === null ? "最小值和最大值" : low === null ? "最小值" : "最大值"}，${slot.what}只能是 ${rangeOf(slot)}：请在配置项里写上 minimum 和 maximum`;
  if (!(slot.above ? low > slot.min : low >= slot.min) || high > slot.max)
    return `配置项 ${name} 可以填 ${low}–${high}，超出了${slot.what}允许的 ${rangeOf(slot)}：请把配置项的最小值、最大值改到这个范围里`;
  if (slot.integer && divide === null) {
    const step = decimal(f.step);
    const fractional = choice ? nums.some((n) => !Number.isInteger(n)) : (step === null || !Number.isInteger(step)) || !Number.isInteger(low);
    if (fractional) return `${slot.what}要整数，配置项 ${name} 可能填出小数：${choice ? "选项要都是整数" : "请写整数的最小值和步长（step，如 1）"}`;
  }
  const mayLack = f.visibleWhen !== undefined && f.visibleWhen !== null || (f.required !== true && (f.recommended === undefined || f.recommended === null));
  if (written === null && mayLack) return `配置项 ${name} 可能没有值（${f.visibleWhen ? "按条件显示" : "选填且没有推荐值"}），请写默认值，如 {${id}|${low}}`;
  return null;
}

/** A snippet of 阶段 lines only, inlined into the flows that use it (the engine's isPhaseScript). */
export function isPhaseScript(script: string): boolean {
  const top = script.split("\n").map((l) => stripComment(l).trimEnd()).filter((l) => l.trim() && !/^\s/.test(l));
  return top.length > 0 && top.every((l) => l.startsWith("阶段 "));
}

/**
 * Settings read wrong, and values left unhandled, in [script], in the engine's words; [fields] null when no task gives
 * them. A snippet ([inSnippet]) belongs to no task: there `{x}` is an error and 设置.x is not checked, as in the engine.
 */
export function lintSettings(script: string, fields: Obj[] | null, inSnippet = false): LocalProblem[] {
  if (!fields && !inSnippet) return [];
  // A phase snippet is compiled in the flow that uses it, with that task's settings: not judged here.
  if (inSnippet && isPhaseScript(script)) return [];
  const out: LocalProblem[] = [];
  const { reads, bad } = readsOf(script);
  const err = (at: Loc, reason: string) => { out.push({ line: at.line, col: at.col, len: at.len, severity: "error", reason }); };
  for (const b of bad) err(b, `花括号里写配置项编号，如 {rounds}${b.unit} 或 {rounds|3}${b.unit}`);
  for (const r of reads) {
    if (r.kind === "number") {
      if (!r.slot) continue;
      if (inSnippet || !fields) { err(r, `片段不属于哪个任务，不能读配置项 {${r.field}}：请写数字`); continue; }
      const reason = settingReason(r.field, r.fallback, r.slot, fields, r.divide);
      if (reason) err(r, reason);
      continue;
    }
    if (!fields || inSnippet) continue;
    const f = fields.find((x) => String(x.id) === r.field);
    if (!f) { r.names.forEach((at) => err(at, unknownSetting(r.field, fields))); continue; }
    if (r.kind === "text") continue;
    if (r.form === "loss") {
      const values = objs(f.options).map((o) => String(o.value));
      if (f.widget !== "SINGLE_CHOICE" || values.some((v) => !["retry", "skip", "stop"].includes(v))) err(r.names[0], `配置项 ${labelOf(f)} 要是单选，选项只能是 retry（再打）、skip（跳过）、stop（停下）`);
      continue;
    }
    const choices = f.widget === "SINGLE_CHOICE" || f.widget === "MULTI_CHOICE" ? valuesOf(f) : null;
    const hint = choices?.map((x) => x.word).join("、") ?? "";
    const handled = new Set<string>(); let otherwise = r.form === "if";
    for (const c of r.cases) {
      if (c.otherwise || c.text.includes("{")) { otherwise = true; continue; } // {名}: made by 逐个; the server checks it
      if (!c.quoted && c.text === "没有值") continue;
      const op = c.op.replace(/^没 /, "");
      if (op !== "=") {
        if (c.quoted || decimal(c.text) === null) err(c, `“${op}”后面写数字`);
        else if (!readsAsNumber(f)) err(c, `配置项 ${labelOf(f)} 不是数字，不能比大小`);
        // A range may take any of the values: which are left is not worked out here.
        else otherwise = true;
        continue;
      }
      if (choices) {
        if (choices.some((x) => x.word === c.text)) { handled.add(c.text); continue; }
        const byLabel = choices.find((x) => x.label === c.text);
        err(c, `“${c.text}”不是配置项 ${labelOf(f)} 的选项` + (byLabel ? `（这是“${byLabel.word}”的显示名，这里写选项值 ${byLabel.word}）` : "") + `。可选：${hint}`);
      } else if (c.quoted) handled.add(c.text);
      else if (f.widget === "SWITCH") {
        const v = caseValue(f, c)?.value;
        if (v !== undefined) handled.add(String(v)); else err(c, `配置项 ${r.field} 是开关，这里写 开 或 关`);
      } else if (isNumberField(f) && decimal(c.text) === null) err(c, `“${r.field}”是数字，这里要写数字`);
    }
    if (otherwise) continue;
    const left = choices ? choices.filter((x) => !handled.has(x.word)).map((x) => x.label && x.label !== x.word ? `${x.word}（${x.label}）` : x.word)
      : f.widget === "SWITCH" ? ["开", "关"].filter((w) => !handled.has(String(w === "开"))) : [];
    const head = script.split("\n")[r.line - 1] ?? "";
    if (left.length) out.push({ line: r.line, col: indentOf(head), len: 3, severity: "warning",
      reason: `配置项 ${labelOf(f)} 的 ${left.join("、")} 没有写分支：选了它时这里什么也不做。要处理就补上；确实不用做事，可加一行“其他”留空` });
  }
  return out;
}

/** The short card for one setting: what hovering `设置.x` or `{x}` shows. */
export interface SettingView { id: string; label: string; type: string; values: string; recommended: string; step: string; href: string }
export const WIDGET_NAMES: Record<string, string> = { SINGLE_CHOICE: "单选", MULTI_CHOICE: "多选", NUMBER: "数字", RANGE: "范围", SWITCH: "开关", TIME: "时间", DATE: "日期", DATE_RANGE: "日期段", TEXT: "文字" };
export function settingView(f: Obj, steps: Obj[], href: string): SettingView {
  const type = WIDGET_NAMES[String(f.widget)] ?? String(f.widget ?? "—");
  const opts = objs(f.options).map((o) => str(o.label) && o.label !== o.value ? `${str(o.label)} = ${String(o.value)}` : String(o.value));
  const values = f.widget === "SWITCH" ? "开 / 关"
    : opts.length ? (opts.length > 12 ? `${opts.slice(0, 12).join("、")} 等 ${opts.length} 项` : opts.join("、"))
    : isNumberField(f) ? [f.minimum !== undefined ? `≥ ${String(f.minimum)}` : "", f.maximum !== undefined ? `≤ ${String(f.maximum)}` : "", str(f.unit) ?? ""].filter(Boolean).join(" ") || "任意数" : "";
  const rec = f.recommended === undefined ? "—" : f.recommended === true ? "开" : f.recommended === false ? "关" : typeof f.recommended === "string" ? f.recommended : JSON.stringify(f.recommended);
  const sid = str(f.stepId); const idx = sid ? steps.findIndex((s) => s.id === sid) : -1;
  const step = idx >= 0 ? `步骤 ${idx + 1} · ${str(steps[idx].name) ?? sid}` : sid ? `步骤 ${sid}` : "随步骤";
  return { id: String(f.id), label: str(f.label) ?? String(f.id), type, values, recommended: rec, step, href };
}
