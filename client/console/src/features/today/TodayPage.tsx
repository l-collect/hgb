import { RunningHero } from "../../components/Hero";
import type { Device, Job, Plan } from "../../api/types";
import { Card, CardHead, Empty, Muted, PageHeader, Pill, RowLink, ui } from "../../components/ui";
import { nextTime, pageWords, shortTime } from "../../format";
import { Link, paths } from "../../router";
import { useConsole } from "../../state/context";
import { useCurrentAccountId } from "../../state/currentAccount";
import { useWide } from "../../shell/useWidth";
import { InstallAppCard } from "../onboarding/Onboarding";
import { deviceStatus, NoticeButton } from "../devices/DevicesPage";
import { RunsDesk } from "../devices/RunsDesk";
import { SuccessRate } from "../devices/SuccessRate";
import { OWNER_TEXT, OWNER_TONE } from "../jobs/Cause";
import { PagedRuns } from "../jobs/runs";
import { WeekSummary } from "./WeekSummary";
import s from "./Today.module.css";

const DAY = 86_400_000;
const BAD = new Set(["FAILED", "UNKNOWN"]);

/**
 * What still needs someone, newest first: a run that failed or waits on a check in the last day, unless a later run of
 * the same task on the same account went through since (then it was dealt with). A failure the server says is no
 * one's to fix (排队、维护、体力用完) is only counted, not listed.
 */
export function needsAttention(jobs: Job[], accountId: string): { open: Job[]; quiet: number } {
  const since = Date.now() - DAY;
  const mine = jobs.filter((job) => !accountId || job.accountId === accountId);
  const fine = new Map<string, number>();
  for (const job of mine) if (job.state === "COMPLETED") {
    const key = `${job.accountId}:${job.taskId}`;
    fine.set(key, Math.max(fine.get(key) ?? 0, job.updatedAt));
  }
  const seen = new Set<string>();
  const open: Job[] = []; let quiet = 0;
  for (const job of [...mine].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (!BAD.has(job.state) || job.updatedAt < since) continue;
    const key = `${job.accountId}:${job.taskId}`;
    if ((fine.get(key) ?? 0) > job.updatedAt || seen.has(key)) continue;
    seen.add(key);
    if (job.cause?.owner === "WAIT") quiet++; else open.push(job);
  }
  // The user's to change first, then what the fix loop is on.
  open.sort((a, b) => Number(a.cause?.owner === "FIX") - Number(b.cause?.owner === "FIX"));
  return { open, quiet };
}

/** A device that needs a hand: offline, its queue held, or waiting on something on the phone. */
function deviceTrouble(device: Device, jobs: Job[]): string | null {
  if (!device.online) return null;
  if (device.breaker) return `已暂停接任务：${device.breaker.reason}`;
  const [label, tone] = deviceStatus(device, jobs);
  return tone === "warn" ? label : null;
}

/** Under a device's name: what it runs now and how many wait behind, else its App version; offline, when it was last seen. */
function deviceLine(device: Device, jobs: Job[]): string {
  if (!device.online) return `上次在线 ${shortTime(device.lastSeenAt)}`;
  const running = jobs.find((job) => job.deviceId === device.id && (job.state === "RUNNING" || job.state === "LEASED"));
  const waiting = jobs.filter((job) => job.deviceId === device.id && job.state === "QUEUED").length;
  if (running) return `在跑 ${running.taskName}${running.accountName ? ` · ${running.accountName}` : ""}${waiting ? ` · 后面 ${waiting} 个` : ""}`;
  if (waiting) return `排队 ${waiting} 个`;
  if (device.apps.length === 0) return "还没有支持的游戏";
  return device.appVersion ? `App ${device.appVersion}` : device.apps.map((app) => app.name).join("、");
}

/**
 * 今天 (the home page): what needs a hand first, then what runs now, what comes next, the devices in one line, how
 * today went, and every run below. It follows the account chosen in the top bar.
 */
