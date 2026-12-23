import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { api, enc } from "../../api/client";
import { settingVisible, type ConfigView, type CoopMode, type Device, type Game, type GameAccount, type GameTask, type Job, type Plan, type PlanSave, type PresetPlan, type TaskPreset, type TaskPriority } from "../../api/types";
import { Breadcrumb, Button, Card, CardHead, Check, Empty, FootBar, join, LiveSwitch, Loading, PageHeader, Pill, Popover, Row, Stepper, TextSelect, ui, Tag } from "../../components/ui";
import { ask } from "../../components/Confirm";
import { TimePicker } from "../../components/TimePicker";
import { ProCount, ProLimitButton, ProLockButton, ProLockRow, usePro } from "../../components/Pro";
import { orToast, useAction } from "../../components/useAction";
import { toast } from "../../components/Toast";
import { runSubmitted } from "../jobs/runs";
import { clockText, cycleText, jobStatus, nextTime, pageWords, PLAN_RUN_STATES, shortTime, WEEK, windowEnd, type Tone } from "../../format";
import { Link, navigate, paths, useLeaveGuard } from "../../router";
import { useConsole } from "../../state/context";
import { NotFound } from "../ConsolePage";
import { formatSettingValue, numbersOf, resolveTaskDefaults, StepGroupedFieldsets, TaskStepsList } from "./Settings";
import { DrawerBody, DrawerField, DrawerFoot, DrawerGrid, DrawerHead, drawerStyles } from "../../components/Drawer";
import s from "./Accounts.module.css";

export const saveOf = (plan: Plan, change: Partial<PlanSave> = {}): PlanSave => ({
  name: plan.name, days: plan.days, minuteOfDay: plan.minuteOfDay, tasks: plan.tasks, deviceIds: plan.deviceIds,
  latestStartMinutes: plan.latestStartMinutes, enabled: plan.enabled, revision: plan.revision, jitterMinutes: plan.jitterMinutes ?? 0,
  coopPartnerIds: plan.coopPartnerIds ?? [], taskConfigs: plan.taskConfigs ?? {}, ...(plan.coopMode ? { coopMode: plan.coopMode } : {}), taskPriorities: plan.taskPriorities ?? {}, ...change,
});

const presetSaveOf = (preset: PresetPlan, enabled = true): PlanSave => ({
  name: preset.name, days: preset.days, minuteOfDay: preset.minuteOfDay, tasks: preset.tasks,
  deviceIds: [], latestStartMinutes: preset.latestStartMinutes ?? 30, enabled, revision: 0, jitterMinutes: preset.jitterMinutes ?? 5,
  coopPartnerIds: [], coopMode: "account", taskConfigs: preset.taskConfigs ?? {},
});

/** A plan's latest run: the server's [Plan.last], else (an older server) the newest of its jobs the console holds. */
export function planLast(plan: Plan, jobs: Job[], devices?: Device[]): { at: number; label: string; tone: Tone; jobId: string | null; detail: string } | null {
  if (plan.last !== undefined) {
    if (!plan.last) return null;
    const [label, tone] = PLAN_RUN_STATES[plan.last.state] ?? [plan.last.state, ""];
    return { at: plan.last.at, label, tone, jobId: plan.last.jobIds[0] ?? null, detail: plan.last.detail };
  }
  const job = jobs.find((item) => item.planId === plan.id);
  if (!job) return null;
  const [label, tone] = jobStatus(job, devices);
  return { at: job.updatedAt, label, tone, jobId: job.id, detail: "" };
}
/** 下次 明天 08:03 while the plan is on, as the server worked it out (jitter included). */
export const planNext = (plan: Plan | null | undefined) => plan?.enabled && plan.nextAt ? `下次 ${nextTime(plan.nextAt)}` : "";

/** The preset a plan was copied from: by the id the server keeps, else (an older server) by name. */
export const presetOf = (plan: Plan, presets: PresetPlan[]): PresetPlan | null =>
  (plan.presetId ? presets.find((p) => p.id === plan.presetId) : undefined) ?? presets.find((p) => p.name === plan.name) ?? null;
/** One line of 定时计划: the account's own plan, or a preset not yet copied (plan null). */
export interface PlanEntry { key: string; minuteOfDay: number; name: string; plan: Plan | null; preset: PresetPlan | null }
/** The account's plans and the presets it has not copied, by time. */
export function planEntries(account: GameAccount, game: Game | undefined, plans: Plan[]): PlanEntry[] {
  const mine = plans.filter((plan) => plan.accountId === account.id);
  const presets = game?.presetPlans ?? [];
  return [
    ...mine.map((plan) => ({ key: `plan:${plan.id}`, minuteOfDay: plan.minuteOfDay, name: plan.name, plan, preset: presetOf(plan, presets) })),
    ...presets.filter((preset) => !mine.some((plan) => presetOf(plan, presets) === preset))
      .map((preset) => ({ key: `preset:${preset.id}`, minuteOfDay: preset.minuteOfDay, name: preset.name, plan: null as Plan | null, preset })),
  ].sort((a, b) => a.minuteOfDay - b.minuteOfDay || a.name.localeCompare(b.name));
}
/**
 * The switch of a plan line: a plan is saved with the new state; a preset is copied, enabled, the first time it is
 * switched on. A refusal throws, so the switch (LiveSwitch) goes back and says why.
 */
export async function switchPlan(account: GameAccount, { plan, preset }: PlanEntry, on: boolean): Promise<void> {
  if (plan) await api(`/api/plans/${enc(plan.id)}`, { method: "PUT", body: saveOf(plan, { enabled: on }) });
  else if (on && preset) await api(`/api/accounts/${enc(account.id)}/plans`, { method: "POST", body: presetSaveOf(preset, true) });
}
/**
 * Enabled plans first, the rest folded under 「没启用 N 个」 (as Reminders folds done items). A plan that was on when
 * the list was first drawn, or switched on since, keeps its place above until the page is left, so switching one off
 * does not make it jump away under the cursor. With none enabled, nothing is folded.
 */
