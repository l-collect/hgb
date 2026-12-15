import { useEffect, useRef, useState } from "react";
import { useConsole } from "../../state/context";
import { MoreMenu, Stepper, Tag } from "../../components/ui";
import { Link, navigate } from "../../router";
import { dev, type DevRun, type DriftWarning, type SyncResult, type TrialRecord } from "./api";
import { devPaths, failure, useDev } from "./context";
import { Bars, Blank, categoryHue, Dot, Figure, Hero, HuePills, Icon, IconButton, SearchBox, State, StatRow, taskIcon, Tile, type Hue, type StateTone } from "./kit";
import { NameButton } from "./NameButton";
import { failedAt } from "./runs";
import { DRIFT, driftLink, driftReason } from "./DriftGuide";
import { bothChanged, RepoAhead, SyncReport, SyncTools, useRepoOnly } from "./SyncTools";
import { arr, childIds, isObj, nodeDigest, objs, requiredMinApp, shallowDigest, snippets, str, target, tasks, usedSnippets, type TaskDef } from "./model";
import type { Obj } from "./api";
import { lastPlace } from "./wb";
import w from "./Wb.module.css";

const CATEGORY: Record<string, string> = { daily: "日常", weekly: "每周", event: "活动", account: "账号", battle: "战斗", guild: "阴阳寮" };
const TONE = { pass: "ok", fail: "bad", none: "none", same: "none" } as const;
type Filter = "all" | "fail" | "none" | "changed";
type Editing = { id: string; kind: "name" | "category" | "priority" | "delete" };

