import { useEffect, useMemo, useRef, useState } from "react";
import { ApiFailure } from "../../api/client";
import { Pill, SegmentTabs } from "../../components/ui";
import { dev, thumbFallback, type Json, type Obj, type Sample } from "./api";
import { failure, useDev } from "./context";
import { GameCard } from "./GamePage";
import { elementPath } from "./element/path";
import { Dot, Icon, IconButton, Tile, type StateTone } from "./kit";
import { uiLibOf } from "./library";
import { describeInterruption, InterruptionForm } from "./Interruptions";
import { childIds, inlineStates, isObj, objs, states, str, target } from "./model";
import { judge, pageProbe, PageDefForm, RouteForm, serverIdOf, useLibrarySave, type Cell, type Column, type JudgeTable } from "./PageGraph";
import { conditionsOf, entryId, pageWaits, recognitionLine, type Wait } from "./StatesPage";
import { useDevice } from "./wb";
import { navigate, useQuery } from "../../router";
import w from "./Wb.module.css";
import g from "./Game.module.css";
import st from "./States.module.css";

type Tab = "pages" | "interruptions" | "states";

/** 界面库: the game's pages, interruption pages and states; for a page its recognition, routes and the 判定 matrix (samples × pages). */
export function PagesPage() {
  const { draft, game } = useDev();
  const phone = useDevice();
  const save = useLibrarySave();
  const [tab, setTab] = useState<Tab>("pages");
  // ?page=<id> (the script editor's 在「页面」里打开): that page picked.
  const [pick, setPick] = useState<string | null>(useQuery().get("page"));
  const [samples, setSamples] = useState<Sample[]>([]);
  const [serverWaits, setServerWaits] = useState<Wait[] | null>(null);
  const [table, setTable] = useState<JudgeTable | null>(null);
  const [waitTable, setWaitTable] = useState<JudgeTable | null>(null);
  const [waitKey, setWaitKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [routesOpen, setRoutesOpen] = useState(false);
  const [editRoute, setEditRoute] = useState<string | null>(null);
  const [allRows, setAllRows] = useState(false);
  const detail = useRef<HTMLElement>(null);
  const pass = useRef(0);
  // Which table the running pass fills: a wait's table belongs to the state picked, so changing it drops that pass.
  const passInto = useRef<"pages" | "wait" | null>(null);
  useEffect(() => { dev.samples(game).then(setSamples, () => {}); }, [game]);
  // The server's waits are the draft's, compiled: once per revision (a draft read back again at the same one keeps them).
  const waitsOf = useRef<string | null>(null);
  useEffect(() => {
    if (!draft) return;
    const key = JSON.stringify([game, draft.revision]);
    if (waitsOf.current === key) return;
    waitsOf.current = null;
    let live = true;
    dev.waits(game).then((x) => { if (live) { waitsOf.current = key; setServerWaits(x); } }, () => { if (live) setServerWaits(null); });
    return () => { live = false; };
  }, [game, draft?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setEditing(null); setEditRoute(null); setRoutesOpen(false); setAllRows(false); setWaitTable(null);
    if (passInto.current === "wait") { pass.current++; passInto.current = null; setBusy(false); }
  }, [pick, tab]);
  const waits = useMemo(() => serverWaits ?? (draft ? pageWaits(draft.body) : []), [serverWaits, draft]);
  const uiLib = useMemo(() => uiLibOf(draft?.body, game), [draft, game]);
  if (!draft) return null;
  const app = target(draft.body, game);
  const library = isObj(app?.library) ? app!.library : {};
  const pages = objs(library.pages), routes = objs(library.routes), interruptions = objs(library.interruptions);
  const known = states(draft.body, game);
  const stateList: { key: string; state: Obj; where: string }[] = [
    ...known.map((s) => ({ key: `lib/${String(s.id)}`, state: s, where: "状态库" })),
    ...inlineStates(draft.body),
  ];
  const lib = objs(draft.body.snippets);
  const taken = app ? childIds(app) : [];
  const device = phone?.online ? phone.id : null;
  const nameOf = (id: string) => str(pages.find((p) => p.id === id)?.name) ?? id;

  // What the server can judge pages by: library states and every wait's candidates.
  const serverKnown = new Set<string>([...known.map((s) => String(s.id)), ...waits.flatMap((x) => x.states.map(entryId)).filter((x): x is string => !!x)]);
  const columns: Column[] = pages.map((p) => ({ id: String(p.id), serverId: serverIdOf(p, serverKnown), probe: pageProbe(p) }));
  const prio = new Map(pages.map((p) => [String(p.id), typeof p.priority === "number" ? p.priority : 0]));
  const analysis = analyse(table, pages, samples, prio);

  const run = async (cols: Column[], phoneOnly: boolean, into: "pages" | "wait") => {
    const n = ++pass.current;
    passInto.current = into;
    setBusy(true); setText(null);
    const set = into === "pages" ? setTable : setWaitTable;
    const before = into === "pages" ? table : waitTable;
    const merge = (t: JudgeTable): JudgeTable => !phoneOnly || !before ? t : {
      ...t, by: "phone", rows: before.rows.map((r) => { const got = t.rows.find((x) => x.sample === r.sample)?.cells;
        return { ...r, cells: typeof got === "string" ? got : typeof r.cells === "string" ? r.cells : { ...r.cells, ...(got ?? {}) } }; }),
    };
    try { await judge(game, cols, samples, device, (t) => { if (n === pass.current) set(merge(t)); }, () => n === pass.current, phoneOnly); }
    catch (error) { if (n === pass.current) setText(error instanceof Error && !(error instanceof ApiFailure) ? error.message : failure(error)); }
    if (n === pass.current) { setBusy(false); passInto.current = null; }
  };

  const elementsIn = (page: string) => [...uiLib.elements.keys()].filter((n) => n.startsWith(`${page}.`)).length;
  const count = { pages: pages.length, interruptions: interruptions.length, states: stateList.length };
  const listItems: { id: string; name: string; aside?: React.ReactNode; indent?: boolean; sub?: string; shot?: Sample; tone?: StateTone }[] =
    tab === "pages" ? pages.map((p) => ({ id: String(p.id), name: str(p.name) ?? String(p.id), aside: pagePill(analysis.byPage.get(String(p.id))), shot: shotOf(samples, str(p.name) ?? String(p.id), String(p.id), table),
      sub: [`能去 ${new Set(routes.filter((r) => r.from === p.id).map((r) => r.to)).size} 页`, elementsIn(str(p.name) ?? String(p.id)) ? `${elementsIn(str(p.name) ?? String(p.id))} 个元素` : ""].filter(Boolean).join(" · ") }))
      : tab === "interruptions" ? interruptions.map((p) => ({ id: String(p.id), name: str(p.name) ?? String(p.id), sub: `最多关 ${typeof p.maximum === "number" ? p.maximum : 3} 次` }))
      : stateList.map((x) => ({ id: x.key, name: str(x.state.name) ?? str(x.state.id) ?? "", sub: x.where === "状态库" ? "状态库" : x.where, indent: !!str(x.state.base) }));
  /** Medium and narrow: the detail is under the list; what was chosen comes into view. */
  const show = () => { if (detail.current && detail.current.getBoundingClientRect().top > 400) setTimeout(() => detail.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); };
  const choose = (id: string) => { setPick(id); setEditing(null); show(); };
  const current = listItems.find((x) => x.id === pick) ?? listItems[0];

  const right = (() => {
    if (editing === "new") {
      if (tab === "pages") return <PageDefForm known={known} taken={taken} onCancel={() => setEditing(null)}
        onSave={async (next) => { const p = await save("pages", null, next); if (p) setText(p); else { setEditing(null); setPick(String(next.id)); } }} />;
      if (tab === "interruptions") return <InterruptionForm lib={lib} known={known} taken={taken} onCancel={() => setEditing(null)}
        onSave={async (next) => { const p = await save("interruptions", null, next); if (p) setText(p); else { setEditing(null); setPick(String(next.id)); } }} />;
    }
    if (!current) return <div className={`${w.card} ${w.empty}`}>{tab === "states" ? "还没有状态" : "还没有，点「＋」加一个"}</div>;
    if (tab === "pages") {
      const page = pages.find((p) => p.id === current.id)!;
      const pid = String(page.id);
      const mine = routes.filter((r) => r.from === pid || r.to === pid);
      const path = shortest(pages, routes, String(pages[0]?.id ?? ""), pid);
      const info = analysis.byPage.get(pid);
      const relevant = table ? table.rows.filter((r) => allRows || (typeof r.cells === "string") || r.cells[pid]?.holds || r.cells[pid]?.unknown || expected(r.name, nameOf(pid))) : [];
      const others = table ? pages.map((p) => String(p.id)).filter((id) => id !== pid && relevant.some((r) => typeof r.cells !== "string" && (r.cells[id]?.holds || r.cells[id]?.unknown))) : [];
      const unknownCols = table ? columns.filter((c) => table.rows.some((r) => typeof r.cells !== "string" && r.cells[c.id]?.unknown)) : [];
      return (
        <>
          <div className={st.shot}>{current.shot ? <img src={dev.sampleImage(current.shot.id)} alt={`${current.name}的样本`} /> : <span><Icon name="image" size={28} />没样本</span>}</div>
          <div className={st.head}>
            <h2 className={st.title}>{current.name}</h2>
            {elementsIn(current.name) > 0 && <button type="button" className={w.btn} onClick={() => navigate(elementPath({ page: current.name }))}><Icon name="frame" size={18} />看元素</button>}
            <IconButton icon="edit" label="改认法" look="sunken" aria-pressed={editing === pid} onClick={() => setEditing(editing === pid ? null : pid)} />
          </div>
          {editing === pid ? <PageDefForm key={pid} page={page} known={known} onCancel={() => setEditing(null)}
            onSave={async (next) => { const p = await save("pages", pid, next); if (p) setText(p); else setEditing(null); }}
            onDelete={async () => { const p = await save("pages", pid, null); if (p) setText(p); else { setEditing(null); setPick(null); } }} /> : null}
          <section className={st.block}><h3>怎么认</h3><Ways state={page.state} known={known} />
            {typeof page.priority === "number" && page.priority ? <span className={w.muted}>优先级 {page.priority}</span> : null}</section>
          <section className={st.block}><span className={st.head}><h3 className={st.grow}>从这儿能去</h3>
              <button type="button" className={w.linkBtn} aria-expanded={routesOpen} onClick={() => setRoutesOpen(!routesOpen)}>{routesOpen ? "收起路线" : `路线 ${mine.length} 条`}</button></span>
            <span className={st.chips}>{[...new Set(routes.filter((r) => r.from === pid).map((r) => String(r.to)))].map((id) => <button key={id} type="button" className={`${w.btn} ${w.sm}`} onClick={() => choose(id)}>{nameOf(id)}<Icon name="next" size={14} /></button>)}
              {!routes.some((r) => r.from === pid) && <span className={w.muted}>哪儿都去不了</span>}</span>
            <span className={w.muted}>{pid === String(pages[0]?.id) ? "起点" : path ? `${path.ids.map(nameOf).join(" → ")} · 代价 ${path.cost}` : "从起点走不到"}</span>
            {routesOpen && <div className={st.routes}>
              {mine.map((r) => editRoute === r.id
                ? <RouteForm key={String(r.id)} route={r} pages={pages} lib={lib} onCancel={() => setEditRoute(null)}
                    onSave={async (n) => { const p = await save("routes", String(r.id), n); if (p) setText(p); else setEditRoute(null); }}
                    onDelete={async () => { const p = await save("routes", String(r.id), null); if (p) setText(p); else setEditRoute(null); }} />
                : <button key={String(r.id)} type="button" className={`${g.row} ${g.rowButton}`} onClick={() => setEditRoute(String(r.id))}>
                    <b className={g.nowrap}>{nameOf(String(r.from))} → {nameOf(String(r.to))}</b>
                    <span className={`${w.muted} ${g.grow} ${g.clip}`}>片段 {str(lib.find((sn) => sn.id === r.use)?.name) ?? String(r.use)}</span>
                    <span className={`${w.chip} ${w.same}`}>代价 {typeof r.cost === "number" ? r.cost : 1}</span>
                  </button>)}
              {editRoute === "new" ? <RouteForm pages={pages} lib={lib} taken={taken} from={pid} onCancel={() => setEditRoute(null)}
                onSave={async (n) => { const p = await save("routes", null, n); if (p) setText(p); else setEditRoute(null); }} />
                : <button type="button" className={w.btn} style={{ alignSelf: "flex-start" }} disabled={pages.length < 2} onClick={() => setEditRoute("new")}><Icon name="plus" size={18} />路线</button>}
            </div>}
          </section>
          <div className={st.head}>
            <h3>在样本上试</h3>
            <span className={w.muted}>{table ? `${table.by === "server" ? "服务器判" : "手机判"} · ${table.total} 张 · ${Math.max(1, Math.round(table.ms / 1000))} 秒` : device ? "服务器判，判不了的让手机判" : "服务器判"}</span>
            <span className={st.grow} />
            {info && info.conflicts > 0 && <Pill tone="bad">冲突 {info.conflicts}</Pill>}
            {info && info.misses > 0 && <Pill tone="warn">漏判 {info.misses}</Pill>}
            {unknownCols.length > 0 && !busy && <button type="button" className={w.btn} disabled={!device}
              title={device ? undefined : "当前手机不在线"} onClick={() => void run(unknownCols.map((c) => ({ ...c, serverId: null })), true, "pages")}>让手机判这些</button>}
          </div>
          <button type="button" className={`${w.btn} ${editing ? "" : w.primary}`} disabled={busy || !samples.length || !pages.length} onClick={() => void run(columns, false, "pages")}>
            {busy && table ? `判定中 ${table.rows.filter((r) => typeof r.cells === "string" || Object.keys(r.cells).length).length}/${samples.length}…` : busy ? "判定中…" : `在 ${samples.length} 张样本上试`}</button>
          {table ? <>
            <Matrix rows={relevant} cols={[pid, ...others].map((id) => [id, nameOf(id)])} bad={(sample, col) => analysis.conflictRows.get(sample)?.includes(col) ?? false} />
            <div className={st.foot}>
              <span className={`${w.muted} ${st.grow}`}>{verdictLine(pid, nameOf, analysis, relevant)}</span>
              <button type="button" className={st.linkish} onClick={() => setAllRows(!allRows)}>{allRows ? "只看相关" : `全部 ${table.rows.length} 张`}</button>
            </div>
          </> : !samples.length && <span className={w.muted}>还没有样本</span>}
        </>
      );
    }
    if (tab === "interruptions") {
      const page = interruptions.find((p) => p.id === current.id)!;
      const id = String(page.id);
      return (
        <>
          <div className={st.head}>
            <h2 className={st.title}>{current.name}</h2>
            <IconButton icon="edit" label="改" look="sunken" aria-pressed={editing === id} onClick={() => setEditing(editing === id ? null : id)} />
          </div>
          {editing === id && <InterruptionForm key={id} page={page} lib={lib} known={known} onCancel={() => setEditing(null)}
            onSave={async (n) => { const p = await save("interruptions", id, n); if (p) setText(p); else setEditing(null); }}
            onDelete={async () => { const p = await save("interruptions", id, null); if (p) setText(p); else { setEditing(null); setPick(null); } }} />}
          <section className={st.block}><h3>怎么认</h3><Ways state={page.state} known={known} /></section>
          <div className={st.facts}>
            <div className={st.fact}><span className={st.k}>处理</span><span className={st.grow}>{describeInterruption(page, known, lib).split(" · ").slice(1).join(" · ")}</span></div>
            <div className={st.fact}><span className={st.k}>次数</span><span className={st.grow}>最多 {typeof page.maximum === "number" ? page.maximum : 3} 次</span></div>
          </div>
          <div className={w.muted}>每个等页面遇到它都先处理</div>
        </>
      );
    }
    const entry = stateList.find((x) => x.key === current.id)!;
    const sid = str(entry.state.id) ?? "";
    const using = waits.filter((x) => x.states.some((s) => entryId(s) === sid || s.state === sid));
    const wait = using.find((x) => x.key === waitKey) ?? using[0];
    const cols: Column[] = wait ? Array.from(new Map(wait.states.map((s) => [entryId(s) ?? "", s])).entries()).filter(([k]) => k)
      .map(([k, s]) => ({ id: k, serverId: k, probe: s })) : [];
    const shown = waitTable && wait ? waitTable : null;
    return (
      <>
        <div className={st.head}><h2 className={st.title}>{current.name}</h2><span className={w.muted}>{entry.where}</span></div>
        <div className={st.facts}>
          {str(entry.state.base) && <div className={st.fact}><span className={st.k}>基于</span><span className={st.grow}>{str(entry.state.base)}</span></div>}
          {conditionsOf(entry.state).map(([kind, tone, label], i) => <div key={i} className={st.fact}><span className={st.tag} data-tone={tone}>{kind}</span><span className={`${st.mono} ${st.grow}`}>{label}</span></div>)}
          <div className={st.fact}><span className={st.k}>用处</span><span className={st.grow}>{using.length} 个等页面</span></div>
        </div>
        {wait && <>
          <div className={st.head}>
            <h3>在样本上试</h3>
            <select className={st.select} value={wait.key} disabled={busy} onChange={(e) => { pass.current++; setWaitKey(e.target.value); setWaitTable(null); }}>
              {using.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
            <span className={st.grow} />
            <button type="button" className={`${w.btn} ${w.primary}`} disabled={busy || !samples.length} onClick={() => void run(cols, false, "wait")}>{busy ? "判定中…" : `在 ${samples.length} 张样本上试`}</button>
          </div>
          {shown && <Matrix rows={shown.rows} cols={cols.map((c) => [c.id, c.id])} bad={(sample) => {
            const r = shown.rows.find((x) => x.sample === sample); return !!r && typeof r.cells !== "string" && Object.values(r.cells).filter((c) => c.holds).length > 1; }} verdict />}
        </>}
      </>
    );
  })();

  return (
    <div className={st.page}>
      <div className={w.homeHead}><h1 className={w.h1Small}>界面库</h1>
        <div role="tablist" aria-label="看哪些" className={st.segs}><button type="button" role="tab" aria-selected="true">页面</button>
          <button type="button" role="tab" aria-selected="false" onClick={() => navigate(elementPath({}))}>元素</button></div></div>
      <GameCard samples={samples} pages={pages.length} elements={uiLib.elements.size} />
      {text && <div className={w.message} role="status">{text}</div>}
      <div className={st.bar}><SegmentTabs label="种类" value={tab} onChange={(t) => { setTab(t); setPick(null); }}
        items={[["pages", `页面 ${count.pages}`], ["interruptions", `干扰页 ${count.interruptions}`], ["states", `状态 ${count.states}`]]} />
        {tab !== "states" && <button type="button" className={`${w.btn} ${w.raised}`} onClick={() => { setEditing("new"); show(); }}><Icon name="plus" size={18} />{tab === "pages" ? "页面" : "干扰页"}</button>}</div>
      <div className={st.layout}>
        <nav aria-label="界面库里的内容" className={st.list} data-kind={tab}>
          {listItems.map((x) => (
            <button key={x.id} type="button" className={st.item} aria-current={x.id === current?.id && editing !== "new" ? "true" : undefined}
              style={x.indent ? { marginLeft: 16 } : undefined} onClick={() => choose(x.id)}>
              {tab === "pages" ? <span className={st.thumb}>{x.shot ? <img src={dev.sampleThumb(x.shot.id)} onError={thumbFallback(x.shot.id)} alt="" loading="lazy" /> : <Icon name="map" size={24} />}</span> : <Tile icon={tab === "states" ? "eye" : "x"} hue={tab === "states" ? 5 : 2} />}
              <span className={st.itemText}><b>{x.name}</b><span>{tab === "pages" && !x.shot ? <><Dot tone="none" />没样本 · </> : null}{x.sub}</span></span>{x.aside}
            </button>
          ))}
          {!listItems.length && <div className={w.empty}>没有</div>}
        </nav>
        <section ref={detail} className={`${w.card} ${st.main}`} aria-label={current?.name ?? "页面"}>{right}</section>
      </div>
    </div>
  );
}

/** A page's recognition, one condition a row. */
function Ways({ state, known }: { state: Json | undefined; known: Obj[] }) {
  const id = typeof state === "string" ? state : isObj(state) ? str(state.state) : undefined;
  const base = id ? known.find((x) => x.id === id) : undefined;
  const rows = [...(base ? conditionsOf(base) : []), ...(isObj(state) ? conditionsOf(state) : [])];
  if (!rows.length) return <span className={w.muted}>{recognitionLine(state, known)}</span>;
  return <div className={st.ways}>{rows.map(([kind, tone, label], i) => { const word = label.slice(0, 1); return <span key={i} className={st.way}>
    <Tile icon={word === "字" ? "text" : word === "图" ? "image" : "drop"} hue={word === "字" ? 1 : word === "图" ? 4 : 5} /><span className={st.grow}>{tone === "not" ? `${kind} ` : ""}{label.replace(/^(字|图 |色 )/, "")}</span>
    <span className={w.muted}>{word === "字" ? "文字" : word === "图" ? "图" : "取色"}</span></span>; })}</div>;
}

/** The page a sample is named for: what comes before its first `·` (`庭院·菜单展开` is 庭院's). */
const pageOfSample = (sample: string) => sample.split("·")[0].trim();
/** Whether a sample is named for [page]: what a page should be judged to be (`结界` is not `结界突破·…`). */
const expected = (sample: string, page: string) => !!page && pageOfSample(sample) === page;
/** Sample names showing something over the page (a panel, a popup, a hint): not a picture of the page itself. */
const OVER = /面板|弹窗|提示|挡住|确认|邀请/;
/**
 * The sample a page is pictured by, among those named for it: one judged as this page alone (when judged), else
 * `页面·主画面`, else one with nothing over the page, else the newest.
 */
export function shotOf(samples: Sample[], page: string, pid: string, table: JudgeTable | null): Sample | undefined {
  const mine = samples.filter((x) => expected(x.name, page));
  const alone = (x: Sample) => { const r = table?.rows.find((y) => y.sample === x.id); if (!r || typeof r.cells === "string") return false;
    const held = Object.entries(r.cells).filter(([, c]) => c.holds).map(([k]) => k); return held.length === 1 && held[0] === pid; };
  return mine.find((x) => alone(x) && !OVER.test(x.name)) ?? mine.find(alone) ?? mine.find((x) => x.name.split("·")[1]?.trim() === "主画面")
    ?? mine.find((x) => !OVER.test(x.name)) ?? mine[0];
}

interface Analysis { byPage: Map<string, { conflicts: number; misses: number; unknown: number }>; conflictRows: Map<string, string[]>; missRows: Map<string, string[]> }
/** Per sample, the pages holding at the top priority (two or more is a conflict); per page, its conflicts, misses and unknowns. */
function analyse(table: JudgeTable | null, pages: Obj[], samples: Sample[], prio: Map<string, number>): Analysis {
  const byPage = new Map<string, { conflicts: number; misses: number; unknown: number }>();
  const conflictRows = new Map<string, string[]>(), missRows = new Map<string, string[]>();
  if (!table) return { byPage, conflictRows, missRows };
  for (const p of pages) byPage.set(String(p.id), { conflicts: 0, misses: 0, unknown: 0 });
  for (const r of table.rows) {
    if (typeof r.cells === "string" || !Object.keys(r.cells).length) continue;
    const cells = r.cells;
    const holding = Object.keys(cells).filter((id) => cells[id].holds && byPage.has(id));
    const top = holding.length ? Math.max(...holding.map((id) => prio.get(id) ?? 0)) : 0;
    const winners = holding.filter((id) => (prio.get(id) ?? 0) === top);
    if (winners.length > 1) { conflictRows.set(r.sample, winners); winners.forEach((id) => byPage.get(id)!.conflicts++); }
    const name = samples.find((x) => x.id === r.sample)?.name ?? r.name;
    for (const p of pages) {
      const id = String(p.id), c = cells[id];
      if (c?.unknown) byPage.get(id)!.unknown++;
      else if (c && !c.holds && expected(name, str(p.name) ?? id)) { byPage.get(id)!.misses++; missRows.set(r.sample, [...(missRows.get(r.sample) ?? []), id]); }
    }
  }
  return { byPage, conflictRows, missRows };
}

function pagePill(info: { conflicts: number; misses: number; unknown: number } | undefined) {
  if (!info) return null;
  if (info.conflicts) return <Pill tone="bad">冲突 {info.conflicts}</Pill>;
  if (info.misses) return <Pill tone="warn">漏 {info.misses}</Pill>;
  if (info.unknown) return <Pill>? {info.unknown}</Pill>;
  return <Pill tone="ok">✓</Pill>;
}

/** One line on what the matrix says of [pid]. */
function verdictLine(pid: string, nameOf: (id: string) => string, a: Analysis, rows: JudgeTable["rows"]): string {
  const clash = rows.find((r) => a.conflictRows.get(r.sample)?.includes(pid));
  if (clash) { const both = a.conflictRows.get(clash.sample)!.map(nameOf);
    return `「${clash.name}」同时认成 ${both.join("、")} → 给其中一个提优先级，或加一个对方没有的条件`; }
  const miss = rows.find((r) => a.missRows.get(r.sample)?.includes(pid));
  if (miss) return `「${miss.name}」没认成 ${nameOf(pid)} → 看格子悬停的原因，改认法`;
  const unknown = rows.find((r) => typeof r.cells !== "string" && r.cells[pid]?.unknown);
  if (unknown && typeof unknown.cells !== "string") return `服务器判不了：${unknown.cells[pid]?.why ?? "用到了图"} → 让手机判`;
  return rows.some((r) => typeof r.cells !== "string" && r.cells[pid]?.holds) ? "只在该认的样本上成立" : "没有样本认成它";
}

/** Samples × columns: ✓ and its score where a column holds (red when it clashes), ? where the server cannot tell. */
function Matrix({ rows, cols, bad, verdict }: { rows: JudgeTable["rows"]; cols: [string, string][]; bad: (sample: string, col: string) => boolean; verdict?: boolean }) {
  const cell = (c: Cell | undefined, clash: boolean) => {
    if (!c) return <span className={st.dash}>·</span>;
    if (c.unknown) return <span title={c.why}><Pill>?</Pill></span>;
    if (c.holds) return <span title={c.why}><Pill tone={clash ? "bad" : "ok"}>✓{c.score != null ? ` ${c.score.toFixed(2)}` : ""}</Pill></span>;
    return <span className={st.dash} title={c.why}>—</span>;
  };
  return (
    <div className={`${w.card} ${st.scroll}`}>
      <table className={st.table}>
        <thead><tr><th scope="col">样本</th>{cols.map(([id, label]) => <th key={id} scope="col">{label}</th>)}{verdict && <th scope="col">结论</th>}</tr></thead>
        <tbody>
          {rows.map((r) => {
            const holds = typeof r.cells === "string" ? 0 : Object.values(r.cells).filter((c) => c.holds).length;
            return (
              <tr key={r.sample}>
                <th scope="row">{r.name}</th>
                {typeof r.cells === "string" ? <td colSpan={cols.length + (verdict ? 1 : 0)} className={st.err}>{r.cells}</td>
                  : cols.map(([id]) => <td key={id}>{cell((r.cells as Record<string, Cell>)[id], bad(r.sample, id))}</td>)}
                {verdict && typeof r.cells !== "string" && <td>{!Object.keys(r.cells).length ? "" : holds > 1 ? <Pill tone="bad">冲突</Pill> : holds === 0 ? <Pill tone="warn">都不成立</Pill> : <Pill tone="ok">✓</Pill>}</td>}
              </tr>
            );
          })}
          {!rows.length && <tr><td colSpan={cols.length + 1 + (verdict ? 1 : 0)} className={w.empty}>没有相关样本</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** The cheapest way along [routes] from [from] to [to], as the navigator plans it. */
function shortest(pages: Obj[], routes: Obj[], from: string, to: string): { ids: string[]; cost: number } | null {
  if (!from || !to) return null;
  const dist = new Map<string, number>([[from, 0]]); const prev = new Map<string, string>();
  const open = new Set(pages.map((p) => String(p.id)));
  while (open.size) {
    let u: string | null = null;
    for (const id of open) if (dist.has(id) && (u === null || dist.get(id)! < dist.get(u)!)) u = id;
    if (u === null) break;
    open.delete(u);
    if (u === to) break;
    for (const r of routes) if (r.from === u) {
      const v = String(r.to), d = dist.get(u)! + (typeof r.cost === "number" ? r.cost : 1);
      if (!dist.has(v) || d < dist.get(v)!) { dist.set(v, d); prev.set(v, u); }
    }
  }
  if (!dist.has(to)) return null;
  const ids = [to]; while (ids[0] !== from) ids.unshift(prev.get(ids[0])!);
  return { ids, cost: dist.get(to)! };
}
