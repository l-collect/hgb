import { Fragment, useEffect, useState } from "react";
import { api, ApiFailure, enc } from "../../api/client";
import type { App, Device, GameAccount, Job, JobPage, JobState } from "../../api/types";
import { Button, Empty, ErrorCard, Loading, Pill, RowLink } from "../../components/ui";
import { ask } from "../../components/Confirm";
import { orToast } from "../../components/useAction";
import { toast } from "../../components/Toast";
import { ACTIVE, clockOf, dayLabel, jobPaused, jobSource, jobStatus, pageWords, shortTime, waitReason } from "../../format";
import { paths } from "../../router";
import { usePro } from "../../components/Pro";
import { useConsole } from "../../state/context";
import s from "./Jobs.module.css";

/** The jobs an app holds: the one it is running (or was just handed), then the ones queued behind it. */
export function appJobs(jobs: Job[], deviceId: string, appKey: string): { current: Job | null; queued: Job[] } {
  const mine = jobs.filter((job) => job.deviceId === deviceId && job.appKey === appKey && ACTIVE.has(job.state));
  const current = mine.find((job) => job.state === "RUNNING") ?? mine.find((job) => job.state === "LEASED") ?? null;
  return { current, queued: mine.filter((job) => job !== current).reverse().sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)) };
}
/** Where a job ran, as the list shows it: the device, and the app when the device has more than one. */
export function jobPlace(job: Job, devices: Device[]): string {
  if (!job.deviceName) return job.state === "WAITING" ? "等可用设备" : "—";
  const device = devices.find((item) => item.id === job.deviceId);
  const app = device && device.apps.length > 1 ? device.apps.find((item) => item.key === job.appKey) : undefined;
  return app ? `${job.deviceName} · ${app.name}` : job.deviceName;
}
export const lastFinished = (jobs: Job[], keep: (job: Job) => boolean) => jobs.find((job) => keep(job) && !ACTIVE.has(job.state)) ?? null;

export function jobCommand(job: Job, command: "pause" | "resume" | "cancel") {
  return orToast(() => api(`/api/jobs/${enc(job.id)}/${command}`, { method: "POST", body: {} }));
}

/**
 * What to say once a run is submitted, from the job the server made: 「已排进 {设备} · 查看」, or, when its device is
 * offline, that it waits for it; without a job (a plan's 立即运行) only 「已提交 · 查看」 to [fallback].
 */
export function runSubmitted(job: Job | null | undefined, devices: Device[], fallback: string = paths.devices) {
  if (!job?.id) { toast("已提交", { tone: "ok", link: { to: fallback, text: "查看" } }); return; }
  const link = { to: paths.job(job.id), text: "查看" };
  const device = devices.find((item) => item.id === job.deviceId);
  if ((device && !device.online) || job.waitReason === "设备离线") { toast("设备离线，30 分钟内上线才执行", { tone: "ok", link }); return; }
  toast(job.deviceName ? `已排进 ${jobPlace(job, devices)}` : "已提交", { tone: "ok", link });
}
/** Starts [job]'s task again for the same account; the server picks the app. */
export async function rerun(job: Job, devices: Device[]) {
  const made = await api<Job>("/api/jobs", { method: "POST", body: { targetId: job.targetId, taskId: job.taskId, accountId: job.accountId, deviceId: null, appKey: null } });
  runSubmitted(made, devices);
}
/** Stops a running job, or gives up an unconfirmed one, once the user agrees; a job still queued is cancelled at once. */
export async function stopJob(job: Job) {
  const question = job.state === "UNKNOWN" ? { title: "放弃本次？", body: "这一步按没做完算，手机腾出来", ok: "放弃" }
    : job.state === "RUNNING" ? { title: `停止「${job.taskName}」？`, body: "任务会停在当前这一步", ok: "停止" }
    : null;
  if (question && !await ask({ ...question, danger: true })) return;
  await jobCommand(job, "cancel");
}
/**
 * 远程核对: tells the phone holding [job]'s unconfirmed step that it was done (做完了) or is to be done again (重做这步),
 * as if pressed there, naming the check it answers. Only 「已发给手机」 is said: the job goes back to running and on, as
 * the stream reports it; a refusal (409 not_pending / device_offline) is the server's own words in a toast.
 */
export function resolveJob(job: Job, outcome: "done" | "redo") {
  return orToast(() => api(`/api/jobs/${enc(job.id)}/resolve`, { method: "POST", body: { outcome, check: job.check ?? null } }), "已发给手机");
}
/** Whether the phone still waits on [job]'s check, so 做完了 / 重做这步 can be answered from here. */
export const canResolve = (job: Job) => job.state === "UNKNOWN" && !!job.held && job.check != null;
/**
 * 做完了 / 重做这步 (only while the phone holds the check) and 放弃本次 for a result left unconfirmed; the first is the
 * main one. Once either check button is pressed both stay off until the job's state, check or updatedAt changes.
 */
