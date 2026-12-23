import { useRef, useState, type ReactNode } from "react";
import type { Device, Game, GameAccount, Job, PresetPlan } from "../../api/types";
import { Button, Card, join, LiveSwitch, Pill, ui } from "../../components/ui";
import { ACTIVE, clockText, cycleText, isComputer, jobStatus, pageWords, platformName } from "../../format";
import { Link, paths } from "../../router";
import { useConsole } from "../../state/context";
import type { ConsoleData } from "../../state/console";
import { AddByHand, bindAccount, placeName, placesOf } from "../accounts/AddByHand";
import { ReportDeviceLoginAction, readsLogin } from "../accounts/GameAccountsPage";
import { planEntries, switchPlan } from "../accounts/Plans";
import { useAction } from "../../components/useAction";
import { useRunNow, Note } from "../jobs/runs";
import { usePro } from "../../components/Pro";
import { useDownloads, type Platform } from "./downloads";
import s from "./StartGuide.module.css";

/** Kept in this browser: the guide was closed by hand. */
const HIDDEN = "hgb.start.hidden";
const readHidden = () => { try { return localStorage.getItem(HIDDEN) === "1"; } catch { return false; } };

type StepId = "device" | "game" | "account" | "run" | "plan";
const TITLES: Record<StepId, string> = { device: "装护肝宝并登录", game: "连上游戏", account: "添加游戏账号", run: "试跑一个任务", plan: "开一个每天自动跑的计划" };
const ORDER: StepId[] = ["device", "game", "account", "run", "plan"];

/**
 * Which steps are behind this user, read from what is there and not from clicks, so it is right on every device and
 * after a reload. Someone with plans needs no first run any more.
 */
export function startProgress(data: ConsoleData): { done: Set<StepId>; now: StepId | null } {
  const apps = data.devices.flatMap((device) => device.apps);
  const signedIn = apps.some((app) => app.accountId && data.accounts.some((account) => account.id === app.accountId));
  const ran = data.jobs.some((job) => job.state === "COMPLETED") || data.plans.some((plan) => plan.last?.state === "COMPLETED");
  const facts: Record<StepId, boolean> = {
    device: data.devices.length > 0,
    game: apps.length > 0,
    account: data.accounts.length > 0 && (signedIn || ran),
    run: ran || data.plans.length > 0,
    plan: data.plans.length > 0,
  };
  const done = new Set(ORDER.filter((id) => facts[id]));
  return { done, now: ORDER.find((id) => !done.has(id)) ?? null };
}

/**
 * 上手: the five steps from an empty account to a plan that runs by itself, the current one open with what it needs right
 * here. Gone once all are done (it stays with 「完成」 on the visit that finished them). [until] keeps a page's guide to
 * the steps that page cannot do without: 计划 and 任务 show it only while there is no device or account.
 */
