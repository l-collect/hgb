/**
 * 设置抽屉 (Drawer.dc.html): the chosen card's settings in plain words, each change written back into its line at once
 * (the same text the script view edits). What is looked for is named from the game's UI library, never drawn here.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Obj } from "../api";
import { dev, type Sample } from "../api";
import { pctStyle, placeBox, type Placed } from "../layout";
import { elementNote, placeNamed, plainElement } from "../library";
import { str } from "../model";
import { newestSample } from "../ScreenPick";
import type { ScriptNames } from "../ScriptEditor";
import { braceFit, caseName, readsAsNumber, slotOf, spanOf, valuesOf, valueWord, type Slot } from "../settingUse";
import { NewConfigDialog } from "../config/NewConfigDialog";
import { numberPreset } from "../config/fields";
import { look, type LookCtx, YES_NO } from "./graph";
import { argOf, CLAUSES, condOf, ELSE_WORD, limitOf, limits, numbersAfter, oneCond, putSpan, quote, quotedOf, secondsOf, setArg, setLimit, setNumber, setQuoted, setSeconds, settingOfCases, splitLine, targetOf, tokens, writeCond,
  type Doc, type Limit, type OneCond, type Place, type Span, type Stmt } from "./script";
import c from "./Canvas.module.css";

export interface DrawerProps {
  doc: Doc; stmt: Stmt; ctx: LookCtx;
  /** Puts [code] as line [line]'s statement (indentation and comment kept). */
  setCode: (line: number, code: string) => void;
  /** Replaces the whole text (adding or taking away case lines). */
  edit: (op: { kind: "remove"; line: number } | { kind: "insert"; place: Place; lines: string[] }) => void;
  onAdd: (place: Place) => void;
  onFold: (line: number) => void; folded: boolean;
  onClose: () => void; onScript: (line: number) => void; onSnippet: (name: string) => void;
  fields: Obj[]; taskId?: string; stepId?: string; names: ScriptNames; game: string;
  readOnly: boolean; issue: { reason: string; warning: boolean } | null;
  onDelete: () => void;
  saved: string;
}