/** 任务脚本: where to go on writing, which tasks need attention (failed, untried, changed), and beside them the snippets, drift warnings and the phone. */
export function HomePage() {
  const { draft, game, trials, digests, apply, device } = useDev();
  const { data } = useConsole();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [runs, setRuns] = useState<DevRun[]>([]);
  const [drifts, setDrifts] = useState<DriftWarning[]>([]);
  const [notice, setNotice] = useState<[string, boolean] | null>(null);
  const [synced, setSynced] = useState<SyncResult | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { dev.driftWarnings(game).then(setDrifts, () => setDrifts([])); }, [game, trials]);
  useEffect(() => { dev.runs().then((all) => setRuns(all.filter((x) => x.kind === "trial" && x.target === game)), () => setRuns([])); }, [game, trials]);
  // "/" jumps to the search, as the design's hint says.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "/" && !(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) { e.preventDefault(); search.current?.focus(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const repoOnly = useRepoOnly();
  if (!draft) return null;
  const list = tasks(draft.body);
  const lib = snippets(draft.body);
  const rows = list.map((t) => standing(t, draft.body, draft.bases, digests, trials.find((x) => x.task === t.id), data.devices));
  const changed = rows.filter((r) => r.changed);
  const failed = rows.filter((r) => r.tone === "fail");
  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => HIT[filter](r) && (!category || str(r.task.raw.category) === category)
    && (!q || r.task.name.toLowerCase().includes(q) || r.task.id.toLowerCase().includes(q)));
  const phone = data.devices.find((d) => d.id === device);
  const minApp = requiredMinApp(draft.body);
  const gameNow = target(draft.body, game);
  const libObj = isObj(gameNow?.library) ? gameNow.library : undefined;
  const guarded = usedSnippets(draft.body, arr(libObj?.interruptions));
  const graphed = usedSnippets(draft.body, [arr(libObj?.routes), arr(libObj?.fallbacks)]);
  const categories: [string, string][] = [...new Map<string, string>([
    ...objs(gameNow?.categories).map((c) => [String(c.id), str(c.name) ?? String(c.id)] as [string, string]),
    ...list.map((t) => str(t.raw.category)).filter((c): c is string => !!c).map((c) => [c, CATEGORY[c] ?? c] as [string, string]),
  ]).entries()];
  const say = (problem: string | null, ok?: string) => setNotice(problem ? [problem, false] : ok ? [ok, true] : null);

  const create = async (name: string, wanted: string) => {
    const id = uniqueId(wanted || name, childIds(draft.body), "task");
    const problem = await apply([{ op: "insert", path: "", field: "tasks", after: list.at(-1)?.id ?? null,
      value: { id, targetId: game, name, category: "daily", priority: 50, steps: [] } }]);
    if (problem) say(problem); else navigate(devPaths.task(id));
  };
  /** Changes a task's own fields (name, category, priority), against the task as last read. */
  const setTask = async (id: string, value: Obj) => {
    setEditing(null);
    say(await apply(async (b) => {
      const now = tasks(b).find((t) => t.id === id); if (!now) return [];
      return [{ op: "set", path: `tasks:${id}`, expect: await shallowDigest(now.raw), value }];
    }));
  };
  const removeTask = async (id: string) => {
    setEditing(null);
    say(await apply(async (b) => {
      const now = tasks(b).find((t) => t.id === id); if (!now) return [];
      return [{ op: "delete", path: `tasks:${id}`, expect: await nodeDigest(now.raw) }];
    }), "已删除");
  };
  const snippetUse = (id: string) => {
    const n = list.filter((t) => uses(draft.body, t, id)).length;
    return n ? `${n} 处` : guarded.includes(id) ? "干扰页" : graphed.includes(id) ? "页面图" : "没人用";
  };
  const steps = (r: Standing) => stepTones(r, runs.find((x) => x.task === r.task.id));
  // 接着写: the place last opened here, else what needs it most.
  const last = lastPlace(game);
  const next = rows.find((r) => r.task.id === last?.task) ?? failed[0] ?? changed[0] ?? rows[0];
  const nextStep = next && (next.task.steps.find((x) => String(x.id) === last?.step && next.task.id === last?.task) ?? next.task.steps[0]);
  const hue = (t: TaskDef) => categoryHue(str(t.raw.category));
  const none = rows.filter((r) => r.tone === "none").length;
  return (
    <div className={w.home}>
      <div className={w.homeMain}>
        <div className={w.homeHead}>
          <h1 className={w.h1Small}>任务脚本</h1>
          <SyncTools changed={changed.length} onDone={(said, result) => { setNotice(said); setSynced(result ?? null); }} />
          <NameButton label={<><Icon name="plus" size={18} />任务</>} className={`${w.btn} ${w.raised}`} placeholder="任务名" askId onName={create} />
        </div>
        <RepoAhead changed={changed.length} onDone={(said, result) => { setNotice(said); setSynced(result ?? null); }} />
        {synced ? <SyncReport result={synced} body={draft.body} onUndone={(said) => { if (said[1]) { setSynced(null); setNotice(said); } }} />
          : notice && <div role="status" className={notice[1] ? `${w.muted} ${w.okText}` : w.message}>{notice[0]}</div>}
        {next && <Hero aria-label="接着写">
          <Tile icon={taskIcon(next.task.id, str(next.task.raw.category))} hue={hue(next.task)} size={56} on />
          <span className={w.heroText}><span>接着写</span><b>{next.task.name}</b>
            {nextStep && <span>{next.task.steps.indexOf(nextStep) + 1} · {str(nextStep.name) ?? String(nextStep.id)}</span>}</span>
          <Figure value={steps(next).filter((t) => t === "done").length} unit={`/ ${next.task.steps.length} 步`} label="试跑完成" />
          <Link className={w.heroGo} aria-label={`接着写${next.task.name}`} to={nextStep ? devPaths.step(next.task.id, String(nextStep.id)) : devPaths.task(next.task.id)}><Icon name="arrow" /></Link>
        </Hero>}
        <StatRow<Filter> label="按试跑结果看" value={filter} onChange={setFilter}
          items={[["all", "全部", rows.length], ["fail", "失败", failed.length, "bad"], ["none", "没跑", none, "none"], ["changed", "改过", changed.length, "ink"]]} />
        <div className={w.filterRow}>
          <SearchBox inputRef={search} label="搜索任务" hint="搜索任务，按 /" value={query} onChange={setQuery} />
          <HuePills label="分类" value={category} onChange={setCategory} items={categories.map(([id, label]) => {
            const n = list.filter((t) => str(t.raw.category) === id).length; return [id, `${label} ${n}`, categoryHue(id)] as [string, string, Hue]; }).filter((x) => !x[1].endsWith(" 0") || x[0] === category)} />
        </div>
        {shown.length || (filter === "all" && !category && repoOnly.length) ? <div className={w.taskGrid}>
          {shown.map((r) => <div key={r.task.id} className={`${w.card} ${w.taskCard}`} data-editing={editing?.id === r.task.id ? "true" : undefined}>
            <div className={w.taskTop}>
              <Tile icon={taskIcon(r.task.id, str(r.task.raw.category))} hue={hue(r.task)} size={44} />
              <Link to={devPaths.task(r.task.id)} className={w.taskLink}><b><span>{r.task.name}</span>{r.changed && <Dot tone="ink" label={r.isNew ? "新任务" : "改过"} />}</b>
                <span className={w.muted}>{r.task.steps.length} 步 · {lineCount(r.task)} 行{r.task.fields.length ? ` · 配置 ${r.task.fields.length}` : ""}</span></Link>
              <span className={w.taskMore}><MoreMenu label={`${r.task.name} 的更多操作`} actions={[
                ["改名", () => setEditing({ id: r.task.id, kind: "name" })],
                ["分类", () => setEditing({ id: r.task.id, kind: "category" })],
                ["优先级", () => setEditing({ id: r.task.id, kind: "priority" })],
                ["配置项", () => navigate(devPaths.config(r.task.id))],
                ["删除", () => setEditing({ id: r.task.id, kind: "delete" }), true],
              ]} /></span>
            </div>
            <Bars items={steps(r)} />
            <div className={w.taskFoot}><State tone={TONE[r.tone]}>{r.label}</State>
              {bothChanged(synced).has(`tasks/${r.task.id}`) && <span className={w.both} title="仓库也改了它，留的是你的">两边都改</span>}
              <span className={w.taskRun} title={r.run}>{r.run === "—" ? "" : r.run}</span></div>
            {editing?.id === r.task.id && <TaskEdit task={r.task} kind={editing.kind} categories={categories} onCancel={() => setEditing(null)}
              onSet={(value) => void setTask(r.task.id, value)} onDelete={() => void removeTask(r.task.id)} />}
          </div>)}
          {/* Published but not in the draft (it was imported before they came): listed, so they are not taken for missing. */}
          {filter === "all" && !category && repoOnly.filter((t) => !q || t.name.toLowerCase().includes(q) || t.taskId.toLowerCase().includes(q)).map((t) =>
            <div key={t.taskId} className={`${w.card} ${w.taskCard}`} title="草稿里没有：从仓库同步后才能改">
              <div className={w.taskTop}><Tile icon={taskIcon(t.taskId)} hue={0} size={44} />
                <span className={w.sideText}><b className={w.medium}>{t.name}</b><span className={w.muted}>同步后可改</span></span><Tag>只在仓库</Tag></div>
            </div>)}
        </div> : <Blank icon="list" title={list.length ? "没有符合的任务" : "还没有任务"} />}
      </div>

      <aside className={w.homeSide} aria-label="片段、预警、手机">
        {drifts.length > 0 && <section className={`${w.card} ${w.sideCard}`} aria-label="漂移预警">
          <div className={w.sideHead}><b>漂移预警</b><span className={w.muted}>{drifts.length}</span></div>
          {drifts.map((d) => (
            <div key={`${d.state}:${d.kind}:${d.subject}`} className={w.sideRow}>
              <span className={w.sideText}><b className={w.medium}>{d.state} · {DRIFT[d.kind] ?? "临界"}</b>
                <span className={w.muted} title={d.subject}>{d.subject} · {driftReason(d)}</span></span>
              <Link className={`${w.btn} ${w.sm}`} to={driftLink(d)}>补采</Link>
              <IconButton icon="x" size={16} label="忽略" onClick={async () => {
                try { await dev.clearDriftWarnings(game, { state: d.state, kind: d.kind, subject: d.subject });
                  setDrifts((prev) => prev.filter((x) => !(x.state === d.state && x.kind === d.kind && x.subject === d.subject))); }
                catch (e) { say(failure(e)); }
              }} />
            </div>
          ))}
        </section>}
        <section className={`${w.card} ${w.sideCard}`} aria-label="手机">
          <div className={w.sideRow}>
            <Tile icon="phone" hue={4} />
            <span className={w.sideText}><b className={w.medium}>{phone?.name ?? "没有手机"}</b>
              <span className={w.muted}>{phone ? `App ${phone.appVersion || "?"} · ${phone.online ? phone.phase === "IDLE" ? "空闲" : "忙" : "离线"}` : "在手机上登录 App"}</span></span>
            {phone?.online && <UpdateApp device={phone.id} />}
          </div>
          <div className={`${w.sideRow} ${w.muted}`}>发布要 App ≥ {minApp}{phone?.appVersion && older(phone.appVersion, minApp) ? " · 这台太旧" : ""}</div>
        </section>
        <section className={`${w.card} ${w.sideCard}`} aria-label="片段">
          <div className={w.sideHead}><b>片段</b><span className={w.muted}>{lib.length}</span></div>
          <div className={w.sideList}>
            {lib.length ? lib.map((sn) => {
              const id = String(sn.id ?? "");
              return <Link key={id} to={devPaths.snippet(id)} className={w.sideRow}><span className={w.mono}>{id}</span><span className={w.muted}>{snippetUse(id)}</span></Link>;
            }) : <div className={w.empty}>还没有片段</div>}
          </div>
          <NameButton label={<><Icon name="plus" size={18} />片段</>} style={{ margin: 8 }} placeholder="片段名，如 关·游戏公告、导航·庭院到探索" onName={async (name) => {
            const id = snippetIdOf(name, childIds(draft.body));
            const problem = await apply([{ op: "insert", path: "", field: "snippets", after: str(lib.at(-1)?.id) ?? null, value: { id, script: "" } }]);
            if (problem) say(problem); else navigate(devPaths.snippet(id));
          }} />
        </section>
      </aside>
    </div>
  );
}