export function useEnabledFirst(entries: PlanEntry[]): { on: PlanEntry[]; off: PlanEntry[] } {
  const seen = useRef(new Set<string>());
  for (const entry of entries) if (entry.plan?.enabled) seen.current.add(entry.key);
  const on = entries.filter((entry) => seen.current.has(entry.key));
  if (on.length === 0) return { on: entries, off: [] };
  return { on, off: entries.filter((entry) => !seen.current.has(entry.key)) };
}
/** The fold under the enabled plans: 「没启用 12 个 ›」, opening them in place. */
export function FoldRow({ count, open, toggle, className }: { count: number; open: boolean; toggle: () => void; className?: string }) {
  return (
    <button type="button" className={join(s.foldRow, className)} aria-expanded={open} onClick={toggle}>
      <span>没启用 {count} 个</span><span className={s.foldMark} aria-hidden="true">{open ? "收起" : "展开"}</span>
    </button>
  );
}
export const planHref = (account: GameAccount, { plan, preset }: PlanEntry) => plan ? paths.planEdit(account.id, plan.id) : paths.presetEdit(account.id, preset!.id);

/** 定时计划: presets and the account's own plans by time; the switch enables one (a preset is copied with its defaults). */
export function PlanList({ account, game, plans, jobs = [], title = "定时计划" }: { account: GameAccount; game?: Game; plans: Plan[]; jobs?: Job[]; title?: string }) {
  const { data: { devices } } = useConsole();
  const unified = planEntries(account, game, plans);
  const { on, off } = useEnabledFirst(unified);
  const [showOff, setShowOff] = useState(false);

  const enabledCount = unified.filter((u) => u.plan?.enabled).length;
  const pro = usePro();
  // Plans count over all accounts, as the server counts them; a preset switched on becomes one too.
  const full = pro.full("maxPlans", plans.length);

  const row = (entry: PlanEntry) => {
    const { key, plan, preset } = entry;
    const enabled = plan?.enabled ?? false;
    const tasks = plan?.tasks ?? preset?.tasks ?? [];
    const source = plan ?? preset!;
    const taskNames = tasks.length <= 2
      ? tasks.map((t) => t.name).join(" · ")
      : `${tasks.slice(0, 2).map((t) => t.name).join(" · ")} 等 ${tasks.length} 项`;
    const targetHref = planHref(account, entry);
    const next = planNext(plan);
    const last = plan ? planLast(plan, jobs, devices) : null;
    return (
      <div key={key} className={s.planRow} data-off={enabled ? undefined : "true"}>
        <Link to={targetHref} className={s.planLink}>
          <span className={s.planTime}>
            <b className={ui.mono}>{clockText(source.minuteOfDay)}</b>
            <span className={ui.tiny}>到 {windowEnd(source.minuteOfDay, source.latestStartMinutes ?? 30)}</span>
            <span className={ui.tiny}>{cycleLine(source.days, source.jitterMinutes)}</span>
          </span>
          <span className={s.planMain}>
            <span className={s.planName}><b>{source.name}</b>{!preset && <Tag>自建</Tag>}</span>
            <span className={`${ui.tiny} ${s.ellipsis}`}>{taskNames || "未选任务"}</span>
            {(next || last) && (
              <span className={join(ui.tiny, s.planWhen)}>
                {next && <span>{next}</span>}
                {last && <span className={s.planLast}>上次 {shortTime(last.at)} <Pill tone={last.tone}>{last.label}</Pill></span>}
              </span>
            )}
          </span>
        </Link>
        {full && !plan ? <ProLockButton name={`启用${source.name}`} />
          : <LiveSwitch label={`启用${source.name}`} checked={enabled} save={(on) => switchPlan(account, entry, on)} />}
      </div>
    );
  };

  return (
    <Card as="section" flush aria-label={title}>
      <CardHead title={title} aside={<PlanCounts enabled={enabledCount} full={full} used={plans.length} newPlan={() => navigate(paths.planNew(account.id))} />} />
      {unified.length === 0 ? (
        <Empty>还没有计划，点「＋ 新建」</Empty>
      ) : <>
        {on.map(row)}
        {off.length > 0 && <FoldRow count={off.length} open={showOff} toggle={() => setShowOff(!showOff)} />}
        {showOff && off.map(row)}
      </>}
    </Card>
  );
}

/** 每天 · ±5分: the days, and the float in 分 when there is one. */
export const cycleLine = (days: number[], jitter?: number) => jitter && jitter > 0 ? `${cycleText(days)} · ±${jitter}分` : cycleText(days);

/**
 * The right of 定时计划's head: 「3 个启用」 in grey, then 新建; at a free account's limit 「新建 · Pro」 with the count
 * beside it (「4/3」, in the warning colour once over).
 */
export function PlanCounts({ enabled, full, used, newPlan }: { enabled: number; full: boolean; used: number; newPlan: () => void }) {
  const { account } = useConsole();
  const max = account.quota?.maxPlans;
  return (
    <span className={s.planCounts}>
      <span className={ui.tiny}>{enabled} 个启用</span>
      {full ? <><ProCount text={max ? `${used}/${max}` : null} /><ProLimitButton small what="计划" /></>
        : <Button small onClick={newPlan}>＋ 新建</Button>}
    </span>
  );
}

/** A multi-pick shown as its value and ›, opening the choices as check rows. */
function PickRow({ label, text, children }: { label: string; text: string; children: ReactNode }) {
  return (
    <Row>
      <span style={{ flex: 1 }}>{label}</span>
      <Popover label={label} plain align="end" trigger={<span className={s.pickValue}>{text} ›</span>}>
        {() => <div className={s.pickPanel}>{children}</div>}
      </Popover>
    </Row>
  );
}