export function Drawer(p: DrawerProps) {
  const { stmt: s, doc } = p;
  const raw = doc.lines[s.line - 1] ?? "";
  const { code } = splitLine(raw);
  const lk = look(s, raw, p.ctx);
  const put = (next: string) => { if (!p.readOnly && next !== code) p.setCode(s.line, next); };
  const word = s.word;
  const title = s.kind === "case" ? "一种情况" : lk.title;
  const cond = condOf(s, code);

  let body: ReactNode;
  switch (s.kind) {
    case "tap": case "drag": {
      const t = targetOf(code);
      body = <>
        {t && <Target at={t} code={code} put={put} p={p} tap />}
        {t?.value !== "命中格" && <NumberSlot label="找不到时最多等" unit="秒" code={code} put={put} word={word} p={p} optional />}
        {s.kind === "tap" && <NumberSlot label="最多点几次" unit="次" code={code} put={put} word={word} p={p} optional />}
      </>;
      break;
    }
    case "wait": case "if": {
      // 设置 / 标志 / 见过 / 计 look at no screen: no 最多 N秒, no 看刚才. 看刚才 waits no more either.
      const screen = !!cond && !/^(没\s+)?(设置|标志|见过|计)\./.test(cond.value);
      const again = s.kind === "if" && tokens(code).some((t) => !t.quoted && t.text === "看刚才");
      body = <>
        {cond && <Target at={{ ...cond, one: oneCond(cond.value) }} code={code} put={put} p={p} again={again} />}
        {s.kind === "if" && screen && <label className={c.row}><input type="checkbox" checked={again} disabled={p.readOnly}
          onChange={() => put(again ? code.replace(/\s+看刚才(?=\s|$)/, "") : `${setLimit(code, "秒", null)} 看刚才`)} />看刚才的画面，不再等</label>}
        {screen && !again && <NumberSlot label="最多等" unit="秒" code={code} put={put} word={word} p={p} optional />}
        {s.kind === "if" && <Else s={s} p={p} />}
      </>;
      break;
    }
    case "pause":
      body = <NumberField label="等多久" value={secondsOf(code)?.value ?? ""} unit="秒" slot={slotOf("等", "秒", "")} p={p} onChange={(x) => put(setSeconds(code, x ?? "1"))} />;
      break;
    case "go": {
      const a = argOf(code)?.value ?? "";
      body = <>
        <div className={c.fl}><label>去哪个页面</label>
          <select className={c.select} value={a} disabled={p.readOnly} onChange={(e) => put(setArg(code, e.target.value))}>
            {!p.names.pages.includes(a) && <option value={a}>{a || "—"}</option>}
            {p.names.pages.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <span className={c.hint}>按页面图走最短的路过去</span></div>
      </>;
      break;
    }
    case "repeat": {
      const until = !!cond;
      body = <><NumberSlot label="最多几次" unit="次" code={code} put={put} word={word} p={p} />
        {cond ? <><Target at={{ ...cond, one: oneCond(cond.value) }} code={code} put={put} p={p} label="直到" />
          <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => put(code.slice(0, cond.from).replace(/\s*直到\s*$/, ""))}>去掉「直到」</button></>
          : <button type="button" className={c.btn} disabled={p.readOnly || !!s.else} onClick={() => put(`${code} 直到 ${plainElement(p.names.lib)}`)}>＋ 直到什么</button>}
        {!until && <Else s={s} p={p} />}
        <button type="button" className={c.btn} onClick={() => p.onFold(s.line)}>{p.folded ? "在画板上展开这一组" : "在画板上折叠这一组"}</button></>;
      break;
    }
    case "each": {
      const m = /^逐个\s+(\S+)\s+在\s+(.+)$/.exec(code);
      body = <>
        <TextField label="名字" value={m?.[1] ?? ""} p={p} onCommit={(x) => put(`逐个 ${x.replace(/\s+/g, "") || "名"} 在 ${m?.[2] ?? "甲、乙"}`)} hint="下面写 {名字}，每遍换成一个值" />
        <TextField label="每个值（顿号分开）" value={m?.[2] ?? ""} p={p} onCommit={(x) => put(`逐个 ${m?.[1] ?? "名"} 在 ${x.trim() || "甲、乙"}`)} />
      </>;
      break;
    }
    case "cases":
      body = settingOfCases(s) ? <SettingCases s={s} p={p} field={settingOfCases(s)!} /> : <><Cases s={s} p={p} /><NumberSlot label="最多等" unit="秒" code={code} put={put} word={word} p={p} optional /></>;
      break;
    case "scan": {
      const grids = [...p.names.lib.elements.values()].filter((e) => e.kind === "网格").map((e) => e.name);
      const a = argOf(code)?.value ?? "", missing = ["有", "最后", "无"].filter((x) => !s.children.some((k) => k.word === x));
      body = <><Pick label="哪个网格" value={a} list={grids} p={p} onChange={(x) => put(setArg(code, x))} />
        <div className={c.row}>{missing.map((x) => <button key={x} type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.edit({ kind: "insert", place: s.children.length ? { kind: "after", line: s.children.at(-1)!.line } : { kind: "first", parent: s.line, branch: "children" }, lines: [x] })}>＋ {x}</button>)}</div></>;
      break;
    }
    case "case":
      body = <>{s.parent?.kind !== "scan" && s.word !== "其他" && <TextField label="情况名" value={s.word} p={p} onCommit={(x) => put(plainName(x, s.word) + code.slice(s.word.length))} />}
        {cond && <Target at={{ ...cond, one: oneCond(cond.value) }} code={code} put={put} p={p} />}
        <span className={c.hint}>{s.children.length ? `下面 ${s.children.length} 句` : "这一支还是空的"}</span>
        <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.onAdd({ kind: "first", parent: s.line, branch: "children" })}>＋ 接一句</button></>;
      break;
    case "flow":
      body = <Flow s={s} p={p} code={code} put={put} />;
      break;
    case "clause": {
      const over = s.children.find((k) => k.kind === "overflow");
      const rename = !["入口", "善后", "跳过", "输了"].includes(s.word);
      const q = ["结束", "停"].includes(s.word) ? quotedOf(code) : null;
      const opt = (x: string, label: string) => { const on = new RegExp(`\\s${x}(?=\\s|$)`).test(code);
        return <button key={x} type="button" aria-pressed={on} disabled={p.readOnly} onClick={() => put(on ? code.replace(new RegExp(`\\s+${x}(?=\\s|$)`), "") : `${x.startsWith("记") ? code.replace(/\s+记\s+[胜败](?=\s|$)/, "") : code} ${x}`)}>{label}</button>; };
      body = <>
        {rename && <TextField label="名字" value={argOf(code)?.value ?? ""} p={p} onCommit={(x) => put(setArg(code, plainName(x, "名字")))} />}
        {cond && <Target at={{ ...cond, one: oneCond(cond.value) }} code={code} put={put} p={p} />}
        {q && <TextField label="原因" value={q.value} p={p} onCommit={(x) => put(setQuoted(code, x || "原因"))} />}
        {s.word === "阶段" && <>
          <div className={c.fl}><label>认到时</label><div className={c.segs} role="group" aria-label="认到时">{opt("可停", "可停")}{opt("记 胜", "记胜")}{opt("记 败", "记败")}{opt("轮末", "轮末")}</div></div>
          <NumberSlot label="连续最多几次" unit="次" code={code} put={put} word={word} p={p} optional />
          <div className={c.row}>{over ? <><button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.onAdd({ kind: "first", parent: over.line, branch: "children" })}>＋ 超出时做什么</button>
              <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.edit({ kind: "remove", line: over.line })}>去掉「超出」</button></>
            : <button type="button" className={c.btn} disabled={p.readOnly || !s.children.length} onClick={() => p.edit({ kind: "insert", place: { kind: "after", line: s.children.at(-1)!.line }, lines: ["超出", "  等 1秒"] })}>＋ 超出</button>}</div>
        </>}
        {CLAUSES[s.word] !== "no" && <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.onAdd({ kind: "first", parent: s.line, branch: "children" })}>＋ 接一句</button>}
      </>;
      break;
    }
    case "use": {
      const a = argOf(code)?.value ?? "";
      body = <div className={c.fl}><label>用哪个片段</label>
        <select className={c.select} value={a} disabled={p.readOnly} onChange={(e) => put(setArg(code, e.target.value))}>
          {!p.names.snippets.includes(a) && <option value={a}>{a || "—"}</option>}
          {p.names.snippets.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <button type="button" className={c.link} style={{ alignSelf: "flex-start" }} onClick={() => p.onSnippet(a)}>打开片段 ›</button></div>;
      break;
    }
    case "result": case "stop":
      body = <TextField label={s.kind === "result" ? "写什么结果" : "停下的原因"} value={quotedOf(code)?.value ?? ""} p={p} onCommit={(x) => put(quotedOf(code) ? setQuoted(code, x || "…") : `${word} ${quote(x || "…")}`)} />;
      break;
    case "report": case "reset": case "flag":
      body = <TextField label={s.kind === "report" ? "事件名" : s.kind === "flag" ? "标志名" : "计数名"} value={argOf(code)?.value ?? ""} p={p} onCommit={(x) => put(setArg(code, plainName(x, "名")))} />;
      break;
    case "record":
      body = <Pick label="这一局" value={argOf(code)?.value ?? ""} list={["胜", "败"]} p={p} onChange={(x) => put(`记 ${x}`)} />;
      break;
    case "raw":
      body = <div className={c.warn}>这一句画板认不出，原样保留。要改请去脚本。</div>;
      break;
    default:
      body = null;
  }

  return (
    <aside className={c.drawer} aria-label={`${title} 设置`} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); p.onClose(); } }}>
      <div className={c.dh}>
        <span className={c.ic} data-group={lk.group}>{lk.icon}</span>
        <b>{title}</b>
        <button type="button" className={c.toLine} onClick={() => p.onScript(s.line)}>脚本第 {s.line} 行 ›</button>
        <button type="button" className={c.x} aria-label="关闭" title="关闭 Esc" onClick={p.onClose}>✕</button>
      </div>
      <div className={c.db}>
        {p.issue && <div className={p.issue.warning ? c.warn : c.err}>{p.issue.warning ? "提醒 · " : ""}{p.issue.reason}</div>}
        {body}
        <RawLine code={code} p={p} put={put} readOnly={p.readOnly || s.kind === "raw"} />
      </div>
      <div className={c.df}>
        {!p.readOnly && s.kind !== "else" && <button type="button" className={c.btn} onClick={p.onDelete}>删除这一句</button>}
        <span style={{ flex: 1 }} />
        <span className={c.muted}>{p.readOnly ? "只读" : p.saved}</span>
      </div>
    </aside>
  );
}

