import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { Channel, ChannelKind, Device, EventRule, Job } from "../../api/types";
import { ButtonLink } from "../../components/ui";
import { deviceWaiting, jobStatus, STATE_TONES, type Tone } from "../../format";
import { paths } from "../../router";
import { useConsole } from "../../state/context";

/*
 * What 设备与战报 used to hold now lives on 今天 (features/today): the devices' state, the runs and how the day went.
 * Kept here: the 通知 entry and a device's state as one pill, which 今天 and the device pages use.
 */
const CHANNEL_NAMES: Record<ChannelKind, string> = { DINGTALK: "钉钉", WECOM: "企业微信", BARK: "Bark", EMAIL: "邮件", WEBHOOK: "Webhook", LOCAL: "本机" };

/** The channels in use and how many rules are on, as 邮件 · 本机 · N 条规则; null until read. */
function useNoticeSummary(): string | null {
  const { data } = useConsole();
  const [summary, setSummary] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    Promise.all([api<Channel[]>("/api/notifications/channels"), api<EventRule[]>("/api/notifications/rules")]).then(([channels, rules]) => {
      if (!current) return;
      const kinds = [...new Set(channels.filter((c) => c.enabled).map((c) => CHANNEL_NAMES[c.kind] ?? c.kind))];
      const on = rules.filter((r) => r.enabled).length;
      setSummary([...kinds, `${on} 条规则`].join(" · "));
    }).catch(() => { if (current) setSummary(null); });
    return () => { current = false; };
  }, [data.noticeVersion]);
  return summary;
}
/** 通知 at the top right of a wide page. */
export function NoticeButton() {
  const summary = useNoticeSummary();
  const rules = summary?.split(" · ").pop();
  return <ButtonLink small to={paths.notices}>{rules ? `通知 · ${rules}` : "通知"}</ButtonLink>;
}
/**
 * A device as a pill: with one run going, that run read as everywhere else (jobStatus: 卡住 · 等无障碍, 已暂停 …); held on
 * the phone with none going, what it waits for; then how many apps run, or 空闲.
 */
export function deviceStatus(device: Device, jobs: Job[]): [string, Tone, number] {
  const running = device.apps.filter((app) => app.phase === "RUNNING" || jobs.some((job) => job.deviceId === device.id && job.appKey === app.key && job.state === "RUNNING")).length;
  if (!device.online) return ["离线", STATE_TONES.offline, 0];
  const going = jobs.filter((job) => job.deviceId === device.id && (job.state === "RUNNING" || job.state === "LEASED"));
  if (going.length === 1) return [...jobStatus(going[0], [device]), Math.max(running, 1)];
  if (device.breaker) return ["已暂停接任务", STATE_TONES.stuck, running];
  // Held on the phone (无障碍断开, 锁屏 …): say so instead of 运行中.
  const waiting = deviceWaiting(device);
  if (waiting) return [running ? `卡住 · ${waiting.text}` : waiting.text, STATE_TONES.stuck, running];
  if (running > 1) return [`${running} 个应用运行中`, STATE_TONES.running, running];
  if (running === 1 || device.phase === "RUNNING") return ["运行中", STATE_TONES.running, Math.max(running, 1)];
  return ["空闲", STATE_TONES.idle, 0];
}