/**
 * Level-2 (`/accounts/:id/plans/new` | `/accounts/:id/plans/:planId` | `/accounts/:id/presets/:presetId`):
 * 时间与周期 / 执行任务 / 设备与协战, with 删除 / 保存计划 at the bottom. [taskId] (`…/plans/:planId/tasks/:taskId`)
 * opens with that task's settings shown.
 */
export function PlanDetailPage({ accountId, planId, presetId, taskId, drawer }: { accountId: string; planId?: string; presetId?: string; taskId?: string; drawer?: boolean }) {
  const { data } = useConsole();
  const account = data.accounts.find((a) => a.id === accountId);
  if (!account) return <NotFound text="没有这个账号" back={paths.accounts} backText="回到账号" />;
  const game = data.games.find((g) => g.id === account.gameId);
  const plan = planId ? data.plans.find((p) => p.id === planId && p.accountId === account.id) ?? null : null;
  if (planId && !plan) return <NotFound text="没有这个计划" back={paths.accounts} backText="回到账号" />;
  const preset = presetId
    ? game?.presetPlans?.find((p) => p.id === presetId) ?? null
    : plan ? presetOf(plan, game?.presetPlans ?? []) : null;
  if (presetId && !preset) return <NotFound text="没有这个预设" back={paths.accounts} backText="回到账号" />;
  return <PlanEditor account={account} game={game} plan={plan} preset={preset} drawer={drawer} openTask={taskId} />;
}

/** Level-3 (`/accounts/:id/plans/:planId/tasks/:taskId`): the plan's editor, opened on that task's settings. */
export function PlanTaskConfigPage({ accountId, planId, taskId, drawer }: { accountId: string; planId: string; taskId: string; drawer?: boolean }) {
  return <PlanDetailPage accountId={accountId} planId={planId} taskId={taskId} drawer={drawer} />;
}

type Configs = Record<string, Record<string, unknown>>;
/** Everything the editor changes, kept as one value so it can be compared with what was loaded. */
interface PlanForm {
  name: string; at: string; late: number | undefined; jitter: number | undefined; days: number[]; tasks: string[];
  configs: Configs; where: string[]; partners: string[]; coop: CoopMode; priorities: Record<string, TaskPriority>;
}
const minutesOf = (at: string) => { const [hour, minute] = at.split(":").map(Number); return hour * 60 + minute; };
const formOf = (plan: Plan | null, preset: PresetPlan | null): PlanForm => ({
  name: plan?.name ?? preset?.name ?? "",
  at: plan ? clockText(plan.minuteOfDay) : preset ? clockText(preset.minuteOfDay) : "08:00",
  late: plan?.latestStartMinutes ?? preset?.latestStartMinutes ?? 30,
  jitter: plan?.jitterMinutes ?? preset?.jitterMinutes ?? 0,
  days: plan?.days ?? preset?.days ?? [1, 2, 3, 4, 5, 6, 7],
  tasks: (plan?.tasks ?? preset?.tasks ?? []).map((t) => t.taskId),
  configs: plan?.taskConfigs ?? preset?.taskConfigs ?? {},
  priorities: plan?.taskPriorities ?? {},
  where: plan?.deviceIds ?? [],
  partners: plan?.coopPartnerIds ?? [],
  // An older server sends no mode: partners chosen are the plan's own, none means the account's.
  coop: plan?.coopMode ?? ((plan?.coopPartnerIds?.length ?? 0) > 0 ? "custom" : "account"),
});
/** The priorities worth saving: of the plan's tasks, those not normal, in one order. */
const prioritiesOf = (form: PlanForm) => Object.fromEntries(Object.entries(form.priorities)
  .filter(([tid, priority]) => priority !== "normal" && form.tasks.includes(tid)).sort(([a], [b]) => a.localeCompare(b)));
const formKey = (form: PlanForm) => JSON.stringify({
  ...form, priorities: prioritiesOf(form), days: [...form.days].sort(), where: [...form.where].sort(), partners: [...form.partners].sort(),
  configs: Object.fromEntries(Object.entries(form.configs).filter(([tid, values]) => form.tasks.includes(tid) && Object.keys(values).length > 0).sort(([a], [b]) => a.localeCompare(b))),
});
const hasOwn = (values: Record<string, unknown> | undefined) => !!values && Object.keys(values).length > 0;
/** The values a plan changed, as a short line: 阵容 1-2 · 退四打九 关闭. */
function ownText(detail: GameTask, values: Record<string, unknown>): string {
  const schema = new Map((detail.fieldsSchema ?? []).map((def) => [def.id, def]));
  const parts = Object.entries(values).map(([id, value]) => {
    const def = schema.get(id);
    const text = formatSettingValue(def, value);
    return def && text ? `${def.label} ${text}` : null;
  }).filter(Boolean);
  return parts.length > 2 ? `${parts.slice(0, 2).join(" · ")} 等 ${parts.length} 项` : parts.join(" · ");
}

/**
 * [drawer]: laid out for the right-hand drawer of a wide window (fields in two columns, the bar fixed at its bottom).
 * A task's settings open inside the editor and come back into it: nothing is saved until 保存计划, and leaving with
 * changes asks first.
 */