const HIT: Record<Filter, (r: Standing) => boolean> = { all: () => true, fail: (r) => r.tone === "fail", none: (r) => r.tone === "none", changed: (r) => r.changed };
const lineCount = (t: TaskDef) => t.steps.reduce((n, st) => n + (str(st.script)?.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).length ?? 0), 0);
/** How each step went in the newest trial of the task as it is now: done, where it stopped, or not reached. */
export function stepTones(r: Standing, run: DevRun | undefined): (StateTone | "done")[] {
  const ids = r.task.steps.map((st) => String(st.id));
  if (!r.fresh) return ids.map(() => "none");
  if (r.tone === "pass") return ids.map(() => "done");
  const bad = run && Math.abs(run.updatedAt - r.fresh.endedAt) < 60_000 ? failedAt(run) : -1;
  if (!run || bad < 0) return ids.map(() => "none");
  const at = ids.indexOf(run.traces[bad].step);
  return ids.map((id, i) => i === at ? "bad" : i < at && run.traces.some((t) => t.step === id) ? "done" : "none");
}

const older = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
};

/** One of a task's ⋯ actions, opened under its row. */
function TaskEdit({ task, kind, categories, onCancel, onSet, onDelete }: { task: TaskDef; kind: Editing["kind"]; categories: [string, string][];
  onCancel: () => void; onSet: (value: Obj) => void; onDelete: () => void }) {
  const [name, setName] = useState(task.name);
  const [category, setCategory] = useState(str(task.raw.category) ?? categories[0]?.[0] ?? "daily");
  const [priority, setPriority] = useState<number | undefined>(typeof task.raw.priority === "number" ? task.raw.priority : 50);
  const cancel = <button type="button" className={`${w.btn} ${w.sm}`} onClick={onCancel}>取消</button>;
  return (
    <div className={w.editRow}>
      {kind === "name" && <><input autoFocus aria-label="任务名" className={w.input} value={name} onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && name.trim()) onSet({ name: name.trim() }); if (e.key === "Escape") onCancel(); }} />
        <button type="button" className={`${w.btn} ${w.primary} ${w.sm}`} disabled={!name.trim() || name.trim() === task.name} onClick={() => onSet({ name: name.trim() })}>改名</button>{cancel}</>}
      {kind === "category" && <><select aria-label="分类" className={w.input} value={category} onChange={(e) => setCategory(e.target.value)}>
        {categories.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <button type="button" className={`${w.btn} ${w.primary} ${w.sm}`} disabled={category === task.raw.category} onClick={() => onSet({ category })}>改</button>{cancel}</>}
      {kind === "priority" && <><Stepper small label="优先级" value={priority} onChange={setPriority} min={0} max={100} />
        <button type="button" className={`${w.btn} ${w.primary} ${w.sm}`} disabled={priority === undefined || priority === task.raw.priority} onClick={() => onSet({ priority: priority ?? 50 })}>改</button>{cancel}</>}
      {kind === "delete" && <><span>删除「{task.name}」？不能撤销</span>
        <button type="button" className={`${w.btn} ${w.danger} ${w.sm}`} onClick={onDelete}>删除</button>{cancel}</>}
    </div>
  );
}

