import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { CauseCount, CauseOwner, JobStats, JobTally } from "../../api/types";
import { OWNER_TEXT } from "../jobs/Cause";
import { Card, TextSelect } from "../../components/ui";
import { useConsole } from "../../state/context";
import s from "./SuccessRate.module.css";

const DAY = 86400000;
/** Below this a task is shown as one to fix first. */
const GOOD = 0.8;
type Span = "7" | "30";

/** Completed out of the runs that actually ran (skipped and never-started ones left out); null when none ran. */
export const successRate = (t: JobTally): number | null => t.completed + t.failed === 0 ? null : t.completed / (t.completed + t.failed);
const percent = (rate: number) => `${Math.round(rate * 100)}%`;

/**
 * 成功率: how the runs of the last days ended, counting only those that ran (a skip is the device's or the plan's
 * doing, not the task's), each job once (a retry stands for the run it retried), then per task, worst first, and the
 * most common reasons. Hidden on a server without the stats.
 */
export function SuccessRate() {
  const { data } = useConsole();
  const [span, setSpan] = useState<Span>("7");
  const [stats, setStats] = useState<JobStats | null>(null);
  const [more, setMore] = useState(false);
  const [allTasks, setAllTasks] = useState(false);
  // Read again when a run ends (the job list changes) or the span does.
  const settled = data.jobs.filter((job) => job.state === "COMPLETED" || job.state === "FAILED").length;
  useEffect(() => {
    let current = true;
    const to = Date.now();
    api<JobStats>(`/api/jobs/stats?from=${to - Number(span) * DAY}&to=${to}`)
      .then((next) => { if (current) setStats(next); }).catch(() => { if (current) setStats(null); });
    return () => { current = false; };
  }, [span, settled]);
  if (!stats) return null;
  const { total } = stats;
  const rate = successRate(total);
  // Nothing ran in the span: no card, rather than a dash and two zeros.
  if (rate === null && total.skipped + total.notRun === 0) return null;
  const notRan = total.skipped + total.notRun;
  const ran = stats.tasks.filter((t) => t.tally.completed + t.tally.failed > 0);
  // Only the tasks that failed some are listed; the ones that never did fold into one line, so the bars that matter stand out.
  const perfect = ran.filter((t) => t.tally.failed === 0);
  const tasks = allTasks ? ran : ran.filter((t) => t.tally.failed > 0);
  return (
    <Card as="section" className={s.card} aria-labelledby="success">
      <div className={s.head}>
        <h2 id="success">成功率</h2>
        <TextSelect label="时间" value={span} onChange={setSpan} options={[["7", "近 7 天"], ["30", "近 30 天"]]} />
      </div>
      <div className={s.head}>
        <b className={`${s.big} ${rate === null ? "" : rate >= GOOD ? s.ok : s.bad}`}>{rate === null ? "—" : percent(rate)}</b>
        <span className={s.sub}>
          成功 {total.completed} · 失败 {total.failed}
          {notRan > 0 && ` · 没执行 ${notRan}（不计）`}
        </span>
      </div>
      {tasks.length > 0 && (
        <div className={s.tasks} role="table" aria-label="各任务成功率">
          {tasks.map((t) => {
            const r = successRate(t.tally) ?? 0;
            return (
              <div key={t.taskId} role="row" className={s.row}>
                <span role="cell" className={s.name}>{t.taskName}</span>
                <span role="cell" className={s.bar} aria-hidden="true"><span className={`${s.fill} ${r < GOOD ? s.fillBad : ""}`} style={{ width: `${Math.max(r * 100, 2)}%` }} /></span>
                <span role="cell" className={s.num}><b className={r < GOOD ? s.bad : s.ok}>{percent(r)}</b> · {t.tally.completed}/{t.tally.completed + t.tally.failed}</span>
              </div>
            );
          })}
        </div>
      )}
      {perfect.length > 0 && (
        <button type="button" className={s.more} aria-expanded={allTasks} onClick={() => setAllTasks(!allTasks)}>
          {allTasks ? "只看有失败的" : `${tasks.length ? "其余 " : ""}${perfect.length} 个任务全部成功`}
        </button>
      )}
      <ByCause causes={stats.causes ?? []} />
      {(stats.failed.length > 0 || stats.skipped.length > 0) && (
        <div>
          <button type="button" className={s.more}
            aria-expanded={more} onClick={() => setMore(!more)}>{more ? "收起原因" : "看常见原因"}</button>
          {more && (
            <div className={s.reasons}>
              {stats.failed.length > 0 && <div><h3>失败</h3><ul>{stats.failed.map((r) => <li key={r.reason}><span>{r.reason}</span><b>{r.count}</b></li>)}</ul></div>}
              {stats.skipped.length > 0 && <div><h3>没执行</h3><ul>{stats.skipped.map((r) => <li key={r.reason}><span>{r.reason}</span><b>{r.count}</b></li>)}</ul></div>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

const OWNERS: CauseOwner[] = ["FIX", "USER", "WAIT"];
/**
 * 按原因: the failed and not-run jobs by kind of cause, under who acts on them, so the ones the user can fix by
 * themselves (settings, line-up, the phone) stand apart from those a script fix handles and those that pass by themselves.
 */
function ByCause({ causes }: { causes: CauseCount[] }) {
  const groups = OWNERS.map((owner) => [owner, causes.filter((c) => c.owner === owner)] as const).filter(([, list]) => list.length > 0);
  if (!groups.length) return null;
  return (
    <div className={s.causes} role="list" aria-label="没成功的按原因">
      {groups.map(([owner, list]) => (
        <div key={owner} role="listitem" className={s[`cause_${owner}`]}>
          <h3>{OWNER_TEXT[owner]} <b>{list.reduce((n, c) => n + c.failed + c.notRun, 0)}</b></h3>
          <ul>{list.map((c) => (
            <li key={c.kind}><span>{c.label}</span>
              <span className={s.causeNum}>{[c.failed ? `失败 ${c.failed}` : "", c.notRun ? `没执行 ${c.notRun}` : ""].filter(Boolean).join(" · ")}</span></li>
          ))}</ul>
        </div>
      ))}
    </div>
  );
}