function PlanEditor({ account, game, plan, preset, drawer, openTask }: { account: GameAccount; game?: Game; plan: Plan | null; preset: PresetPlan | null; drawer?: boolean; openTask?: string }) {
  const { data } = useConsole();
  const plansNow = useRef(data.plans);
  plansNow.current = data.plans;
  const pro = usePro();
  const coopLocked = pro.locked("allowCoopTeam");
  // Free: a plan runs only on an app signed in to its account; switching the app to it first is Pro.
  const switchLocked = pro.locked("allowAutoAccountSwitch");
  const peerAccounts = data.accounts.filter((a) => a.gameId === account.gameId && a.id !== account.id);
  const [loaded, setLoaded] = useState(() => ({ form: formOf(plan, preset), revision: plan?.revision ?? 0 }));
  const [form, setForm] = useState(loaded.form);
  const change = (next: Partial<PlanForm>) => setForm((now) => ({ ...now, ...next }));
  const [stale, setStale] = useState(false);
  // Each task is a folding panel with its settings inside; 步骤 opens that task's step list.
  const [openPanels, setOpenPanels] = useState<string[]>(() => openTask ? [openTask] : []);
  const [stepsOf, setStepsOf] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const { busy, message, run } = useAction();
  const saving = useRef(false);
  // The revision our own last save made: its event is no 「别处保存过」, even when it comes before setLoaded does.
  const ours = useRef<number | null>(null);
  const enabled = plan?.enabled ?? true;
  const dirty = formKey(form) !== formKey(loaded.form);
  // A plan that exists saves itself a moment after each change; a new one (or a preset not yet taken) waits for 保存计划.
  const auto = plan !== null;
  useLeaveGuard(dirty && !auto);
  const flip = <T,>(list: T[], item: T, on: boolean) => on ? (list.includes(item) ? list : [...list, item]) : list.filter((x) => x !== item);
  const taskMap = new Map((game?.tasks ?? []).map((t) => [t.taskId, t]));

  // Saved somewhere else meanwhile: an untouched editor takes the new version, an edited one offers it.
  const reload = () => { const next = { form: formOf(plan, preset), revision: plan?.revision ?? 0 }; setLoaded(next); setForm(next.form); setStale(false); };
  useEffect(() => {
    if (!plan || plan.revision === loaded.revision || saving.current || plan.revision === ours.current) return;
    if (dirty) setStale(true); else reload();
  }, [plan?.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => navigate(paths.accounts);
  /** Saves the form; throws what is wrong with it, or the server's refusal. */
  const persist = async (): Promise<Plan | null> => {
    if (!form.name.trim()) throw new Error("先填名称");
    if (!form.tasks.length) throw new Error("至少选一个任务");
    if (!form.days.length) throw new Error("至少选一天");
    const [hour, minute] = form.at.split(":").map(Number);
    const orderedTasks = form.tasks.map((tid) => taskMap.get(tid)).filter((t): t is NonNullable<typeof t> => !!t)
      .map(({ targetId, taskId, name: taskName }) => ({ targetId, taskId, name: taskName }));
    const body: PlanSave = {
      name: form.name, days: [...form.days].sort(), minuteOfDay: hour * 60 + minute,
      tasks: orderedTasks,
      deviceIds: data.devices.filter((d) => form.where.includes(d.id)).map((d) => d.id),
      latestStartMinutes: Number(form.late ?? 30),
      jitterMinutes: Number(form.jitter ?? 0),
      coopMode: form.coop,
      coopPartnerIds: form.coop === "custom" ? peerAccounts.filter((a) => form.partners.includes(a.id)).map((a) => a.id).slice(0, 2) : [],
      taskPriorities: prioritiesOf(form),
      // Our own last save may be newer than the plan pushed back so far.
      enabled, revision: Math.max(plan?.revision ?? 0, ours.current ?? 0),
      // Only what the plan changed; a task left out follows the account.
      // Numbers kept as text by an older save ("10") go back as numbers.
      taskConfigs: Object.fromEntries(Object.entries(form.configs).filter(([tid, values]) => form.tasks.includes(tid) && hasOwn(values))
        .map(([tid, values]) => [tid, numbersOf(taskMap.get(tid)?.fieldsSchema, values)])),
    };
    saving.current = true;
    try {
      const saved = plan ? await api<Plan>(`/api/plans/${enc(plan.id)}`, { method: "PUT", body })
        : await api<Plan>(`/api/accounts/${enc(account.id)}/plans`, { method: "POST", body });
      if (saved && typeof saved.revision === "number") ours.current = saved.revision;
      return saved;
    } finally { saving.current = false; }
  };
  const [autoState, setAutoState] = useState<{ state: "saving" | "saved" | "error"; text?: string } | null>(null);
  const persistRef = useRef(persist); persistRef.current = persist;
  const formRef = useRef(form); formRef.current = form;
  const pending = useRef(false); pending.current = auto && dirty && !stale;
  const saveNow = async (): Promise<void> => {
    if (saving.current) { setTimeout(() => void saveNow(), 400); return; }
    const snapshot = formRef.current;
    setAutoState({ state: "saving" });
    try {
      const saved = await persistRef.current();
      setLoaded({ form: snapshot, revision: saved?.revision ?? 0 });
      setAutoState({ state: "saved" });
    } catch (error) { setAutoState({ state: "error", text: (error as Error).message }); }
  };
  useEffect(() => {
    if (!pending.current) return;
    const timer = setTimeout(() => void saveNow(), 700);
    return () => clearTimeout(timer);
  }, [formKey(form), stale]); // eslint-disable-line react-hooks/exhaustive-deps
  // Closed (or switched to another plan) within that moment: the last change is still saved.
  useEffect(() => () => { if (pending.current) void persistRef.current().catch(() => {}); }, []);
  // A new plan saved beside the list stays open, so the next change is to it; on a phone it goes back to the list.
  const submit = () => run(async () => {
    const saved = await persist();
    toast("已保存", { tone: "ok" });
    if (drawer && saved) {
      for (let i = 0; i < 30 && !plansNow.current.some((p) => p.id === saved.id); i++) await new Promise((done) => setTimeout(done, 100));
      if (plansNow.current.some((p) => p.id === saved.id)) { navigate(paths.planEdit(account.id, saved.id), { force: true }); return; }
    }
    navigate(paths.accounts, { force: true });
  });

  const remove = () => {
    if (!plan) return;
    void ask(preset ? { title: `重置「${plan.name}」？`, body: "恢复预设并关闭", ok: "重置", danger: true } : { title: `删除「${plan.name}」？`, ok: "删除", danger: true })
      .then((yes) => { if (yes) void orToast(async () => { await api(`/api/plans/${enc(plan.id)}`, { method: "DELETE" }); navigate(paths.accounts, { force: true }); }, preset ? "已重置" : "已删除"); });
  };

  const staleLine = stale && (
    <p className={s.staleLine} role="status">已在别处更新 · <button type="button" className={s.configLink} onClick={reload}>载入</button></p>
  );

  const setOwn = (tid: string, own: Record<string, unknown>) => setForm((now) => {
    const configs = { ...now.configs };
    if (hasOwn(own)) configs[tid] = own; else delete configs[tid];
    return { ...now, configs };
  });
  const stepsTask = stepsOf ? taskMap.get(stepsOf) : undefined;
  if (stepsTask) {
    return (
      <PlanTaskSteps key={stepsTask.taskId} account={account} plan={plan} detail={stepsTask} planName={form.name || "新建计划"} drawer={drawer}
        own={form.configs[stepsTask.taskId]} close={close} back={() => setStepsOf(null)} />
    );
  }

  // Drag by the handle: the task moves to wherever the pointer is among the panels, live.
  const listRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const startDrag = (tid: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget; handle.setPointerCapture(e.pointerId);
    setDragging(tid);
    const onMove = (ev: PointerEvent) => {
      const panels = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-task]") ?? [])];
      let to = panels.findIndex((el) => ev.clientY < el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2);
      if (to < 0) to = panels.length - 1;
      setForm((now) => {
        const from = now.tasks.indexOf(tid);
        if (from < 0 || from === to) return now;
        const tasks = [...now.tasks]; tasks.splice(from, 1); tasks.splice(to, 0, tid);
        return { ...now, tasks };
      });
    };
    const onUp = () => { setDragging(null); handle.removeEventListener("pointermove", onMove); handle.removeEventListener("pointerup", onUp); handle.removeEventListener("pointercancel", onUp); };
    handle.addEventListener("pointermove", onMove); handle.addEventListener("pointerup", onUp); handle.addEventListener("pointercancel", onUp);
  };
  const move = (idx: number, by: -1 | 1) => {
    const tasks = [...form.tasks]; const [item] = tasks.splice(idx, 1); tasks.splice(idx + by, 0, item); change({ tasks });
  };
  // Removed at once, with 撤销 for a few seconds; its own settings come back with it.
  const removeTask = (idx: number) => {
    const tid = form.tasks[idx]; const configs = form.configs[tid];
    setForm((now) => ({ ...now, tasks: now.tasks.filter((id) => id !== tid) }));
    toast(`已移除「${taskMap.get(tid)?.name ?? "任务"}」`, { action: { text: "撤销", run: () => setForm((now) => {
      if (now.tasks.includes(tid)) return now;
      const tasks = [...now.tasks]; tasks.splice(Math.min(idx, tasks.length), 0, tid);
      return { ...now, tasks, configs: configs ? { ...now.configs, [tid]: configs } : now.configs };
    }) } });
  };
  const last = plan ? planLast(plan, data.jobs, data.devices) : null;
  const next = planNext(plan);
  const unpicked = (game?.tasks ?? []).filter((task) => !form.tasks.includes(task.taskId));
  const deviceText = form.where.length ? data.devices.filter((d) => form.where.includes(d.id)).map((d) => d.name).join("、") || "自动分配" : "自动分配";
  // 用账号设置 names who that is now; 不带 takes no one, not even the account's partners.
  const accountPartners = (account.coopPartnerIds ?? []).map((id) => peerAccounts.find((a) => a.id === id)?.name).filter(Boolean).join("、");
  const chosenPartners = peerAccounts.filter((a) => form.partners.includes(a.id)).map((a) => a.name).join("、");
  const partnerText = form.coop === "none" ? "不带" : form.coop === "custom" && chosenPartners ? chosenPartners : accountPartners ? `用账号设置 · ${accountPartners}` : "用账号设置";

  const title = plan ? plan.name : preset ? preset.name : "新建计划";
  // With unsaved edits the plan is saved first (a refusal is said beside 保存计划 and nothing runs), so what runs is what is on screen.
  const runNow = plan ? <Button small disabled={starting || busy} onClick={async () => {
    setStarting(true);
    try {
      if (dirty) {
        const result: { saved?: Plan | null } = {};
        await run(async () => { result.saved = await persist(); });
        if (!("saved" in result)) return;
        setLoaded({ form, revision: result.saved?.revision ?? plan.revision + 1 });
      }
      if (await orToast(() => api(`/api/plans/${enc(plan.id)}/run`, { method: "POST", body: {} }))) runSubmitted(null, data.devices, paths.account(account.id, "runs"));
    }
    finally { setStarting(false); }
  }}>{dirty ? "保存并运行" : "立即运行"}</Button> : undefined;
  const lastLine = (last || next) && (
    <p className={ui.tiny} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      {next && <span>{next}</span>}
      {last && <>{next && <span aria-hidden="true">·</span>}上次 {shortTime(last.at)} <Pill tone={last.tone}>{last.label}</Pill>
        {last.detail && last.tone !== "ok" && <span>{pageWords(last.detail)}</span>}
        {last.jobId && <Link to={paths.job(last.jobId)} className={s.configLink}>查看</Link>}</>}
    </p>
  );
  const dayPicks = (
    <div className={drawer ? `${s.daysRow} ${drawerStyles.choiceGroup}` : s.daysRow} role="group" aria-label="星期">
      {WEEK.map((label, i) => (
        <button key={label} type="button" role="checkbox" aria-checked={form.days.includes(i + 1)} aria-label={`周${label}`}
          className={form.days.includes(i + 1) ? `${s.dayPick} ${s.dayOn}` : s.dayPick} onClick={() => change({ days: flip(form.days, i + 1, !form.days.includes(i + 1)) })}>{label}</button>
      ))}
    </div>
  );
  // Moving the start keeps the window's length, as moving an event in a calendar does; an end at or before it is the next day's.
  const start = minutesOf(form.at), late = form.late ?? 30;
  const timeWindow = (
    <span className={s.window}>
      <TimePicker required label="开始" value={form.at} onChange={(at) => change({ at })} />
      <span>到{start + late >= 1440 ? "次日" : ""}</span>
      <TimePicker required label="最晚开始" value={clockText((start + late) % 1440)} onChange={(end) => change({ late: (minutesOf(end) - start + 1439) % 1440 + 1 })} />
    </span>
  );
  const tasksCard = (
    <Card flush as="section">
    <CardHead title="执行任务" aside={<span className={ui.tiny}>{form.tasks.length} 项{plan?.followsPreset ? " · 随预设更新" : ""}</span>} />
    <div ref={listRef}>
    {form.tasks.map((tid, idx) => {
      const task = taskMap.get(tid);
      if (!task) return null;
      const open = openPanels.includes(tid);
      return (
        <PlanTaskPanel key={tid} account={account} task={task} own={form.configs[tid]} open={open} dragging={dragging === tid}
          toggle={() => setOpenPanels((now) => open ? now.filter((id) => id !== tid) : [...now, tid])}
          priority={form.priorities[tid] ?? "normal"} setPriority={(priority) => setForm((now) => ({ ...now, priorities: { ...now.priorities, [tid]: priority } }))}
          setOwn={(own) => setOwn(tid, own)} steps={() => setStepsOf(tid)} remove={() => removeTask(idx)}
          handle={
            <button type="button" className={s.dragHandle} aria-label={`拖动排序：${task.name}（上下键移动，Delete 移除）`} title="拖动排序"
              onPointerDown={(e) => startDrag(tid, e)}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" && idx > 0) { e.preventDefault(); move(idx, -1); }
                if (e.key === "ArrowDown" && idx < form.tasks.length - 1) { e.preventDefault(); move(idx, 1); }
                if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeTask(idx); }
              }}>⋮⋮</button>
          } />
      );
    })}
    </div>
    {unpicked.length > 0 && <Row><TaskPicker tasks={unpicked} add={(id) => change({ tasks: [...form.tasks, id] })} /></Row>}
  </Card>
  );
  const deviceChecks = data.devices.map((device) => <Check key={device.id} label={device.online ? device.name : `${device.name}（离线）`} checked={form.where.includes(device.id)} onChange={(on) => change({ where: flip(form.where, device.id, on) })} />);
  // 用账号设置 / 不带, or up to two partners of the plan's own; taking the last one off follows the account again.
  const pickPartner = (id: string, on: boolean) => {
    const now = form.coop === "custom" ? form.partners : [];
    if (on && now.length >= 2) return;
    const partners = flip(now, id, on);
    change(partners.length ? { coop: "custom", partners } : { coop: "account", partners: [] });
  };
  const partnerChecks = (
    <>
      <Check label={accountPartners ? `用账号设置（${accountPartners}）` : "用账号设置"} checked={form.coop === "account"} onChange={(on) => { if (on) change({ coop: "account", partners: [] }); }} />
      <Check label="不带" checked={form.coop === "none"} onChange={(on) => { if (on) change({ coop: "none", partners: [] }); }} />
      {peerAccounts.map((peer) => <Check key={peer.id} label={peer.nickname ? `${peer.name} · ${peer.nickname}` : peer.name}
        checked={form.coop === "custom" && form.partners.includes(peer.id)} onChange={(on) => pickPartner(peer.id, on)} />)}
    </>
  );
  const status = (
    <span role="status" className={message && !message.ok ? s.statusBad : ui.tiny} style={{ flex: 1, minWidth: 0, whiteSpace: "normal", fontSize: 13 }}>
      {auto ? (autoState?.state === "error" ? <span className={s.statusBad}>{autoState.text}</span> : autoState?.state === "saving" || (dirty && !stale) ? "保存中…" : autoState?.state === "saved" ? "已自动保存" : "改动会自动保存")
        : message && !message.ok ? message.text : dirty ? "未保存" : ""}
    </span>
  );

  if (drawer) {
    const pick = (label: string, text: string, checks: ReactNode) => (
      <DrawerField label={label}>
        <div className={drawerStyles.pick}>
          <Popover label={label} plain trigger={<span className={drawerStyles.select}><span>{text}</span><span aria-hidden="true">▾</span></span>}>
            {() => <div className={s.pickPanel}>{checks}</div>}
          </Popover>
        </div>
      </DrawerField>
    );
    return (
      <>
        <DrawerHead title={title} aside={runNow} onClose={close} />
        <DrawerBody>
          {staleLine}
          {lastLine}
          <DrawerGrid>
            <DrawerField label="名称"><input type="text" required maxLength={40} aria-label="名称" value={form.name} onChange={(e) => change({ name: e.target.value })} /></DrawerField>
            <DrawerField label="时间段">{timeWindow}</DrawerField>
            <DrawerField label="浮动"><Stepper label="浮动" unit="分" min={0} max={60} value={form.jitter} onChange={(jitter) => change({ jitter })} /></DrawerField>
            <DrawerField label="周期">{dayPicks}</DrawerField>
          </DrawerGrid>
          {tasksCard}
          {(data.devices.length > 0 || (peerAccounts.length > 0 && !coopLocked)) && (
            <DrawerGrid>
              {data.devices.length > 0 && pick("设备", deviceText, deviceChecks)}
              {peerAccounts.length > 0 && !coopLocked && pick("协战（最多 2 个）", partnerText, partnerChecks)}
            </DrawerGrid>
          )}
          {((switchLocked && data.devices.length > 0) || (coopLocked && peerAccounts.length > 0)) && (
            <Card flush>
              {switchLocked && data.devices.length > 0 && <ProLockRow compact name="自动切号" label="自动切号" detail={`只在登录着${account.name}的应用上跑`} />}
              {coopLocked && peerAccounts.length > 0 && <ProLockRow compact label="协战" />}
            </Card>
          )}
        </DrawerBody>
        <DrawerFoot>
          {plan && <Button variant="danger" onClick={remove}>{preset ? "重置" : "删除"}</Button>}
          {status}
          {auto ? <Button onClick={close}>完成</Button> : <>
            <Button onClick={close}>取消</Button>
            <Button variant="primary" onClick={submit} disabled={busy}>{preset ? "保存并启用" : "保存计划"}</Button>
          </>}
        </DrawerFoot>
      </>
    );
  }

  return (
    <>
      <Breadcrumb items={[["计划", paths.accounts], [account.name, paths.account(account.id)], [plan?.name ?? preset?.name ?? "新建计划", null]]} />
      <PageHeader title={title} aside={runNow} />
      {staleLine}
      {lastLine}

      <Card flush as="section">
        <CardHead title="时间与周期" />
        <Row>
          <span style={{ flex: 1 }}>名称</span>
          <input type="text" required maxLength={40} aria-label="名称" value={form.name} onChange={(e) => change({ name: e.target.value })} className={s.inlineInput} />
        </Row>
        <Row>
          <span style={{ flex: 1 }}>时间段</span>
          {timeWindow}
        </Row>
        <Row>
          <span style={{ flex: 1 }}>浮动</span>
          <Stepper label="浮动" unit="分" min={0} max={60} value={form.jitter} onChange={(jitter) => change({ jitter })} />
        </Row>
        {dayPicks}
      </Card>

      {tasksCard}

      {(data.devices.length > 0 || peerAccounts.length > 0) && (
        <Card flush as="section">
          <CardHead title="设备与协战" />
          {data.devices.length > 0 && (
            <PickRow label="设备" text={deviceText}>{deviceChecks}</PickRow>
          )}
          {switchLocked && data.devices.length > 0 && <ProLockRow name="自动切号" label="自动切号" detail={`只在登录着${account.name}的应用上跑`} />}
          {peerAccounts.length > 0 && (coopLocked ? <ProLockRow label="协战" />
            : <PickRow label="协战（最多 2 个）" text={partnerText}>{partnerChecks}</PickRow>)}
        </Card>
      )}

      <FootBar>
        {plan && <Button variant="danger" onClick={remove}>{preset ? "重置" : "删除"}</Button>}
        {status}
        {!auto && <Button variant="primary" onClick={submit} disabled={busy} style={{ flex: "1 1 160px" }}>{preset ? "保存并启用" : "保存计划"}</Button>}
      </FootBar>
    </>
  );
}