/** Has the phone update its App now, while it is out of reach. */
function UpdateApp({ device }: { device: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  return <>
    <button type="button" className={`${w.btn} ${w.sm}`} title={said ?? undefined} disabled={updating} onClick={async () => {
      setUpdating(true);
      try { await dev.updateApp(device); setSaid("已通知"); } catch (error) { setSaid(failure(error)); }
      setUpdating(false);
    }}>{updating ? "通知中…" : said ?? "更新"}</button>
  </>;
}

type Tone = "pass" | "fail" | "none" | "same";
export interface Standing { task: TaskDef; changed: boolean; isNew: boolean; fresh: TrialRecord | null; tone: Tone; label: string; sub: string; run: string; fields: string }

/** How a task stands: changed since the draft's base, and whether its newest trial ran on what it is now. */
export function standing(task: TaskDef, body: Obj, bases: Record<string, string>, digests: Record<string, string>, trial: TrialRecord | undefined,
  devices: { id: string; name: string }[]): Standing {
  const now = digests[`tasks/${task.id}`];
  const base = bases[`tasks/${task.id}`];
  const isNew = base === undefined;
  const parts = usedSnippets(body, task.raw).filter((id) => digests[`snippets/${id}`] !== undefined && digests[`snippets/${id}`] !== bases[`snippets/${id}`]);
  const changed = now !== undefined && (base !== now || parts.length > 0);
  const fresh = trial && trial.step === null && trial.digest === digests[`trial/${task.id}`] ? trial : null;
  const [tone, label]: [Tone, string] = fresh ? (fresh.state === "FINISHED" ? ["pass", "完成"] : ["fail", "失败"])
    : changed ? ["none", "没跑"] : ["same", "同发布版"];
  const whole = task.steps.filter((st) => typeof st.use === "string").length;
  const steps = `${task.steps.length} 个步骤${whole ? `（${whole} 个片段）` : ""}`;
  const sub = isNew ? `新任务 · ${steps}` : base !== now ? `改过 · ${steps}` : changed ? `片段改过 · ${steps}` : steps;
  void devices;
  const detail = fresh?.detail ? ` · ${fresh.detail.length > 14 ? `${fresh.detail.slice(0, 14)}…` : fresh.detail}` : "";
  const run = fresh ? `${clock(fresh.startedAt)}${detail}` : trial?.step ? "只跑过单步" : trial ? "改后没跑" : "—";
  const fields = task.fields.length ? `${task.fields.length} 项` : "—";
  return { task, changed, isNew, fresh, tone, label, sub, run, fields };
}

/** Whether [task] calls snippet [id] anywhere: as a whole step, inside a script, or inside a program. */
export function uses(body: Obj, task: TaskDef, id: string): boolean {
  return usedSnippets(body, task.raw).includes(id);
}

/** An id from [name] (letters and digits kept, [fallback] for a name without any) that none of [taken] has. */
/** A snippet's id is its name (2026-12-15): Chinese, letters, digits and . _ · -, at most 40; anything else becomes "-". */
export function snippetIdOf(name: string, taken: string[]): string {
  const base = name.trim().replace(/[^\p{Script=Han}A-Za-z0-9._·-]+/gu, "-").replace(/^[-.]+|-+$/g, "").slice(0, 36) || "片段";
  let id = base; let n = 2;
  while (taken.includes(id)) id = `${base}-${n++}`;
  return id;
}

export function uniqueId(name: string, taken: string[], fallback = "node"): string {
  const base = (/^[A-Za-z][A-Za-z0-9-]*$/.test(name) ? name : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")) || fallback;
  let id = base; let n = 2;
  while (taken.includes(id)) id = `${base}-${n++}`;
  return id;
}

export const clock = (at: number) => {
  const d = new Date(at); const today = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === today.toDateString() ? hm : `${d.getMonth() + 1}-${d.getDate()} ${hm}`;
};
export const duration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, "0")} 秒` : `${s} 秒`;
};
export { failure };
