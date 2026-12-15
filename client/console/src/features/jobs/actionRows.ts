import type { JobEvent } from "../../api/types";

/**
 * How one line of a step's log reads in 步骤明细:
 * - ok: done or checked (green);
 * - quiet: a look that ran out and the script simply went on (a 最多 N秒 that let it pass, a navigation's first look):
 *   the way a script is written, not a problem (grey);
 * - warn: something that cost the run time or may need a fix: the look that set off a recovery, the recovery itself,
 *   and every refusal that is not a plain timeout (yellow);
 * - fact: a step's own line (start, result).
 */
export type Tone = "ok" | "quiet" | "warn" | "fact";
export type Row =
  | { kind: "event"; event: JobEvent; tone: Tone }
  /** A run of generic closers or navigation fallbacks tried one after another, as one line until opened. */
  | { kind: "probes"; events: JobEvent[]; tone: Tone; tried: number; ms: number };

const MISS = /^(UNAVAILABLE|INTERRUPTED)/;
/** A closer or a navigation fallback tried while the screen could not be told. */
const PROBE = /~(close|fb)~/;
/** The engine's own recovery: skipping an animation, starting the closers, restarting the game or the step. */
const RECOVERY = /~(animation|recover|restart)$/;
/** Refusals that only say a look ran out (or the screen moved before a tap): a script's 最多 N秒 goes on after them. */
const TIMEOUT = /^UNAVAILABLE：(等待 \d+ms 后仍未确认任何声明的页面状态|画面持续变化（连续 \d+ 帧），\d+ms 内未确认任何声明的页面状态|输入前画面已变化|输入前选中的目标已明显移动)/;

const isMiss = (event: JobEvent) => event.kind === "action" && MISS.test(event.detail);
const isProbe = (event: JobEvent) => event.kind === "action" && PROBE.test(event.action);
export const isRecovery = (event: JobEvent) => event.kind === "action" && RECOVERY.test(event.action);

/** The closer or fallback a probe line belongs to: `L8~close~fb-skip.L2w` is fb-skip, `L2~fb~blank-upper.tap` blank-upper. */
const probeName = (action: string) => /~(?:close|fb)~([^.~]+)/.exec(action)?.[1] ?? action;

export function actionRows(events: JobEvent[]): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (isProbe(event)) {
      const run: JobEvent[] = [];
      while (i < events.length && isProbe(events[i])) run.push(events[i++]);
      i--;
      const tone: Tone = run.some(isMiss) ? "warn" : "ok";
      if (run.length === 1) { rows.push({ kind: "event", event: run[0], tone }); continue; }
      rows.push({ kind: "probes", events: run, tone, tried: new Set(run.map((e) => probeName(e.action))).size,
        ms: run.reduce((sum, e) => sum + (e.elapsedMs || 0), 0) });
      continue;
    }
    if (event.kind !== "action") { rows.push({ kind: "event", event, tone: "fact" }); continue; }
    if (isRecovery(event)) { rows.push({ kind: "event", event, tone: "warn" }); continue; }
    if (!isMiss(event)) { rows.push({ kind: "event", event, tone: "ok" }); continue; }
    // A miss is the start of trouble when the next action is a recovery or a closer; otherwise a timeout let the script on.
    // The engine may look again at the same line first (a guarded wait's second look), so read on through the same
    // line's misses until it passes, the script moves on, or a recovery starts.
    const base = event.action.split("~")[0];
    let recovered = false;
    for (const e of events.slice(i + 1)) {
      if (e.kind !== "action") continue;
      if (isRecovery(e) || isProbe(e)) { recovered = true; break; }
      if (e.action !== base || !isMiss(e)) break;
    }
    rows.push({ kind: "event", event, tone: !recovered && TIMEOUT.test(event.detail) ? "quiet" : "warn" });
  }
  return rows;
}

/** Long refusals made short: `等待 5000ms 后仍未确认任何声明的页面状态（ok：缺「探索」（读到3处文字）；interruption:…）` → `5 秒没认出页面（缺「探索」）`. */
export function shortReason(reason: string): string {
  let head: string;
  let rest: string | undefined;
  let m = /^等待 (\d+)ms 后仍未确认任何声明的页面状态(?:（([\s\S]*))?$/.exec(reason);
  if (m) { head = `${secs(m[1])} 秒没认出页面`; rest = m[2]; }
  else if ((m = /^画面持续变化（连续 (\d+) 帧），(\d+)ms 内未确认任何声明的页面状态(?:（([\s\S]*))?$/.exec(reason))) {
    head = `画面一直在动，${secs(m[2])} 秒没认出页面`; rest = m[3];
  } else return reason;
  if (!rest) return head;
  // The device cuts a long reason short, so the last part may have lost its end; popups (interruption:…) are checked
  // on every look and say nothing about this one.
  const parts = splitTop(rest.replace(/）$/, "")).filter((part) => part.trim() && !part.startsWith("interruption:") && !"interruption:".startsWith(part))
    .map((part) => part.replace(/（读到\d+处文字）/g, "").replace(/^ok：/, ""));
  return parts.length ? `${head}（${parts.join("；")}）` : head;
}
const secs = (ms: string) => { const s = Number(ms) / 1000; return Number.isInteger(s) ? String(s) : s.toFixed(1); };
/** Splits on ；outside brackets. */
function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "（") depth++;
    else if (c === "）") depth = Math.max(0, depth - 1);
    else if (c === "；" && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out;
}