/** The account's 参数套 for [detail] once [load] (the panel is open); none when they can't be read. */
function useAccountPresets(account: GameAccount, detail: GameTask, load: boolean): TaskPreset[] {
  const [presets, setPresets] = useState<TaskPreset[] | null>(null);
  useEffect(() => {
    if (!load || presets !== null) return;
    let alive = true;
    api<TaskPreset[]>(`/api/accounts/${enc(account.id)}/presets/${enc(detail.targetId)}/${enc(detail.taskId)}`)
      .then((list) => { if (alive) setPresets(list); }).catch(() => { if (alive) setPresets([]); });
    return () => { alive = false; };
  }, [account.id, detail.targetId, detail.taskId, load]); // eslint-disable-line react-hooks/exhaustive-deps
  return presets ?? [];
}

/** The account's saved values for [detail], or {} when they can't be read. */
function useAccountValues(account: GameAccount, detail: GameTask, load: boolean): Record<string, unknown> | null {
  const [values, setValues] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    if (!load || values !== null) return;
    let alive = true;
    api<ConfigView>(`/api/accounts/${enc(account.id)}/configs/${enc(detail.targetId)}/${enc(detail.taskId)}`)
      .then((cfg) => { if (alive) setValues(cfg.values); }).catch(() => { if (alive) setValues({}); });
    return () => { alive = false; };
  }, [account.id, detail.targetId, detail.taskId, load]); // eslint-disable-line react-hooks/exhaustive-deps
  return values;
}