export function StartGuide({ until }: { until?: StepId }) {
  const { data } = useConsole();
  const [hidden, setHidden] = useState(readHidden);
  const { done, now } = startProgress(data);
  const seen = useRef(false);
  if (now) seen.current = true;
  const reached = until && now ? ORDER.indexOf(now) >= ORDER.indexOf(until) : false;
  // Closed by hand it still comes back when no account is left: the pages have nothing else to show then.
  if ((!now && !seen.current) || (!now && until) || reached || (hidden && data.accounts.length > 0)) return null;
  const close = () => { try { localStorage.setItem(HIDDEN, "1"); } catch { /* this tab only */ } setHidden(true); };
  const game = data.games.find((item) => item.id === data.devices.flatMap((device) => device.apps)[0]?.gameId) ?? data.games[0];
  return (
    <Card as="section" flush className={s.guide} aria-label="上手">
      <div className={s.head}>
        <h2>{now ? "上手" : "都好了，到点自动跑"}</h2>
        <span className={ui.tiny}>{done.size} / {ORDER.length}</span>
        {now && <span className={s.bar} aria-hidden="true"><i style={{ width: `${done.size / ORDER.length * 100}%` }} /></span>}
        {(!now || done.has("account")) && <Button small variant={now ? "link" : "primary"} onClick={close}>{now ? "不用了" : "完成"}</Button>}
      </div>
      <ol className={s.steps}>
        {ORDER.map((id, i) => {
          const state = done.has(id) ? "done" : id === now ? "now" : "later";
          // The plans stay open on the visit that finished them, so a second one can be switched on.
          const open = id === now || (!now && id === "plan");
          return (
            <li key={id} data-state={state} aria-current={id === now ? "step" : undefined}>
              <span className={s.mark} aria-hidden="true">{state === "done" ? "✓" : i + 1}</span>
              <div className={s.step}>
                <span className={s.title}>{TITLES[id]}{state === "done" && <span className="visually-hidden">（已完成）</span>}{state === "done" && <DoneNote id={id} data={data} />}</span>
                {open && <div className={s.body}>
                  {!game && id !== "device" && id !== "game" && <Waiting>设备正在同步任务</Waiting>}
                  {id === "device" && <DeviceStep />}
                  {id === "game" && <GameStep devices={data.devices} />}
                  {id === "account" && game && <AccountStep game={game} />}
                  {id === "run" && game && <RunStep game={game} />}
                  {id === "plan" && game && <PlanStep game={game} />}
                </div>}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function DoneNote({ id, data }: { id: StepId; data: ConsoleData }) {
  const text = id === "device" ? data.devices.map((device) => device.name).join("、") : id === "account" ? data.accounts.map((account) => account.name).join("、") : "";
  return text ? <span className={join(ui.tiny, s.doneNote)}>{text}</span> : null;
}

const PLATFORMS: [Platform, string, string][] = [["windows", "Windows 电脑", "配 MuMu 模拟器，可多开"], ["macos", "Mac 电脑", "M 系列芯片，配 MuMu 模拟器"], ["android", "安卓手机", "安卓 11 以上"]];
function DeviceStep() {
  const { account } = useConsole();
  const downloads = useDownloads();
  const who = account.email ?? (account.githubLogin ? `GitHub @${account.githubLogin}` : "");
  return (
    <>
      <div className={s.choices}>
        {PLATFORMS.filter(([platform]) => platform !== "macos" || downloads.macos.version).map(([platform, name, needs]) => {
          const { href, version, mirror } = downloads[platform];
          return (
            <div key={platform} className={s.choice}>
              <b>{name}</b><span className={ui.tiny}>{needs}</span>
              <span className={s.line}>
                <a className={join(ui.button, ui.small, ui.primary)} href={href}>下载{version ? ` ${version}` : ""}</a>
                {mirror && <a className={ui.link} href={mirror}>镜像下载</a>}
              </span>
            </div>
          );
        })}
      </div>
      <Waiting>用 <b>{who}</b> 登录，连上后这里自动进下一步</Waiting>
    </>
  );
}

function GameStep({ devices }: { devices: Device[] }) {
  const online = devices.filter((device) => device.online);
  if (online.length === 0) return <Offline devices={devices} />;
  return (
    <>
      {online.map((device) => {
        const computer = isComputer(device.platform);
        return (
          <div key={device.id}>
            <span className={ui.tiny}>{device.name} · {platformName(device.platform)}</span>
            <ol className={s.how}>
              {computer ? <><li>打开 MuMu，进阴阳师登录好</li><li>在护肝宝点「设备 › 添加」，勾上这台模拟器</li></>
                : <><li>装好阴阳师并登录</li><li>回到护肝宝，按提示开无障碍</li></>}
            </ol>
          </div>
        );
      })}
      <Waiting>等设备报上游戏</Waiting>
    </>
  );
}

function AccountStep({ game }: { game: Game }) {
  const { data } = useConsole();
  const [byHand, setByHand] = useState(false);
  const { busy, message, run } = useAction();
  const free = placesOf(data.devices, game.id, true);
  const waiting = data.accounts.find((account) => account.gameId === game.id);
  // Added elsewhere but on no device yet: only the tie is missing.
  if (waiting) return (
    <>
      <span>「{waiting.name}」登录在哪？</span>
      {free.length === 0 ? <Offline devices={data.devices} /> : <span className={s.line}>
        {free.map((place) => <Button key={`${place.device.id}:${place.app.key}`} small disabled={busy} onClick={() => void run(async () => { await bindAccount(place, waiting.id); })}>{placeName(place)}</Button>)}
      </span>}
      {message && <span role="status" className={s.bad}>{message.text}</span>}
    </>
  );
  const reads = data.devices.some((device) => device.online && readsLogin(device));
  if (reads && !byHand) return (
    <>
      <span>在设备上进一次{game.name}，会自动认出账号</span>
      <span className={s.line}><ReportDeviceLoginAction gameId={game.id} label="现在读取" primary /><Button variant="link" onClick={() => setByHand(true)}>手动添加</Button></span>
    </>
  );
  return <AddByHand gameId={game.id} />;
}

/** The task a first run tries: the light daily round, else the first task of the first preset. */
const FIRST_TASK = "daily-tour";
function RunStep({ game }: { game: Game }) {
  const { data } = useConsole();
  const { notes, busy, run } = useRunNow();
  const place = placesOf(data.devices, game.id).filter(({ app }) => data.accounts.some((account) => account.id === app.accountId)).sort((a, b) => Number(b.device.online) - Number(a.device.online))[0];
  const account: GameAccount | undefined = data.accounts.find((item) => item.id === place?.app.accountId);
  const first = game.presetPlans?.[0]?.tasks[0]?.taskId;
  const task = game.tasks.find((item) => item.taskId === FIRST_TASK) ?? game.tasks.find((item) => item.taskId === first) ?? game.tasks[0];
  if (!place || !account || !task) return <Offline devices={data.devices} />;
  const last: Job | undefined = data.jobs.find((job) => job.accountId === account.id);
  if (last && ACTIVE.has(last.state)) {
    const [label, tone] = jobStatus(last, data.devices);
    return (
      <>
        <span className={s.line}><b>{last.taskName}</b><Pill tone={tone} live>{label}</Pill><Link to={paths.job(last.id)}>看进度 ›</Link></span>
        {last.waitReason && <span className={ui.tiny}>{last.waitReason}</span>}
      </>
    );
  }
  if (!place.device.online) return <Offline devices={[place.device]} />;
  const failed = last && last.state !== "COMPLETED" ? last : null;
  const start = () => void run(task, account.id, { deviceId: place.device.id, appKey: place.app.key });
  return (
    <>
      {failed && <span><span className={s.bad}>{failed.taskName}没跑完</span>{failed.detail ? `：${pageWords(failed.detail)}` : ""} <Link to={paths.job(failed.id)}>看经过 ›</Link></span>}
      {!failed && <span>先把{game.name}停在庭院，跑的时候别碰{isComputer(place.device.platform) ? "模拟器" : "手机"}</span>}
      <span className={s.line}>
        <Button small variant="primary" disabled={busy !== null} onClick={start}>{busy ? "提交中…" : failed ? "再跑一次" : `跑「${task.name}」`}</Button>
        <Link to={paths.tasks}>换个任务</Link>
      </span>
      <Note note={notes[task.taskId]} />
    </>
  );
}

/** Presets worth starting with, in this order; a game without them offers its first ones that run every day. */
const FIRST_PRESETS = ["morning-routine", "evening-demon-daily"];
function firstPresets(game: Game): PresetPlan[] {
  const all = game.presetPlans ?? [];
  const named = FIRST_PRESETS.map((id) => all.find((preset) => preset.id === id)).filter((preset): preset is PresetPlan => !!preset);
  return named.length ? named : all.filter((preset) => preset.days.length === 7).slice(0, 2);
}
function PlanStep({ game }: { game: Game }) {
  const { data } = useConsole();
  const pro = usePro();
  const account = data.accounts.find((item) => item.gameId === game.id);
  if (!account) return null;
  const entries = planEntries(account, game, data.plans);
  const full = pro.full("maxPlans", data.plans.length);
  return (
    <>
      <div className={s.plans}>
        {firstPresets(game).map((preset) => {
          const entry = entries.find((item) => item.preset?.id === preset.id);
          if (!entry) return null;
          const source = entry.plan ?? preset;
          return (
            <div key={preset.id} className={s.plan}>
              <b className={ui.num}>{clockText(source.minuteOfDay)}</b>
              <span className={s.planText}><span>{source.name}</span><span className={ui.tiny}>{cycleText(source.days)} · {source.tasks.map((task) => task.name).join("、")}</span></span>
              <LiveSwitch label={`启用${source.name}`} checked={entry.plan?.enabled ?? false} disabled={full && !entry.plan} save={(on) => switchPlan(account, entry, on)} />
            </div>
          );
        })}
      </div>
      <span className={s.line}><Link to={paths.accounts}>全部预设 ›</Link></span>
    </>
  );
}

function Offline({ devices }: { devices: Device[] }) {
  return <span>「{devices.map((device) => device.name).join("、")}」离线，打开护肝宝就会连上</span>;
}
function Waiting({ children }: { children: ReactNode }) {
  return <span className={s.waiting}><i aria-hidden="true" /><span>{children}</span></span>;
}
