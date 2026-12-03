import type { Json, Obj } from "../api";
import { isObj, objs, str, tasks } from "../model";
import { caseName, caseTakes, readsOf, stripComment, valueWord, type Loc, type SettingRead } from "../settingUse";

/**
 * Where a task's scripts read a setting, and the two rewrites a setting's id needs: renaming it everywhere ({x},
 * {x|n}, 设置.x), and putting its default back where it was read (when it is deleted).
 */

/** A line reading a setting: in a step's own script, or (with [snippet]) in a snippet that step runs or calls. */
export interface FieldUse { stepId: string; line: number; snippet?: string }

/**
 * Every line of [taskId]'s steps that reads [fieldId] ({x}, {x|n} or 设置.x), by step and line (1-based): the step's
 * own script, and the snippets it runs (用 on the step) or calls (`用 片段` lines), each snippet line once.
 */
export function fieldUses(body: Obj, taskId: string, fieldId: string): FieldUse[] {
  const task = tasks(body).find((t) => t.id === taskId);
  if (!task) return [];
  const lib = objs(body.snippets);
  const out: FieldUse[] = [];
  const seen = new Set<string>();
  const scan = (script: string, stepId: string, snippet: string | undefined, visited: Set<string>) => {
    const { reads, calls } = readsOf(script);
    for (const r of reads) {
      if (r.field !== fieldId) continue;
      const key = `${snippet ? `snippet:${snippet}` : `step:${stepId}`}#${r.line}`;
      if (seen.has(key)) continue;
      seen.add(key); out.push({ stepId, line: r.line, ...(snippet ? { snippet } : {}) });
    }
    for (const c of calls) {
      if (visited.has(c.snippet)) continue;
      visited.add(c.snippet);
      const sn = str(lib.find((x) => x.id === c.snippet)?.script);
      if (sn !== undefined) scan(sn, stepId, c.snippet, visited);
    }
  };
  for (const st of task.steps) {
    const use = str(st.use);
    const script = use ? str(lib.find((x) => x.id === use)?.script) : str(st.script);
    if (script !== undefined) scan(script, String(st.id), use, new Set(use ? [use] : []));
  }
  return out;
}
/** 「步骤 2 L6、片段 pick-team L3」 for [uses]. */
export function usesText(body: Obj, taskId: string, uses: FieldUse[], most = 4): string {
  const steps = tasks(body).find((t) => t.id === taskId)?.steps ?? [];
  const at = (u: FieldUse) => u.snippet ? `片段 ${u.snippet} L${u.line}` : `步骤 ${steps.findIndex((s) => s.id === u.stepId) + 1} L${u.line}`;
  return uses.slice(0, most).map(at).join("、") + (uses.length > most ? ` 等 ${uses.length} 处` : "");
}
/** 「共 3 处，其中片段 1 处」: the count with the snippets' share said apart. */
export function usesCount(uses: FieldUse[]): string {
  const inSnippets = uses.filter((u) => u.snippet).length;
  return `${uses.length} 处${inSnippets ? `（片段 ${inSnippets} 处）` : ""}`;
}
/**
 * Why [what] (改编号 / 删除 / 改选项值) cannot be done here: a snippet reads the setting, and snippets are shared by
 * several tasks, so it is changed there first. Null when no snippet reads it.
 */
export function snippetBlock(uses: FieldUse[], what: string): string | null {
  const list = uses.filter((u) => u.snippet);
  if (!list.length) return null;
  const by = new Map<string, number[]>();
  for (const u of list) by.set(u.snippet!, [...(by.get(u.snippet!) ?? []), u.line]);
  const where = [...by].map(([sn, lines]) => `片段 ${sn} 第 ${lines.join("、")} 行`).join("，");
  return `${where}也用到它。片段多个任务共用，没法在这里${what}，请先去片段里改`;
}

/** [body] with the unsaved texts in [edits] ("step:<task>/<step>") put in place of their steps' scripts. */
export function withEdits(body: Obj, taskId: string, edits: Record<string, string>): Obj {
  const prefix = `step:${taskId}/`;
  const mine = Object.entries(edits).filter(([k]) => k.startsWith(prefix));
  if (!mine.length) return body;
  return { ...body, tasks: objs(body.tasks).map((t) => t.id !== taskId ? t : { ...t, steps: objs(t.steps).map((st) => {
    const text = edits[prefix + String(st.id)];
    return text === undefined || str(st.use) ? st : { ...st, script: text };
  }) }) };
}