/**
 * One task of a plan as a folding panel: the head names it (and 单独改 when the plan changed something), 步骤 opens the
 * step list; open, it shows the settings. They start from the account's settings with the plan's own changes on top,
 * and only what differs from the account is kept as the plan's own. Nothing is saved here: 保存计划 does it.
 */
const PRIORITIES: [TaskPriority, string][] = [["first", "优先"], ["normal", "普通"], ["spare", "有空再做"]];
function PlanTaskPanel({ account, task, own, open, dragging, priority, setPriority, toggle, setOwn, steps, remove, handle }: {
  account: GameAccount; task: GameTask; own?: Record<string, unknown>; open: boolean; dragging: boolean;
  priority: TaskPriority; setPriority: (priority: TaskPriority) => void; toggle: () => void;
  setOwn: (own: Record<string, unknown>) => void; steps: () => void; remove: () => void; handle: ReactNode;
}) {
  const swipe = useSwipeRight(remove);
  const fields = task.fieldsSchema ?? [];
  const saved = useAccountValues(account, task, open);
  const presets = useAccountPresets(account, task, open);
  const base = resolveTaskDefaults(task, saved ?? {});
  const values = resolveTaskDefaults(task, { ...(saved ?? {}), ...(own ?? {}) });
  const differs = (shown: Record<string, unknown>) => {
    const visible = new Set(fields.filter((def) => settingVisible(def, shown)).map((def) => def.id));
    return Object.fromEntries(Object.entries(shown).filter(([id, value]) => value !== undefined && visible.has(id) && JSON.stringify(value) !== JSON.stringify(base[id])));
  };
  const changed = hasOwn(own);
  const bodyId = `plan-task-${task.taskId}`;
  return (
    <div className={s.taskPanel} data-task={task.taskId} data-open={open || undefined} data-dragging={dragging || undefined}>
      <div className={s.swipeBack} aria-hidden="true" style={{ opacity: Math.min(1, swipe.offset / SWIPE_REMOVE) }}>移除</div>
      <div className={s.taskPanelHead} {...swipe.bind} style={swipe.offset ? { transform: `translateX(${swipe.offset}px)` } : undefined} data-swiping={swipe.active || undefined}>
        {handle}
        <button type="button" className={s.taskPanelToggle} aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
          <span className={s.taskPanelChevron} aria-hidden="true">›</span>
          <span className={s.taskPanelName}>{task.name}</span>
          {changed && <Tag>单独改</Tag>}
          {!open && changed && <span className={`${ui.tiny} ${s.ellipsis}`}>{ownText(task, own!)}</span>}
        </button>
        <span className={s.priority}><TextSelect label={`${task.name}的优先级`} value={priority} options={PRIORITIES} onChange={setPriority} /></span>
        <button type="button" className={s.configLink} onClick={steps}>步骤 ›</button>
        <button type="button" className={s.removeTask} aria-label={`移除${task.name}`} title="移除（可撤销）" onClick={remove}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
        </button>
      </div>
      {open && (
        <div id={bodyId} className={s.taskPanelBody}>
          {saved !== null && fields.length > 0 && presets.length > 0 && (
            <p className={s.followLine}>
              <span className={ui.tiny}>用参数套填入：</span>
              {presets.map((preset) => (
                <Button key={preset.id} small onClick={() => setOwn(differs(resolveTaskDefaults(task, { ...(saved ?? {}), ...preset.values })))}>{preset.name}</Button>
              ))}
            </p>
          )}
          {saved === null ? <Loading />
            : fields.length === 0 ? <p className={ui.tiny}>没有参数</p>
            : <StepGroupedFieldsets flat bare detail={task} fields={fields} values={values} change={(id, next) => setOwn(differs({ ...values, [id]: next }))} />}
          {changed && <button type="button" className={s.configLink} onClick={() => setOwn({})}>改回账号设置</button>}
        </div>
      )}
    </div>
  );
}

