import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { AccountValue, GameAccount, JobStats } from "../../api/types";
import { Card } from "../../components/ui";
import { shortTime } from "../../format";
import { useConsole } from "../../state/context";
import s from "./Assets.module.css";

const DAY = 86_400_000;

/** 12345 → 12345, 123456 → 12.3万, 1.2e8 → 1.20亿: as the game writes big counts. */
export function amount(n: number): string {
  if (Math.abs(n) >= 1e8) return `${(n / 1e8).toFixed(2).replace(/\.?0+$/, "")}亿`;
  if (Math.abs(n) >= 1e5) return `${(n / 1e4).toFixed(1).replace(/\.0$/, "")}万`;
  return String(n);
}
const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "±") + amount(Math.abs(n));

function Delta({ from, to, label }: { from?: number | null; to: number; label: string }) {
  if (from == null || from === to) return null;
  return <span className={to > from ? s.up : s.down} title={`${label} ${amount(from)}`}>{signed(to - from)}</span>;
}

/** One account's numbers as tiles: the latest, out of its cap when it has one, and the change since yesterday. */
function Tiles({ values }: { values: AccountValue[] }) {
  return (
    <div className={s.tiles}>
      {values.map((v) => (
        <div key={v.name} className={s.tile} title={`读于 ${shortTime(v.at)}`}>
          <span className={s.name}>{v.name}</span>
          <b className={s.value}>{amount(v.value)}{v.total != null && <span className={s.total}>/{amount(v.total)}</span>}</b>
          <Delta from={v.dayBefore} to={v.value} label="昨天" />
        </div>
      ))}
    </div>
  );
}

/** 资产: the chosen account's numbers, or each account's when all are chosen. Hidden until some task reported one. */
export function AccountAssets({ accountId }: { accountId: string }) {
  const { data } = useConsole();
  const shown = data.accounts.filter((a) => (!accountId || a.id === accountId) && (a.values?.length ?? 0) > 0);
  if (shown.length === 0) return null;
  const latest = Math.max(...shown.flatMap((a) => a.values!.map((v) => v.at)));
  return (
    <Card as="section" className={s.card} aria-labelledby="assets">
      <div className={s.head}><h2 id="assets">资产</h2><span className={s.sub}>{shortTime(latest)} 更新</span></div>
      {shown.map((a) => (
        <div key={a.id} className={s.account}>
          {shown.length > 1 && <h3>{a.name}</h3>}
          <Tiles values={a.values!} />
        </div>
      ))}
    </Card>
  );
}

/**
 * 这一周: what the account's runs of the last 7 days came to (each task's completed runs, the failures) and how its
 * numbers moved since a week before. One account at a time; hidden when nothing ran and nothing was read.
 */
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
  const moved = (account.values ?? []).filter((v) => v.weekBefore != null);
  const tasks = (stats?.tasks ?? []).filter((t) => t.tally.completed + t.tally.failed > 0)
    .sort((a, b) => b.tally.completed - a.tally.completed);
  const total = stats?.total;
  if (moved.length === 0 && tasks.length === 0) return null;
  return (
    <Card as="section" className={s.card} aria-labelledby="week">
      <div className={s.head}>
        <h2 id="week">这一周</h2>
        {total && <span className={s.sub}>成功 {total.completed} · 失败 {total.failed}</span>}
      </div>
      {tasks.length > 0 && (
        <ul className={s.runs} aria-label="各任务">
          {tasks.map((t) => (
            <li key={t.taskId}><span>{t.taskName}</span><span className={s.num}>{t.tally.completed} 次{t.tally.failed ? <span className={s.down}> · 失败 {t.tally.failed}</span> : null}</span></li>
          ))}
        </ul>
      )}
      {moved.length > 0 && (
        <ul className={s.runs} aria-label="资源变化">
          {moved.map((v) => (
            <li key={v.name}><span>{v.name}</span><span className={s.num}>{amount(v.weekBefore!)} → {amount(v.value)} <Delta from={v.weekBefore} to={v.value} label="一周前" /></span></li>
          ))}
        </ul>
      )}
    </Card>
  );
}