export function ResolveControls({ job, small }: { job: Job; small?: boolean }) {
  const version = `${job.state}|${job.check ?? ""}|${job.updatedAt}`;
  const [sent, setSent] = useState<string | null>(null);
  const answered = sent === version;
  const resolve = (outcome: "done" | "redo") => { if (answered) return; setSent(version); void resolveJob(job, outcome).then((ok) => { if (!ok) setSent(null); }); };
  return (
    <>
      {canResolve(job) && <>
        <Button small={small} variant="primary" disabled={answered} onClick={() => resolve("done")}>做完了</Button>
        <Button small={small} disabled={answered} onClick={() => resolve("redo")}>重做这步</Button>
      </>}
      <Button small={small} variant="danger" onClick={() => void stopJob(job)}>放弃本次</Button>
    </>
  );
}
/** Pause or resume, and stop (or cancel before it starts), for a job that is still going; 核对 for an unconfirmed one. */
export function JobControls({ job, small }: { job: Job; small?: boolean }) {
  const { data } = useConsole();
  const [busy, setBusy] = useState(false);
  if (job.cancelRequested) return null;
  // Paused on the phone itself counts too: 继续 works from here.
  const paused = jobPaused(job, data.devices);
  const command = async (what: "pause" | "resume") => { setBusy(true); try { await jobCommand(job, what); } finally { setBusy(false); } };
  // A result left unconfirmed holds the phone: say whether the step was done, or give it up and free the phone.
  if (job.state === "UNKNOWN") return <ResolveControls job={job} small={small} />;
  if (!ACTIVE.has(job.state)) return null;
  return (
    <>
      {job.state === "RUNNING" && <Button small={small} disabled={busy} onClick={() => void command(paused ? "resume" : "pause")}>{paused ? "继续" : "暂停"}</Button>}
      <Button small={small} variant="danger" onClick={() => void stopJob(job)}>{job.state === "RUNNING" ? "停止" : "取消"}</Button>
    </>
  );
}
/** Whether 重跑 is offered: an ended run of an account that still exists; not one left unconfirmed, which is 核对 first. */
export const canRerun = (job: Job, accountExists: boolean) => !ACTIVE.has(job.state) && job.state !== "UNKNOWN" && !!job.accountId && accountExists;

export type RunColumn = "place" | "account" | "source";
/**
 * Why a run ended badly or waits, in a few words, for a list: a failure's reason after the kind of cause (脚本问题：…),
 * what holds a queued one, and for a completed run only what the user has to change (阵容打不过：…).
 */
export function runNote(job: Job): string {
  if (waitReason(job)) return waitReason(job);
  const kind = job.cause ? `${job.cause.label}：` : "";
  if ((job.state === "FAILED" || job.state === "UNKNOWN" || job.state === "SKIPPED") && job.detail) return kind + pageWords(job.detail);
  if (job.state === "COMPLETED" && job.cause) return kind + pageWords(job.detail);
  return "";
}
/**
 * Run records as rows that open the record, newest first as the server sends them. Two lines: the task (· account) with
 * its state at the end, then one muted line, cut short when too long: when it started · the device (only with more than
 * one) · the plan · why it failed or waits.
 */