const SWIPE_REMOVE = 110;
/**
 * Swipe a row to the right to remove it: it follows the finger, and let go past [SWIPE_REMOVE] px it is removed (the
 * caller offers 撤销). A vertical move is left to the page's scroll; a swipe swallows the click that ends it.
 */
function useSwipeRight(onRemove: () => void) {
  const [offset, setOffset] = useState(0);
  const [active, setActive] = useState(false);
  const start = useRef<{ x: number; y: number; id: number; swiping: boolean } | null>(null);
  const swallow = useRef(false);
  const bind = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      // A swipe is a finger's gesture; with a mouse the row's own buttons do it.
      if (e.pointerType !== "touch" || (e.target as HTMLElement).closest(`.${s.dragHandle}`)) return;
      start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, swiping: false };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const at = start.current;
      if (!at || at.id !== e.pointerId) return;
      const dx = e.clientX - at.x; const dy = e.clientY - at.y;
      if (!at.swiping) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start.current = null; return; }
        if (dx < 12 || dx < Math.abs(dy)) return;
        at.swiping = true; setActive(true); e.currentTarget.setPointerCapture(e.pointerId);
      }
      setOffset(Math.max(0, dx));
    },
    onPointerUp: () => {
      const at = start.current; start.current = null;
      if (!at?.swiping) return;
      swallow.current = true; setActive(false);
      if (offset >= SWIPE_REMOVE) onRemove(); else setOffset(0);
    },
    onPointerCancel: () => { start.current = null; setActive(false); setOffset(0); },
    onClickCapture: (e: ReactMouseEvent) => { if (swallow.current) { swallow.current = false; e.preventDefault(); e.stopPropagation(); } },
  };
  return { offset, active, bind };
}