/** [script] with every read of [from] written as [to]: {from} → {to}, {from|3} → {to|3}, 设置.from → 设置.to. */
export function renameInScript(script: string, from: string, to: string): string {
  return putAt(script, readsOf(script).reads.filter((r) => r.field === from).flatMap((r) => r.names.map((at) => ({ ...at, text: to }))));
}
/** [script] with each place's text put in, from the line's end so the columns before stay right. */
function putAt(script: string, puts: (Loc & { text: string })[]): string {
  if (!puts.length) return script;
  const lines = script.split("\n");
  for (const p of [...puts].sort((a, b) => b.line - a.line || b.col - a.col)) lines[p.line - 1] = lines[p.line - 1].slice(0, p.col) + p.text + lines[p.line - 1].slice(p.col + p.len);
  return lines.join("\n");
}

const indentOf = (s: string) => s.length - s.trimStart().length;
/** A line with nothing but a comment counts as blank, as the engine reads the tree. */
const blank = (s: string) => !stripComment(s).trim();

/**
 * [script] with [field]'s reads replaced by fixed values, as when the setting is deleted: each {x} by its `|n` or
 * [fallback], each 分情况 or 如果 on it by the lines of the branch the default takes (its own value, else 其他 / 否则),
 * moved out one level; a branch with no such line goes, and so does 输了. [left]: the reads with nothing to put there (a
 * text looked for, an {x} without a number), kept as they are.
 */
