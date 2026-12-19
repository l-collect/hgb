import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { GameAccount, JobStats } from "../../api/types";
import { Card } from "../../components/ui";
import { useConsole } from "../../state/context";
import s from "./WeekSummary.module.css";

const DAY = 86_400_000;

/** 这一周: what the account's runs of the last 7 days came to, each task's completed runs and the failures. Hidden when nothing ran. */
export function WeekSummary({ account }: { account: GameAccount | undefined }) {
  const { data } = useConsole();
  const [stats, setStats] = useState<JobStats | null>(null);
  const settled = data.jobs.filter((job) => job.accountId === account?.id && (job.state === "COMPLETED" || job.state === "FAILED")).length;
  useEffect(() => {
    if (!account) return;
    let current = true;
    const to = Date.now();
    api<JobStats>(`/api/jobs/stats?from=${to - 7 * DAY}&to=${to}&accountId=${encodeURIComponent(account.id)}`)
      .then((next) => { if (current) setStats(next); }).catch(() => { if (current) setStats(null); });
    return () => { current = false; };
  }, [account?.id, settled]);
  if (!account) return null;
  const tasks = (stats?.tasks ?? []).filter((t) => t.tally.completed + t.tally.failed > 0)
    .sort((a, b) => b.tally.completed - a.tally.completed);
  const total = stats?.total;
  if (tasks.length === 0) return null;
  return (
    <Card as="section" className={s.card} aria-labelledby="week">
      <div className={s.head}>
        <h2 id="week">这一周</h2>
        {total && <span className={s.sub}>成功 {total.completed} · 失败 {total.failed}</span>}
      </div>
      <ul className={s.runs} aria-label="各任务">
        {tasks.map((t) => (
          <li key={t.taskId}><span>{t.taskName}</span><span className={s.num}>{t.tally.completed} 次{t.tally.failed ? <span className={s.down}> · 失败 {t.tally.failed}</span> : null}</span></li>
        ))}
      </ul>
    </Card>
  );
}
