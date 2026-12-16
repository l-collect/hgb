import { useEffect, useState, type ReactNode } from "react";
import type { Account } from "../api/types";
import { Button, ButtonLink, Card, Empty, Loading, Message, ui } from "../components/ui";
import { ConfirmHost } from "../components/Confirm";
import { ToastHost } from "../components/Toast";
import { MergeCard } from "./me/AccountActions";
import { match, navigate, paths, usePath } from "../router";
import { sitePath } from "../api/client";
import { Shell, type Section } from "../shell/Shell";
import { useConsoleStream } from "../state/console";
import { ConsoleContext } from "../state/context";
import { AccountDetailPage } from "./accounts/AccountDetailPage";
import { GameAccountsPage } from "./accounts/GameAccountsPage";
import { PlanDetailPage, PlanTaskConfigPage } from "./accounts/Plans";
import { AppPage } from "./devices/AppPage";
import { DevicePage } from "./devices/DevicePage";
import { TodayPage } from "./today/TodayPage";
import { JobPage } from "./jobs/JobPage";
import { LibraryPage, TaskDetailPage, TaskStepDetailPage } from "./library/LibraryPage";
import { MeAccountPage, MePage } from "./me/MePage";
import { NoticesPage } from "./notices/NoticesPage";
import { DevWorkbench } from "./dev/DevWorkbench";
import { TasksDesk } from "./library/TasksDesk";
import { MeDesk } from "./me/MeDesk";
import { useWide } from "../shell/useWidth";

export function ConsolePage({ account, admin, signedOut }: { account: Account; admin: boolean; signedOut: () => void }) {
  const [me, setMe] = useState(account);
  // A tier change pushed by the server (redeemed in the App, set by an admin) clears or sets the locks here too.
  const { data, connection, loaded, retry } = useConsoleStream(signedOut, setMe);
  useEffect(() => { setMe(account); }, [account]);
  // The first connection taking more than about five seconds: say so and offer 重试, instead of 读取中… for ever.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (loaded) return;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [loaded, slow]);
  const path = usePath();
  const wide = useWide();
  // 设备与战报 became 今天: an old link or bookmark lands there, with its filters.
  useEffect(() => { if (path === "/devices") navigate(paths.today + location.search, { replace: true }); }, [path]);
  const [section, page, full] = (wide && deskRoute(path)) || [...route(path), false] as const;
  const [linkFailed] = useState(() => {
    const failed = new URLSearchParams(location.search).get("error") === "github";
    if (failed) history.replaceState(null, "", location.pathname);
    return failed;
  });
  // A GitHub binding that found another account comes back with ?merge= (and ?next=, the page it started from).
  const [merge, setMerge] = useState(() => {
    const query = new URLSearchParams(location.search);
    const token = query.get("merge");
    if (token) history.replaceState(null, "", location.pathname);
    const next = query.get("next");
    return token ? { token, next: sitePath(next) ? next : null } : null;
  });
  return (
    <ConsoleContext.Provider value={{ data, account: me, setAccount: setMe, signedOut }}>
      <Shell section={section} connection={connection} full={full} admin={admin} stale={loaded && connection === "lost"}>
        {loaded && connection === "lost" && (
          <p className={ui.lostBanner} role="status">已断开，数据可能不是最新 · 重连中…<Button variant="link" onClick={retry}>立即重连</Button></p>
        )}
        {linkFailed && <Message text="GitHub 绑定失败，请重试" />}
        {merge && <MergeCard token={merge.token} settled={(merged) => {
          const { next } = merge; setMerge(null);
          // Merged: load again, on the page the binding started from.
          if (merged) { if (next) location.assign(next); else location.reload(); } else if (next) navigate(next, { replace: true });
        }} />}
        {loaded ? page : slow ? (
          <Card className={ui.errorCard} role="alert"><span>连不上服务器</span><Button small onClick={() => { setSlow(false); retry(); }}>重试</Button></Card>
        ) : <Loading />}
      </Shell>
      <ConfirmHost />
      <ToastHost />
    </ConsoleContext.Provider>
  );
}

/**
 * On a wide window (≥1024) some addresses open the side-by-side layouts of the design instead of one page at a time:
 * a task opens beside the task list. The third value lets the page use the whole width.
 */