/** The line as written (without indentation): for whatever the fields above do not cover. */
/** What was typed but not yet written back is written when the field goes away (another card chosen, 脚本 opened, ⌘E). */
function useCommitOnLeave(pending: boolean, commit: () => void) {
  const live = useRef({ pending, commit }); live.current = { pending, commit };
  useEffect(() => () => { if (live.current.pending) live.current.commit(); }, []);
}
function RawLine({ code, put, readOnly }: { code: string; p: DrawerProps; put: (x: string) => void; readOnly: boolean }) {
  const [v, setV] = useState(code);
  useEffect(() => setV(code), [code]);
  useCommitOnLeave(!readOnly && !!v.trim() && v !== code, () => put(v.trim()));
  return <div className={c.fl}><label>这一句</label>
    <input className={`${c.input} ${c.mono}`} value={v} readOnly={readOnly} spellCheck={false} aria-label="这一句的原文"
      onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() && v !== code) put(v.trim()); }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } if (e.key === "Escape" && v !== code) { setV(code); e.preventDefault(); } }} />
    {!readOnly && <span className={c.hint}>回车写回；缩进和注释不用管</span>}
  </div>;
}

function TextField({ label, value, onCommit, p, hint, mono }: { label: string; value: string; onCommit: (v: string) => void; p: DrawerProps; hint?: string; mono?: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useCommitOnLeave(!p.readOnly && v !== value, () => onCommit(v.trim()));
  return <div className={c.fl}><label>{label}</label>
    <input className={`${c.input} ${mono ? c.mono : ""}`} value={v} readOnly={p.readOnly} onChange={(e) => setV(e.target.value)}
      onBlur={() => { if (v !== value) onCommit(v.trim()); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
    {hint && <span className={c.hint}>{hint}</span>}
  </div>;
}

/** A name a line can hold as one word (no space, quote, @, #, brace or dot). */
const plainName = (x: string, otherwise: string) => x.replace(/[\s"“”@#{}.]/g, "").slice(0, 30) || otherwise;

/** One of a list, the written one kept when the list lacks it. */
function Pick({ label, value, list, p, onChange, note }: { label: string; value: string; list: string[]; p: DrawerProps; onChange: (x: string) => void; note?: (x: string) => string }) {
  return <div className={c.fl}><label>{label}</label>
    <select className={c.select} value={value} disabled={p.readOnly} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {!list.includes(value) && <option value={value}>{value || "—"}（找不到）</option>}
      {list.map((x) => <option key={x} value={x}>{x}{note ? note(x) : ""}</option>)}
    </select></div>;
}

/**
 * What a line looks for: one thing of the library (页面.元素, a page) or a text in a named area, with 没 in a condition;
 * anything longer (且, 或, 设置, a list's item) is edited as written.
 */
function Target({ at, code, put, p, tap = false, label, again = false }: { at: Span & { one: OneCond | null }; code: string; put: (x: string) => void; p: DrawerProps; tap?: boolean; label?: string; again?: boolean }) {
  const one = at.one; const lib = p.names.lib;
  const write = (x: OneCond) => put(putSpan(code, at, writeCond(x)));
  if (!one) return <TextField label={label ?? (tap ? "目标" : "条件")} value={at.value} p={p} mono onCommit={(x) => put(putSpan(code, at, x || at.value))} hint={tap ? undefined : "条件用「且」「或」连"} />;
  // A page is only waited for (never 没, never 看刚才); a red dot only looked at with 看刚才, which reads no colours.
  const names = [...(tap || again || one.not ? [] : p.names.condPages), ...[...lib.elements.values()].filter((e) => !["网格", "答题区", "列表"].includes(e.kind) && (e.kind !== "红点" || again) && !(again && e.kind === "取色")).map((e) => e.name)];
  const isPage = one.name !== null && p.names.condPages.includes(one.name);
  const asText = one.name === null;
  const place = placeNamed(lib, one.at ?? one.name ?? ""); const el = lib.elements.get(one.at ?? one.name ?? "");
  return <>
    <div className={c.fl}><label>{label ?? (tap ? "目标" : "看什么")}</label>
      <div className={c.segs} role="group" aria-label="看什么">
        <button type="button" aria-pressed={!asText} disabled={p.readOnly} onClick={() => asText && write({ ...one, name: names[0] ?? "页面.元素", text: null, at: null, whole: false })}>元素</button>
        <button type="button" aria-pressed={asText} disabled={p.readOnly} onClick={() => !asText && write({ ...one, name: null, text: el?.text ?? "文字", at: [...lib.areas.keys()][0] ?? "区域名", whole: false })}>文字</button>
      </div>
      {!tap && <label className={c.row}><input type="checkbox" checked={one.not} disabled={p.readOnly || isPage && !one.not} onChange={() => write({ ...one, not: !one.not })} />没有它才算</label>}</div>
    {asText ? <>
      <TextField label="文字" value={one.text ?? ""} p={p} onCommit={(x) => write({ ...one, text: x || "文字" })} />
      <Pick label="在哪找" value={one.at ?? ""} list={[...lib.areas.keys(), ...lib.elements.keys()]} p={p} onChange={(x) => write({ ...one, at: x })} />
    </> : <Pick label="哪一个" value={one.name ?? ""} list={names} p={p} onChange={(x) => write({ ...one, name: x })} note={(x) => { const e = lib.elements.get(x); return e ? `（${elementNote(e)}）` : "（页面）"; }} />}
    {el?.template && <div className={c.field}><span className={c.tplBig}><img src={dev.templateImage(p.game, el.template)} alt={el.template} onError={(e) => { e.currentTarget.style.display = "none"; }} /></span><span className={c.hint}>{el.template}</span></div>}
    {place && <Where place={place} game={p.game} />}
  </>;
}

/** The newest picture with where the thing is predicted on it. */
function Where({ place, game }: { place: Placed; game: string }) {
  const [sample, setSample] = useState<Sample | null | undefined>(undefined);
  useEffect(() => { let live = true; newestSample(game).then((x) => { if (live) setSample(x); }, () => { if (live) setSample(null); }); return () => { live = false; }; }, [game]);
  if (!sample) return <div className={c.screen} style={{ height: 80, display: "grid", placeItems: "center" }}><span style={{ position: "static", color: "var(--color-faint)", textShadow: "none" }}>{sample === null ? "没有画面" : "…"}</span></div>;
  const r = placeBox(place, [sample.width, sample.height]);
  return <div className={c.screen}><img src={dev.sampleImage(sample.id)} alt="最近画面" />
    <i style={pctStyle(r.map((v, i) => v / (i % 2 ? sample.height : sample.width)))} />
    <span>最近画面 · {new Date(sample.createdAt).toTimeString().slice(0, 5)}</span></div>;
}

/** A 流程: its limits, and its lines — those with a card, and 标志 and 收尾, which have none. */
function Flow({ s, p, code, put }: { s: Stmt; p: DrawerProps; code: string; put: (x: string) => void }) {
  const top = limits(code)[0];
  const head = (label: string, word: string, unit: string, start: string, add: string) => { const l = numbersAfter(code, word, [unit])[0];
    return <NumberField label={label} value={l?.value ?? ""} unit={unit} slot={slotOf("流程", unit, `${word} `)} p={p} optional={word !== "最长"} start={start}
      onChange={(v) => put(l ? setNumber(code, l, v ?? (word === "最长" ? start : null)) : v === null ? code : `${code} ${word} ${add.replace("N", v)}`)} />; };
  const last = s.children.at(-1);
  const addLine = (lines: string[]) => p.edit({ kind: "insert", place: last ? { kind: "after", line: last.line } : { kind: "first", parent: s.line, branch: "children" }, lines });
  const el = plainElement(p.names.lib);
  const fresh = (base: string) => { const taken = s.children.map((k) => argOf(k.text)?.value); let n = 1; while (taken.includes(n === 1 ? base : `${base}${n}`)) n++; return n === 1 ? base : `${base}${n}`; };
  return <>
    <TextField label="名字" value={argOf(code)?.value ?? ""} p={p} onCommit={(x) => put(setArg(code, plainName(x, "名字")))} />
    <FlowLimit l={top} code={code} put={put} p={p} />
    {head("最长", "最长", "分钟", "30", "N分钟")}
    {head("连败几次停", "连败", "次停", "3", "N 次停")}
    <div className={c.fl}><label>每一行</label>
      {s.children.map((k) => <div key={k.line} className={c.caseRow}>
        <span className={c.mono} style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={k.text}>{k.word} {argOf(k.text)?.value}</span>
        <button type="button" className={c.link} onClick={() => p.onScript(k.line)}>改</button>
        <button type="button" className={c.link} disabled={p.readOnly || s.children.length < 2} onClick={() => p.edit({ kind: "remove", line: k.line })}>删</button>
      </div>)}
      <div className={c.row}>
        {([["阶段", [`阶段 ${fresh("新阶段")} ${el}`, `  点 ${el}`]], ["结束", [`结束 ${fresh("名字")} ${el} "原因"`]], ["停", [`停 ${fresh("名字")} ${el} "原因"`]], ["完成", [`完成 ${fresh("名字")} ${el}`]], ["标志", [`标志 ${fresh("标志名")}`]], ["收尾", ["收尾 超时 \"到时间停下\""]],
          ...(s.children.some((k) => k.word === "入口") ? [] : [["入口", ["入口", "  等 1秒"]]]), ...(s.children.some((k) => k.word === "善后") ? [] : [["善后", ["善后", "  等 1秒"]]])] as [string, string[]][])
          .map(([name, lines]) => <button key={name} type="button" className={c.btn} disabled={p.readOnly} onClick={() => addLine(lines)}>＋ {name}</button>)}
      </div></div>
  </>;
}
/** 最多 N 局 / 轮 / 胜, or none of them (then a 完成 has to end the flow). */
function FlowLimit({ l, code, put, p }: { l: Limit | undefined; code: string; put: (x: string) => void; p: DrawerProps }) {
  const unit = l?.unit ?? "局";
  return <><NumberField label="最多" value={l?.value ?? ""} unit={unit} slot={slotOf("流程", unit)} p={p} optional start="10"
      onChange={(v) => put(l ? setNumber(code, l, v) : v === null ? code : `${code} 最多 ${v} 局`)} />
    {l && <div className={c.segs} role="group" aria-label="按什么算">{["局", "轮", "胜"].map((u) => <button key={u} type="button" aria-pressed={u === unit} disabled={p.readOnly} onClick={() => put(code.slice(0, l.valueTo) + (l.spaced ? " " : "") + u + code.slice(l.to))}>{u}</button>)}</div>}</>;
}

/** 否则 / 用完: go on below, or do something else first. */
function Else({ s, p }: { s: Stmt; p: DrawerProps }) {
  const word = ELSE_WORD[s.kind]!; const said = s.kind === "if" ? `${YES_NO.if![1]}（否则）` : word;
  return <div className={c.fl}><label>{said}</label>
    <span className={c.hint}>{s.else ? `另做 ${s.else.children.length} 句，再往下走` : "直接往下走"}</span>
    <div className={c.row}>
      <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.onAdd({ kind: "first", parent: s.line, branch: "else" })}>＋ {word}时做什么</button>
      {s.else && <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.edit({ kind: "remove", line: s.else!.line })}>去掉这一支</button>}
    </div></div>;
}

/** A number in a place a setting may be read (`最多 {x}秒`): fixed, or 读配置项. */
function NumberSlot({ label, unit, code, put, word, p, optional }: { label: string; unit: string; code: string; put: (x: string) => void; word: string; p: DrawerProps; optional?: boolean }) {
  const l = limitOf(code, unit);
  return <NumberField label={label} value={l?.value ?? ""} unit={unit} slot={slotOf(word, unit)} p={p} optional={optional}
    onChange={(v) => put(setLimit(code, unit, v))} />;
}

function NumberField({ label, value, unit, slot, p, onChange: write, optional, hint, start }: { label: string; value: string; unit: string; slot: Slot | null; p: DrawerProps;
  onChange: (v: string | null) => void; optional?: boolean; hint?: string; start?: string }) {
  const reads = value.startsWith("{");
  // Only a number the place takes (or {配置项}) is written: anything else puts back what was there.
  const [bad, setBad] = useState(false);
  const onChange = (v: string | null) => {
    const ok = v === null || v.startsWith("{") || /^\d+(\.\d+)?$/.test(v) && (!slot || (slot.above ? Number(v) > slot.min : Number(v) >= slot.min) && Number(v) <= slot.max && (!slot.integer || Number.isInteger(Number(v))));
    setBad(!ok); if (ok) write(v); else setTyped(value);
  };
  const ref = reads ? /^\{\s*([^{}|/\s]+)\s*(\/\s*\d+\s*)?(?:\|\s*([^{}]*?)\s*)?\}$/.exec(value) : null;
  const [creating, setCreating] = useState(false);
  const canRead = !!slot && !!p.taskId;
  const numbers = p.fields.filter(readsAsNumber);
  const n = reads || value === "" ? null : Number(value);
  const step = slot?.integer ? 1 : n !== null && !Number.isInteger(n) ? 0.5 : 1;
  const bump = (d: number) => { const base = n ?? (slot?.integer ? 1 : 1); const next = Math.max(slot?.integer ? 1 : step, Math.round((base + d) * 10) / 10); onChange(String(next)); };
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  useCommitOnLeave(!p.readOnly && typed !== value && typed.trim() !== "", () => onChange(typed.trim()));
  const choose = (id: string) => {
    const f = p.fields.find((x) => String(x.id) === id);
    const fit = f && slot ? braceFit(f, slot) : null;
    onChange(`{${id}${fit?.needDefault ? `|${fit.needDefault}` : ""}}`);
  };
  return <div className={c.fl}><label>{label}</label>
    {canRead && <div className={c.segs} role="group" aria-label={`${label}：固定或读配置项`}>
      <button type="button" aria-pressed={!reads && value !== ""} disabled={p.readOnly} onClick={() => reads ? onChange(ref?.[3] || String(spanOf(p.fields.find((x) => String(x.id) === ref?.[1]) ?? {})?.[0] ?? (unit === "次" ? 3 : 2))) : value === "" && onChange(start ?? (unit === "次" ? "3" : "5"))}>固定</button>
      <button type="button" aria-pressed={reads} disabled={p.readOnly} onClick={() => { if (!reads) { const first = numbers.find((f) => braceFit(f, slot).ok); if (first) choose(String(first.id)); else setCreating(true); } }}>读配置项</button>
      {optional && <button type="button" aria-pressed={value === ""} disabled={p.readOnly} onClick={() => onChange(null)}>不写</button>}
    </div>}
    {!reads && (value !== "" || !optional) && <div className={c.row}>
      <span className={c.stepper}>
        <button type="button" aria-label="减" disabled={p.readOnly} onClick={() => bump(-step)}>−</button>
        <input value={typed} inputMode="decimal" aria-label={label} readOnly={p.readOnly} onChange={(e) => setTyped(e.target.value)}
          onBlur={() => { if (typed !== value) onChange(typed.trim() === "" ? (optional ? null : value) : typed.trim()); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        <span className={c.unit}>{unit}</span>
        <button type="button" aria-label="加" disabled={p.readOnly} onClick={() => bump(step)}>+</button>
      </span>
      {optional && !canRead && value !== "" && <button type="button" className={c.link} disabled={p.readOnly} onClick={() => onChange(null)}>不写</button>}
    </div>}
    {!reads && value === "" && optional && !canRead && <span className={c.hint}><button type="button" className={c.link} disabled={p.readOnly} onClick={() => onChange(start ?? (unit === "次" ? "3" : "5"))}>＋ 写上</button></span>}
    {reads && ref && <>
      <div className={c.row}>
        <select className={c.select} style={{ flex: 1 }} value={ref[1]} disabled={p.readOnly} aria-label="读哪个配置项" onChange={(e) => e.target.value === "__new" ? setCreating(true) : choose(e.target.value)}>
          {!numbers.some((f) => String(f.id) === ref[1]) && <option value={ref[1]}>{ref[1]}（找不到）</option>}
          {numbers.map((f) => { const fit = slot ? braceFit(f, slot) : { ok: true, short: "" }; const sp = spanOf(f);
            return <option key={String(f.id)} value={String(f.id)} disabled={!fit.ok}>{str(f.label) ?? String(f.id)}{sp ? ` · ${sp[0]}–${sp[1]}${str(f.unit) ? ` ${str(f.unit)}` : ""}` : ""}{fit.ok ? "" : `（${fit.short}）`}</option>; })}
          <option value="__new">＋ 新建配置项</option>
        </select>
      </div>
      <span className={c.hint}>玩家在任务参数里设；试跑用测试值 {p.ctx.test(ref[1]) ?? "—"}{ref[3] ? ` · 没设时 ${ref[3]}` : ""}</span>
    </>}
    {hint && <span className={c.hint}>{hint}</span>}
    {bad && <span className={c.err}>{slot ? `${slot.above ? `大于 ${slot.min}` : slot.min}–${slot.max}${slot.integer ? " 的整数" : ""}` : "要写数字"}</span>}
    {creating && p.taskId && <NewConfigDialog taskId={p.taskId} stepId={p.stepId} kinds={["number"]} place={`第 ${p.stmt.line} 行 · ${label}`}
      preset={{ label: "", widget: "NUMBER", recommended: n ?? undefined, ...numberPreset(slot, n, unit) }}
      onDone={(id) => { setCreating(false); if (id) onChange(`{${id}}`); }} />}
  </div>;
}

/** 分情况: each case's name and condition, one more, one fewer. */
function Cases({ s, p }: { s: Stmt; p: DrawerProps }) {
  return <div className={c.fl}><label>情况（每种一条支路）</label>
    {s.children.map((k) => <div key={k.line} className={c.caseRow}>
      <span className={c.mono} style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={k.text}>{k.word} <span className={c.muted}>{k.children.length} 句</span></span>
      <button type="button" className={c.link} onClick={() => p.onScript(k.line)}>改</button>
      <button type="button" className={c.link} disabled={p.readOnly || s.children.length < 2} onClick={() => p.edit({ kind: "remove", line: k.line })}>删</button>
    </div>)}
    <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.edit({ kind: "insert", place: s.children[0]?.word === "其他" || !s.children.length ? { kind: "first", parent: s.line, branch: "children" } : { kind: "after", line: s.children.filter((k) => k.word !== "其他").at(-1)!.line },
      lines: [`${caseName("", s.children.map((k) => k.word))} ${plainElement(p.names.lib)}`] })}>＋ 加一种情况</button>
    {!s.children.some((k) => k.word === "其他") && <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => p.edit({ kind: "insert", place: { kind: "after", line: s.children.at(-1)!.line }, lines: ["其他"] })}>＋ 其他</button>}
  </div>;
}

/** 分情况 on a setting: a branch per value (missing ones offered). */
function SettingCases({ s, p, field }: { s: Stmt; p: DrawerProps; field: string }) {
  const f = p.fields.find((x) => String(x.id) === field);
  const vals = f ? valuesOf(f) : [];
  const valueAt = (k: Stmt) => /设置\.[^=!<>\s]+\s*(>=|<=|=)\s*(.+)$/.exec(k.text);
  const plain = (x: string) => x.trim().replace(/^["“]|["”]$/g, "").replace(/^true$/, "开").replace(/^false$/, "关");
  const written = s.children.map((k) => { const m = valueAt(k); return m?.[1] === "=" ? plain(m[2]) : null; });
  const missing = vals.filter((v) => !written.includes(v.word));
  const other = s.children.some((k) => k.word === "其他");
  // A value goes next to the values, 其他 last.
  const add = (line: string) => {
    const last = s.children.filter((k) => k.word !== "其他").at(-1);
    p.edit({ kind: "insert", place: last ? { kind: "after", line: last.line } : { kind: "first", parent: s.line, branch: "children" }, lines: [line] });
  };
  return <>
    <div className={c.fl}><label>按哪个配置项分</label><span>{f ? str(f.label) ?? field : `${field}（找不到）`} <code className={c.mono}>设置.{field}</code></span></div>
    <div className={c.fl}><label>情况</label>
      {s.children.map((k, i) => { const v = vals.find((x) => x.word === written[i]); const m = valueAt(k);
        return <div key={k.line} className={c.caseRow}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b>{v?.label ?? (m ? `${m[1] === "=" ? "" : m[1]} ${m[2]}`.trim() : k.word)}</b>
            <span className={c.muted}> · {k.children.length ? `${k.children.length} 句` : "空"}</span></span>
          <button type="button" className={c.link} disabled={p.readOnly} onClick={() => p.onAdd({ kind: "first", parent: k.line, branch: "children" })}>接一句</button>
          <button type="button" className={c.link} disabled={p.readOnly || s.children.length < 2} onClick={() => p.edit({ kind: "remove", line: k.line })}>删</button>
        </div>; })}
      {missing.length > 0 && !other && <div className={c.warn}>提醒 · {missing.map((m) => `「${m.label}」`).join("")} 没写分支，选它时什么也不做</div>}
      {missing.length > 0 && <div className={c.row}>{missing.slice(0, 6).map((m) => <button key={m.word} type="button" className={c.btn} disabled={p.readOnly}
        onClick={() => add(`${caseName(m.value, s.children.map((k) => k.word))} 设置.${field} = ${valueWord(m.value)}`)}>＋ {m.label}</button>)}</div>}
      {!other && <button type="button" className={c.btn} disabled={p.readOnly} onClick={() => add("其他")}>＋ 其他（可空）</button>}
    </div>
  </>;
}
