import { api, enc } from "../../api/client";
import type { CauseKind, CauseOwner, Job } from "../../api/types";
import { Pill, TextSelect, ButtonLink } from "../../components/ui";
import { orToast } from "../../components/useAction";
import type { Tone } from "../../format";
import { paths } from "../../router";
import { useConsole } from "../../state/context";
import s from "./Jobs.module.css";

/** What each kind is called, in the order the user picks from. */
export const CAUSE_LABELS: [CauseKind, string][] = [
  ["CONFIG", "配置不对"], ["TEAM", "阵容打不过"], ["RESOURCE", "体力或次数不够"], ["SCRIPT", "脚本问题"],
  ["DEVICE", "设备问题"], ["GAME", "游戏状态"], ["RELEASE", "版本更新中"], ["QUEUE", "排队或暂停"], ["UNKNOWN", "未分类"],
];
/** Who acts on it, as a short tag beside the kind. */
export const OWNER_TEXT: Record<CauseOwner, string> = { USER: "需要你调整", FIX: "需要修复", WAIT: "不用处理" };
export const OWNER_TONE: Record<CauseOwner, Tone> = { USER: "warn", FIX: "bad", WAIT: "" };
const AUTO = "AUTO";

/**
 * 原因: the kind of reason a run stopped for, who acts on it and what to do, with the way there (its settings, the
 * device, the account to resume a paused task). The user can say it was another kind when the guess is wrong.
 */
export function Cause({ job }: { job: Job }) {
  const { data } = useConsole();
  const cause = job.cause;
  if (!cause) return null;
  const device = data.devices.find((item) => item.id === job.deviceId);
  const accountExists = !!job.accountId && data.accounts.some((item) => item.id === job.accountId);
  const planOf = job.planId ? data.plans.find((item) => item.id === job.planId) : undefined;
  const ownInPlan = planOf && job.accountId && planOf.taskConfigs && Object.prototype.hasOwnProperty.call(planOf.taskConfigs, job.taskId)
    ? paths.planTaskConfig(job.accountId, planOf.id, job.taskId) : null;
  const settings = ownInPlan ?? (accountExists ? paths.taskDetail(job.targetId, job.taskId, job.accountId!) : null);
  const links: [string, string][] = [];
  if ((cause.kind === "CONFIG" || cause.kind === "TEAM") && settings) links.push([cause.kind === "TEAM" ? "改御魂预设或层数" : "改任务参数", settings]);
  if (cause.kind === "CONFIG" && accountExists && /账号|昵称|编号|切号/.test(job.detail)) links.push(["看账号", paths.account(job.accountId!)]);
  if (cause.kind === "QUEUE" && cause.owner === "USER" && accountExists) links.push(["去账号页恢复", paths.account(job.accountId!)]);
  if (cause.kind === "DEVICE" && device) links.push(["看设备", paths.device(device.id)]);
  const pick = (kind: string) => orToast(() => api(`/api/jobs/${enc(job.id)}/cause`, { method: "POST", body: { kind: kind === AUTO ? null : kind } }),
    kind === AUTO ? "已改回自动判断" : "已记下原因");
  const options: [string, string][] = [...(cause.byUser ? [[AUTO, "恢复自动判断"] as [string, string]] : []), ...CAUSE_LABELS];
  return (
    <div className={s.cause}>
      <div className={s.causeHead}>
        <Pill tone={OWNER_TONE[cause.owner]}>{cause.label}</Pill>
        <span className={s.causeOwner}>{OWNER_TEXT[cause.owner]}{cause.byUser ? " · 你标的" : ""}</span>
        <span className={s.causeChange}>
          不对？改成
          <TextSelect label="不是这个原因？改成" value={cause.kind as string} options={options} onChange={pick} />
        </span>
      </div>
      <p className={s.causeAdvice}>{cause.advice}</p>
      {links.length > 0 && <div className={s.next}>{links.map(([text, to]) => <ButtonLink key={to} small to={to}>{text}</ButtonLink>)}</div>}
    </div>
  );
}