function deskRoute(path: string): readonly [Section, ReactNode, boolean] | null {
  let p: Record<string, string> | null;
  if (path === paths.tasks || path === "/library") return ["tasks", <TasksDesk />, true];
  if ((p = match("/tasks/:gameId/:taskId", path))) return ["tasks", <TasksDesk gameId={p.gameId} taskId={p.taskId} />, true];
  // A plan opens in a drawer over 账号与计划, and its task settings push into the same drawer.
  if (path === paths.accounts) return ["plans", <GameAccountsPage />, true];
  const plan = (accountId: string, editor: ReactNode) => ["plans", <GameAccountsPage accountId={accountId} drawer={editor} />, true] as const;
  if ((p = match("/accounts/:id/plans/new", path))) return plan(p.id, <PlanDetailPage key={`${p.id}:new`} accountId={p.id} drawer />);
  if ((p = match("/accounts/:id/presets/:presetId", path))) return plan(p.id, <PlanDetailPage key={`${p.id}:preset:${p.presetId}`} accountId={p.id} presetId={p.presetId} drawer />);
  if ((p = match("/accounts/:id/plans/:planId/tasks/:taskId", path))) {
    return plan(p.id, <PlanTaskConfigPage key={`${p.id}:${p.planId}:${p.taskId}`} accountId={p.id} planId={p.planId} taskId={p.taskId} drawer />);
  }
  if ((p = match("/accounts/:id/plans/:planId", path))) return plan(p.id, <PlanDetailPage key={`${p.id}:${p.planId}`} accountId={p.id} planId={p.planId} drawer />);
  // 今天: what needs a hand, what runs and comes next, and the runs table with its detail beside it.
  if (path === paths.today) return ["today", <TodayPage />, true];
  // 我的 and 会员与账号 are groups of one settings page, at the full width the other sections use (so the top bar
  // stays put when switching to it, and no side of the window is left empty).
  if (path === paths.me || path === paths.meAccount) return ["me", <MeDesk />, true];
  return null;
}

function route(path: string): [Section, ReactNode] {
  let p: Record<string, string> | null;
  if (path === paths.tasks || path === "/library") return ["tasks", <LibraryPage />];
  if ((p = match("/tasks/:gameId/:taskId", path))) return ["tasks", <TaskDetailPage key={`${p.gameId}:${p.taskId}`} gameId={p.gameId} taskId={p.taskId} />];
  if ((p = match("/tasks/:gameId/:taskId/steps/:stepId", path))) return ["tasks", <TaskStepDetailPage key={`${p.gameId}:${p.taskId}:${p.stepId}`} gameId={p.gameId} taskId={p.taskId} stepId={p.stepId} />];
  if (path === paths.today) return ["today", <TodayPage />];
  if ((p = match("/devices/:id", path))) return ["today", <DevicePage key={p.id} id={p.id} />];
  if ((p = match("/devices/:id/apps/:key", path))) return ["today", <AppPage key={p.id + p.key} deviceId={p.id} appKey={p.key} />];
  if (path === paths.accounts) return ["plans", <GameAccountsPage />];
  if ((p = match("/accounts/:id", path))) return ["plans", <AccountDetailPage key={p.id} id={p.id} tab="settings" />];
  if ((p = match("/accounts/:id/plans/new", path))) return ["plans", <PlanDetailPage key={`${p.id}:new`} accountId={p.id} />];
  if ((p = match("/accounts/:id/plans/:planId", path))) return ["plans", <PlanDetailPage key={`${p.id}:${p.planId}`} accountId={p.id} planId={p.planId} />];
  if ((p = match("/accounts/:id/presets/:presetId", path))) return ["plans", <PlanDetailPage key={`${p.id}:preset:${p.presetId}`} accountId={p.id} presetId={p.presetId} />];
  if ((p = match("/accounts/:id/plans/:planId/tasks/:taskId", path))) {
    return ["plans", <PlanTaskConfigPage key={`${p.id}:${p.planId}:${p.taskId}`} accountId={p.id} planId={p.planId} taskId={p.taskId} />];
  }
  if ((p = match("/accounts/:id/plans", path))) return ["plans", <AccountDetailPage key={p.id} id={p.id} tab="plans" />];
  if ((p = match("/accounts/:id/runs", path))) return ["plans", <AccountDetailPage key={p.id} id={p.id} tab="runs" />];
  if ((p = match("/jobs/:id", path))) return ["today", <JobPage key={p.id} id={p.id} />];
  if (path === paths.notices) return ["me", <NoticesPage />];
  if (path === paths.me) return ["me", <MePage />];
  if (path === paths.meAccount) return ["me", <MeAccountPage />];
  if (path === paths.dev || path.startsWith(`${paths.dev}/`)) return ["dev", <DevWorkbench />];
  return ["today", <NotFound text="没有这个页面" back={paths.today} backText="回到今天" />];
}

export function NotFound({ text, back = paths.devices, backText = "返回" }: { text: string; back?: string; backText?: string }) {
  return <Card><Empty>{text}</Empty><div className={ui.center}><ButtonLink to={back}>{backText}</ButtonLink></div></Card>;
}