export function TodayPage() {
  const { data } = useConsole();
  const wide = useWide();
  const accountId = useCurrentAccountId(data.accounts);
  const { open, quiet } = needsAttention(data.jobs, accountId);
  const troubled = data.devices.map((device) => [device, deviceTrouble(device, data.jobs)] as const).filter(([, why]) => why);
  const paused = data.accounts.filter((item) => (!accountId || item.id === accountId) && (item.pausedTasks?.length ?? 0) > 0);
  const upcoming = data.plans
    .filter((plan): plan is Plan & { nextAt: number } => plan.enabled && typeof plan.nextAt === "number" && plan.nextAt >= Date.now() - 60_000 && (!accountId || plan.accountId === accountId))
    .sort((a, b) => a.nextAt - b.nextAt).slice(0, 4);
  const todo = open.length + troubled.length + paused.length;
  const startOfDay = new Date(new Date().toDateString()).getTime();
  const todayJobs = data.jobs.filter((job) => job.createdAt >= startOfDay && (!accountId || job.accountId === accountId));
  const done = todayJobs.filter((job) => job.state === "COMPLETED").length;
  // A failure that a later run of the same task on the same account got past is not a failure any more.
  const failed = todayJobs.filter((job) => BAD.has(job.state) && !todayJobs.some((later) =>
    later.state === "COMPLETED" && later.accountId === job.accountId && later.taskId === job.taskId && later.createdAt >= job.createdAt)).length;
  const nameOf = (id: string) => data.accounts.find((item) => item.id === id)?.name ?? "";

  // Nothing set up yet: only the steps to get going, not a page of empty cards.
  if (data.devices.length === 0 && data.jobs.length === 0) {
    return <><PageHeader title="今天" /><InstallAppCard /></>;
  }
  return (
    <>
      <PageHeader title="今天" aside={wide ? <NoticeButton /> : undefined} />
      {data.devices.length === 0 && <InstallAppCard />}

      <section aria-labelledby="todo" className={s.todo} data-clear={todo === 0 ? "true" : undefined}>
        <div className={s.todoHead}>
          <h2 id="todo">{todo ? `要处理 ${todo} 件` : "没有要处理的"}</h2>
          <span className={ui.tiny}>今天成功 {done}{failed ? ` · 失败 ${failed}` : ""}{quiet ? ` · 跳过 ${quiet}` : ""}</span>
        </div>
        {troubled.map(([device, why]) => (
          <RowLink key={device.id} to={paths.device(device.id)}>
            <span className={s.what}><b>{device.name}</b><span className={s.why}>{why}</span></span>
            <Pill tone="warn">设备</Pill><span className={s.go}>去处理 ›</span>
          </RowLink>
        ))}
        {paused.map((item) => (
          <RowLink key={item.id} to={paths.account(item.id)}>
            <span className={s.what}><b>{item.name}</b><span className={s.why}>{item.pausedTasks!.length} 个任务连续失败后暂停了</span></span>
            <Pill tone="warn">已暂停</Pill><span className={s.go}>去恢复 ›</span>
          </RowLink>
        ))}
        {open.map((job) => (
          <RowLink key={job.id} to={paths.job(job.id)}>
            <span className={s.what}>
              <b>{job.taskName}{!accountId && job.accountName ? <span className={s.who}> · {job.accountName}</span> : null}</b>
              <span className={s.why}>{[job.cause?.label, pageWords(job.detail)].filter(Boolean).join("：") || "设备没有说明原因"}</span>
            </span>
            {job.cause ? <Pill tone={OWNER_TONE[job.cause.owner]}>{job.cause.owner === "FIX" ? "自动巡检在修" : OWNER_TEXT[job.cause.owner]}</Pill> : <Pill tone="bad">失败</Pill>}
            <span className={s.when}>{shortTime(job.updatedAt)}</span>
          </RowLink>
        ))}
      </section>


      <div className={wide ? s.cols : s.stack}>
        <div className={s.stack}>
          <RunningHero />
          <Card flush as="section" aria-labelledby="next">
            <CardHead id="next" title="接下来" aside={<Link to={paths.accounts} className={ui.tiny} style={{ textDecoration: "none" }}>全部计划 ›</Link>} />
            {upcoming.length === 0 ? <Empty>没有开着的计划 · <Link to={paths.accounts}>去排一个</Link></Empty> : upcoming.map((plan) => (
              <RowLink key={plan.id} to={paths.planEdit(plan.accountId, plan.id)}>
                <b className={s.time}>{nextTime(plan.nextAt)}</b>
                <span className={s.what}><b>{plan.name}</b><span className={s.why}>{[!accountId ? nameOf(plan.accountId) : null, plan.tasks.map((t) => t.name).slice(0, 3).join("、")].filter(Boolean).join(" · ")}</span></span>
              </RowLink>
            ))}
          </Card>
        </div>
        <Card flush as="section" aria-labelledby="devs">
          <CardHead id="devs" title="设备" aside={<Link to={wide ? paths.me : `${paths.meAccount}?devices=1`} className={ui.tiny} style={{ textDecoration: "none" }}>管理 ›</Link>} />
          {data.devices.length === 0 ? <Empty>还没有设备</Empty> : data.devices.map((device) => {
            const [label, tone] = deviceStatus(device, data.jobs);
            return (
              <RowLink key={device.id} to={paths.device(device.id)}>
                <span className={s.what}><b>{device.name}</b><span className={s.why}>{deviceLine(device, data.jobs)}</span></span>
                <Pill tone={tone} dot>{label}</Pill>
              </RowLink>
            );
          })}
        </Card>
      </div>

      {accountId && <WeekSummary account={data.accounts.find((item) => item.id === accountId)} />}
      <SuccessRate />
      {wide ? <RunsDesk accountId={accountId} /> : (
        <section aria-labelledby="runs-h" className={s.stack}>
          <h2 id="runs-h" className={s.h2}>全部战报</h2>
          <Card flush>
            <PagedRuns query={{ accountId: accountId || undefined, limit: 20 }} devices={data.devices} columns={["place", "source"]} empty="还没有战报" />
          </Card>
        </section>
      )}
      {!wide && <Muted><Link to={paths.notices}>通知设置 ›</Link></Muted>}
    </>
  );
}