export function inlineInScript(script: string, field: Obj, fallback: Json | undefined): { script: string; left: number } {
  const fid = String(field.id);
  const reads = readsOf(script).reads.filter((r) => r.field === fid);
  if (!reads.length) return { script, left: 0 };
  let lines = script.split("\n");
  let left = 0;
  // Numbers first (they keep the line count), from the end of each line.
  const numbers = reads.filter((r): r is Extract<SettingRead, { kind: "number" }> => r.kind === "number").sort((a, b) => b.line - a.line || b.col - a.col);
  for (const r of numbers) {
    const text = lines[r.line - 1];
    const open = text.lastIndexOf("{", r.col), close = text.indexOf("}", r.col);
    const value = r.fallback ?? (typeof fallback === "number" || typeof fallback === "string" ? String(fallback) : null);
    if (open < 0 || close < 0 || value === null || !/^-?\d+(\.\d+)?$/.test(value)) { left++; continue; }
    lines[r.line - 1] = text.slice(0, open) + (r.divide ? Math.max(1, Math.floor(Number(value) / r.divide)) : value) + text.slice(close + 1);
  }
  // A text looked for: the default words in its place, when there are any.
  for (const r of reads.filter((x) => x.kind === "text").sort((a, b) => b.line - a.line || b.names[0].col - a.names[0].col)) {
    const at = r.names[0], text = lines[at.line - 1], from = at.col - 4, to = at.col + at.len + 1;
    if (typeof fallback === "string" && fallback.trim() && !/["“”\r\n]/.test(fallback) && text.slice(from, at.col) === "{设置." && text[to - 1] === "}") lines[at.line - 1] = text.slice(0, from) + fallback + text.slice(to);
    else left++;
  }
  // Branches one by one, the last first, each read again: what one leaves moves the lines of those around it.
  for (;;) {
    const b = readsOf(lines.join("\n")).reads.filter((r): r is Extract<SettingRead, { kind: "branch" }> => r.kind === "branch" && r.field === fid).at(-1);
    if (!b) break;
    const head = b.line - 1;
    const base = indentOf(lines[head]);
    const blockEnd = (from: number) => { let e = from + 1; while (e < lines.length && (blank(lines[e]) || indentOf(lines[e]) > base)) e++; while (e > from + 1 && blank(lines[e - 1])) e--; return e; };
    let end = blockEnd(head);
    // A 如果's 否则 is the next line at its own level: it goes with it.
    let next = end; while (next < lines.length && blank(lines[next])) next++;
    if (b.form === "if" && next < lines.length && indentOf(lines[next]) === base && stripComment(lines[next]).trim() === "否则") end = blockEnd(next);
    const want = b.cases.find((c) => caseTakes(field, c, fallback)) ?? b.cases.find((c) => c.otherwise);
    let body: string[] = [];
    if (want?.body) {
      const from = want.body; // the line after the one the block is under, 0-based
      let to = from;
      const own = indentOf(lines[from - 1]);
      while (to < end && (blank(lines[to]) || indentOf(lines[to]) > own)) to++;
      const kept = lines.slice(from, to);
      const deeper = kept.filter((l) => !blank(l)).reduce((m, l) => Math.min(m, indentOf(l)), Infinity);
      const cut = Number.isFinite(deeper) ? deeper - base : 0;
      body = kept.map((l) => !l.trim() ? "" : l.slice(Math.min(cut, indentOf(l))));
      while (body.length && !body[body.length - 1].trim()) body.pop();
    }
    // What a block held alone may not leave it empty (the engine wants a line there): a short pause does nothing.
    let up = head - 1; while (up >= 0 && (blank(lines[up]) || indentOf(lines[up]) >= base)) up--;
    const needs = up >= 0 && /^(反复|逐个|用完|如果|入口|善后|跳过|阶段|超出)(\s|$)/.test(lines[up].trim());
    const others = lines.slice(up + 1, head).concat(lines.slice(end)).some((l, i, all) => !blank(l) && indentOf(l) > indentOf(lines[up] ?? "") && all.slice(0, i).every((x) => blank(x) || indentOf(x) > indentOf(lines[up] ?? "")));
    if (needs && !others && !body.some((l) => !blank(l))) body.push(`${" ".repeat(base)}等 0.1秒`);
    lines = [...lines.slice(0, head), ...body, ...lines.slice(end)];
  }
  return { script: lines.join("\n"), left };
}

/**
 * [script] with a line for [value] (and a `# [label] 时做什么` under it) added to every 分情况 on [field] that handles it
 * neither itself nor by 其他: at the end of the block, before its 其他. [added]: how many blocks.
 */
export function addCaseInScript(script: string, field: Obj, value: Json, label: string): { script: string; added: number } {
  const fid = String(field.id);
  const branches = readsOf(script).reads.filter((r): r is Extract<SettingRead, { kind: "branch" }> => r.kind === "branch" && r.form === "cases" && r.field === fid)
    .filter((b) => !b.cases.some((c) => c.otherwise || caseTakes(field, c, value)))
    .sort((a, b) => b.line - a.line);
  if (!branches.length) return { script, added: 0 };
  let lines = script.split("\n");
  for (const b of branches) {
    const head = b.line - 1;
    const base = indentOf(lines[head]);
    let end = head + 1;
    while (end < lines.length && (blank(lines[end]) || indentOf(lines[end]) > base)) end++;
    while (end > head + 1 && blank(lines[end - 1])) end--;
    const first = lines[b.cases[0].line - 1];
    const own = indentOf(first);
    const next = lines.slice(b.cases[0].line, end).find((l) => !blank(l) && indentOf(l) > own);
    const under = next ? indentOf(next) : own + 2;
    const taken = b.cases.map((c) => lines[c.line - 1].trim().split(/\s+/)[0]);
    const add = [`${" ".repeat(own)}${caseName(value, taken)} 设置.${fid} = ${valueWord(value)}`, `${" ".repeat(under)}# ${label} 时做什么`];
    lines = [...lines.slice(0, end), ...add, ...lines.slice(end)];
  }
  return { script: lines.join("\n"), added: branches.length };
}

/** A condition (visibleWhen, a step's when) that tests [fid]. */
export const tests = (cond: Json | undefined, fid: string) => isObj(cond) && cond.field === fid;

/** [script] with every `设置.[fid] = [from]` made to say [to] (in quotes, as a choice's value is written). */
export function renameValueInScript(script: string, fid: string, from: string, to: string): string {
  return putAt(script, readsOf(script).reads.flatMap((r) => r.kind !== "branch" || r.field !== fid ? []
    : r.cases.filter((c) => !c.otherwise && c.text === from).map((c) => ({ line: c.line, col: c.col, len: c.len, text: valueWord(to) }))));
}