/** A plan's task as its list of steps, each marked 执行 or 跳过 with the values this plan would run it with. */
function PlanTaskSteps({ account, plan, detail, planName, own, drawer, back, close }: {
  account: GameAccount; plan: Plan | null; detail: GameTask; planName: string; own?: Record<string, unknown>; drawer?: boolean;
  back: () => void; close: () => void;
}) {
  const saved = useAccountValues(account, detail, true);
  const values = resolveTaskDefaults(detail, { ...(saved ?? {}), ...(own ?? {}) });
  const stepHref = (sid: string) => paths.taskStep(detail.targetId, detail.taskId, sid, plan ? { accountId: account.id, planId: plan.id } : { accountId: account.id });
  const content = saved === null ? <Loading card /> : <TaskStepsList detail={detail} values={values} stepHref={stepHref} />;
  const crumb = <button type="button" className={s.backLink} onClick={back}>‹ {planName}</button>;
  if (drawer) {
    return (
      <>
        <DrawerHead title={`${detail.name} · 步骤`} onClose={close} />
        <DrawerBody>{crumb}{content}</DrawerBody>
      </>
    );
  }
  return (
    <>
      {crumb}
      <PageHeader title={`${detail.name} · 步骤`} subtitle={planName} />
      {content}
    </>
  );
}

/** ＋ 添加任务: a searchable list that stays open, so several tasks go in one after another; Enter takes the first match. */
function TaskPicker({ tasks, add }: { tasks: GameTask[]; add: (taskId: string) => void }) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const shown = words ? tasks.filter((t) => t.name.toLowerCase().includes(words) || t.taskId.toLowerCase().includes(words)) : tasks;
  return (
    <Popover label="添加任务" plain role="dialog" trigger={<span className={s.addTask}>＋ 添加任务</span>}>
      {() => (
        <div className={s.taskPicker}>
          <input autoFocus className={s.taskSearch} placeholder="搜索任务" aria-label="搜索任务" value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { e.preventDefault(); add(shown[0].taskId); setQuery(""); } }} />
          <div className={s.taskOptions} role="listbox" aria-label="任务">
            {shown.length ? shown.map((task) => (
              <button key={task.taskId} type="button" role="option" aria-selected={false} className={s.taskOption} onClick={() => add(task.taskId)}>{task.name}</button>
            )) : <span className={ui.tiny} style={{ padding: "8px 10px" }}>没有匹配的任务</span>}
          </div>
        </div>
      )}
    </Popover>
  );
}