export function RunRows({ jobs, devices, columns, limit, byDay }: { jobs: Job[]; devices: Device[]; columns: RunColumn[]; limit?: number; byDay?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = limit && !all ? jobs.slice(0, limit) : jobs;
  return (
    <>
      {shown.map((job, index) => {
        const [label, tone] = jobStatus(job, devices);
        const note = runNote(job);
        // [byDay]: a row per day above its runs, which then show only the hour.
        const day = byDay ? dayLabel(job.createdAt) : "";
        const newDay = byDay && (index === 0 || dayLabel(shown[index - 1].createdAt) !== day);
        const sub = [byDay ? clockOf(job.createdAt) : shortTime(job.createdAt), columns.includes("place") && devices.length > 1 ? jobPlace(job, devices) : null,
          columns.includes("source") ? jobSource(job).replace(/^计划 · /, "") : null].filter(Boolean).join(" · ");
        return (
          <Fragment key={job.id}>
          {newDay && <div className={s.dayRow}>{day}</div>}
          <RowLink to={paths.job(job.id)}>
            <span className={s.runLine}>
              <span className={s.task}>{job.taskName}{job.accountName ? <span className={s.runAccount}> · {job.accountName}</span> : null}</span>
              <span className={s.state}><Pill tone={tone} live={ACTIVE.has(job.state)}>{label}</Pill></span>
            </span>
            <span className={s.runSub}>{sub}{note && <>{sub && " · "}<span className={job.state === "FAILED" ? s.noteFail : s.noteWait}>{note}</span></>}</span>
          </RowLink>
          </Fragment>
        );
      })}
      {limit && jobs.length > limit ? <div className={s.more}><Button variant="link" onClick={() => setAll(!all)}>{all ? "收起" : `全部 ${jobs.length} 条`}</Button></div> : null}
    </>
  );
}

/**
 * Starts tasks now: a toast says where it went (「已排进 X · 查看」), and a refusal stays as a note beside the task.
 * [place] is the app to send it to, or none to let the server pick an app signed in to the account (or one that can
 * switch to it).
 */
export function useRunNow() {
  const { data } = useConsole();
  const [notes, setNotes] = useState<Record<string, { text: string; ok: boolean }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  /** [presetId]: run with that 参数套 instead of the task's saved settings. */
  const run = async (task: { targetId: string; taskId: string }, accountId: string, place: { deviceId: string; appKey: string } | null, presetId?: string) => {
    const key = task.taskId; setBusy(key);
    setNotes((now) => { const next = { ...now }; delete next[key]; return next; });
    try {
      const job = await api<Job>("/api/jobs", { method: "POST", body: { targetId: task.targetId, taskId: task.taskId, accountId, deviceId: place?.deviceId ?? null,
        appKey: place?.appKey ?? null, presetId: presetId ?? null } });
      runSubmitted(job, data.devices);
    } catch (error) {
      setNotes((now) => ({ ...now, [key]: { text: error instanceof Error ? error.message : "提交失败", ok: false } }));
    } finally { setBusy(null); }
  };
  return { notes, busy, run, clear: () => setNotes({}) };
}
export function Note({ note }: { note?: { text: string; ok: boolean } }) {
  if (!note?.text) return null;
  return <span className={!note.ok ? s.noteBad : s.note} role="status">{note.text}</span>;
}

/**
 * Free: running [accountId] needs the switch to it, a Pro feature, unless the app it goes to is signed in to it; left to
 * the server ([place] null), unless some app of [gameId] is.
 */
export function useSwitchLocked(gameId: string | undefined, accountId: string | undefined, place: App | null | undefined): boolean {
  const { data } = useConsole();
  const locked = usePro().locked("allowAutoAccountSwitch");
  if (!locked || !gameId || !accountId) return false;
  if (place) return place.accountId !== accountId;
  return !data.devices.some((device) => device.apps.some((app) => app.gameId === gameId && app.accountId === accountId));
}

const nameOf = (accounts: GameAccount[], id: string | null) => accounts.find((item) => item.id === id)?.name ?? null;
/** Only when running [accountId] on [app] switches accounts (or cannot): what will happen, in one short line. */
export function switchNote(app: App, accountId: string, accounts: GameAccount[]): string | null {
  if (app.accountId === accountId) return null;
  const name = nameOf(accounts, accountId) ?? "这个账号";
  if (!app.switchable) return `${app.name}不能切号，需已登录${name}`;
  const back = nameOf(accounts, app.defaultAccountId);
  return `先切到${name}${back ? `，跑完切回${back}` : ""}`;
}

/** Which 战报 to read from the server: by state, account, plan, and created since [from]. */
export interface JobQuery { states?: JobState[]; accountId?: string; planId?: string; from?: number; limit?: number }
const matches = (query: JobQuery, job: Job) => (!query.states || query.states.includes(job.state)) && (!query.accountId || job.accountId === query.accountId)
  && (!query.planId || job.planId === query.planId) && (!query.from || job.createdAt >= query.from);
/** The states each 战报 filter asks the server for; all asks for none. */
export const FILTER_STATES: Record<"all" | "active" | "done" | "bad" | "waiting", JobState[] | undefined> = {
  all: undefined, active: ["LEASED", "RUNNING"], done: ["COMPLETED"], bad: ["FAILED", "UNKNOWN"], waiting: ["QUEUED", "WAITING"],
};

/**
 * 战报 a page at a time (GET /api/jobs?limit=&before=&state=…), newest first, with 加载更多 while there is more. The
 * event stream's latest jobs are laid over what was read, so a run changing or starting shows at once; a run that no
 * longer matches the filter leaves the list.
 */
export function useJobPages(query: JobQuery) {
  const { data } = useConsole();
  const key = JSON.stringify(query);
  const [pages, setPages] = useState<{ key: string; items: Job[]; nextBefore: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const read = async (before?: string): Promise<{ items: Job[]; nextBefore: string | null }> => {
    const params = new URLSearchParams({ limit: String(query.limit ?? 50) });
    if (query.states) params.set("state", query.states.join(","));
    if (query.accountId) params.set("accountId", query.accountId);
    if (query.planId) params.set("planId", query.planId);
    if (query.from) params.set("from", String(query.from));
    if (before) params.set("before", before);
    const reply = await api<JobPage | Job[]>(`/api/jobs?${params}`);
    // An older server answers with its latest jobs and no more.
    return Array.isArray(reply) ? { items: reply.filter((job) => matches(query, job)), nextBefore: null } : { items: reply.items, nextBefore: reply.nextBefore ?? null };
  };
  useEffect(() => {
    let live = true;
    setError(null);
    read().then((page) => { if (live) setPages({ key, ...page }); }).catch((failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [key, data.epoch, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const loaded = pages?.key === key ? pages : null;
  let items: Job[] | null = null;
  if (loaded) {
    const live = new Map(data.jobs.map((job) => [job.id, job]));
    const have = new Set(loaded.items.map((job) => job.id));
    // With more pages to come, a streamed job as old as the last one read belongs to (or ties with) the next page:
    // it is left to that page, so 加载更多 does not move it.
    const oldest = loaded.nextBefore ? loaded.items[loaded.items.length - 1]?.createdAt ?? 0 : null;
    const fresh = data.jobs.filter((job) => !have.has(job.id) && (oldest === null || job.createdAt > oldest) && matches(query, job));
    // The server orders by created, then its own sequence, then id. Jobs created in the same millisecond keep the order
    // they came in (the pages', or the stream's); between a read and a streamed one, id decides, as on the server.
    const pageAt = new Map(loaded.items.map((job, index) => [job.id, index]));
    const freshAt = new Map(fresh.map((job, index) => [job.id, index]));
    const tie = (a: Job, b: Job) => {
      const pa = pageAt.get(a.id), pb = pageAt.get(b.id);
      if (pa !== undefined && pb !== undefined) return pa - pb;
      const fa = freshAt.get(a.id), fb = freshAt.get(b.id);
      if (fa !== undefined && fb !== undefined) return fa - fb;
      return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
    };
    items = [...fresh, ...loaded.items.map((job) => live.get(job.id) ?? job)].filter((job) => matches(query, job))
      .sort((a, b) => b.createdAt - a.createdAt || tie(a, b));
  }
  const more = loaded?.nextBefore ? async () => {
    const before = loaded.nextBefore!;
    setBusy(true);
    try {
      const page = await read(before);
      setPages((now) => {
        if (!now || now.key !== key) return now;
        const seen = new Set(now.items.map((job) => job.id));
        return { key, items: [...now.items, ...page.items.filter((job) => !seen.has(job.id))], nextBefore: page.nextBefore };
      });
    } catch (failure) { toast(failure instanceof Error ? failure.message : "读取失败", { tone: "bad" }); }
    finally { setBusy(false); }
  } : null;
  return { items, more, busy, error, retry: () => setAttempt((n) => n + 1) };
}

/** 加载更多 under a list read a page at a time. */
export function MoreRuns({ pages }: { pages: ReturnType<typeof useJobPages> }) {
  if (!pages.more) return null;
  return <div className={s.more}><Button variant="link" disabled={pages.busy} onClick={() => void pages.more?.()}>{pages.busy ? "读取中…" : "加载更多"}</Button></div>;
}

/** Run records read from the server a page at a time, as rows (RunRows) with 加载更多. */
export function PagedRuns({ query, devices, columns, empty = "还没有战报" }: { query: JobQuery; devices: Device[]; columns: RunColumn[]; empty?: string }) {
  const pages = useJobPages(query);
  if (!pages.items) return pages.error ? <ErrorCard text={pages.error} retry={pages.retry} /> : <Loading />;
  if (!pages.items.length) return <Empty>{empty}</Empty>;
  return <><RunRows byDay jobs={pages.items} devices={devices} columns={columns} /><MoreRuns pages={pages} /></>;
}

/**
 * One job: the event stream's copy while it is among the latest, else read by id (GET /api/jobs/{id}). [state] is
 * missing on 404 (not there, or not this user's).
 */
export function useJob(id: string | null) {
  const { data } = useConsole();
  const live = id ? data.jobs.find((job) => job.id === id) : undefined;
  const [read, setRead] = useState<{ id: string; job: Job | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id || live) return;
    let current = true;
    api<Job>(`/api/jobs/${enc(id)}`).then((job) => { if (current) setRead({ id, job, error: null }); })
      .catch((failure: Error) => { if (current) setRead({ id, job: null, error: failure instanceof ApiFailure && failure.status === 404 ? null : failure.message }); });
    return () => { current = false; };
  }, [id, !!live, data.epoch, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = read?.id === id ? read : null;
  const job = live ?? mine?.job ?? null;
  const state: "found" | "loading" | "missing" | "failed" = job ? "found" : !mine ? "loading" : mine.error ? "failed" : "missing";
  return { job, state, error: mine?.error ?? null, retry: () => { setRead(null); setAttempt((n) => n + 1); } };
}
