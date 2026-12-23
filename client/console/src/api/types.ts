// Mirrors core/protocol CloudProtocol.kt: what the console reads from and sends to the server.

/** How this server lets people sign in; email needs a mail service. */
export interface AuthOptions { email: boolean; github: boolean }
export type SubscriptionTier = "FREE" | "PRO";
export interface SubscriptionQuota {
  maxDevices: number;
  maxGameAccounts: number;
  maxPlans: number;
  allowCoopTeam: boolean;
  allowAutoAccountSwitch: boolean;
  allowExternalChannels: boolean;
}
export interface Account {
  userId: string;
  email: string | null;
  hasPassword: boolean;
  githubLogin: string | null;
  timeZone: string;
  tier?: SubscriptionTier;
  proExpiresAt?: number | null;
  quota?: SubscriptionQuota;
}
/** Another account the signed-in user proved is theirs; merging it moves its data here. */
export interface MergeSummary { email: string | null; githubLogin: string | null; devices: number; gameAccounts: number; plans: number }
export interface MergeOffer { token: string; other: MergeSummary }
export interface EmailBindResult { account?: Account | null; merge?: MergeOffer | null }
export interface CloudTask { targetId: string; taskId: string; name: string }
/** The account the app last read on screen. */
export interface ObservedAccount { uid: string; nickname: string; at: number }
/** What the phone is waiting for before its next step; cleared once it is there. [text] is short (「等无障碍」). */
export type WaitCode = "accessibility" | "unlock" | "game" | "capture" | "other";
export interface AppWaiting { code: WaitCode | string; text: string; since: number }
export interface App {
  key: string; gameId: string; name: string; phase: string; currentTask: string | null; queued: number;
  accountId: string | null; defaultAccountId: string | null; switchable: boolean; observed?: ObservedAccount | null;
  /** The numbers (uid) of the accounts whose login this device keeps itself; absent from Apps that keep none. */
  savedLogins?: string[] | null;
  waiting?: AppWaiting | null;
}
export interface Device {
  id: string; name: string; platform: string; online: boolean; lastSeenAt: number | null; phase: string | null;
  currentTask: string | null; queued: number; tasks: CloudTask[]; apps: App[]; concurrency: number;
  /** The App version it reported since the server started; "" until then. */
  appVersion?: string;
  /** Root as the phone last found it; null (or missing) from an App too old to report it, which shows nothing. */
  root?: DeviceRoot | null;
  /** Set while the server holds this device's queue: one cause failed several tasks on it. Cleared with DELETE /api/devices/{id}/breaker. */
  breaker?: DeviceBreaker | null;
}
export interface DeviceBreaker { reason: string; at: number }
/**
 * none: no su; denied: su there but refused or timed out; ready: su gives uid 0. [manager] names the Root tool when the
 * phone knows it (Magisk, KernelSU …); [emulator] when it runs in one.
 */
export interface DeviceRoot { state: "none" | "denied" | "ready"; manager?: string | null; emulator?: boolean }
export type JobState = "WAITING" | "QUEUED" | "LEASED" | "RUNNING" | "COMPLETED" | "FAILED" | "UNKNOWN" | "CANCELLED" | "SKIPPED";
export interface Job {
  id: string; deviceId: string | null; deviceName: string | null; targetId: string; taskId: string; taskName: string;
  state: JobState; detail: string; cancelRequested: boolean; createdAt: number; updatedAt: number;
  accountId: string | null; accountName: string | null; appKey: string | null; planId: string | null; planName: string | null;
  latestStartAt: number | null; pauseRequested: boolean; coopGroupId?: string | null;
  /** While WAITING or QUEUED: what holds it, in a few words (「设备离线」「切号需 Pro」…). */
  waitReason?: string | null;
  /** The job's phone still holds it, waiting for 做完了 / 重做这步 (远程核对). */
  held?: boolean;
  /** Only while UNKNOWN and [held]: which check the phone waits on; sent back with /resolve so a stale one is refused. */
  check?: number | null;
  /** Why it did not go well, by what helps (older servers: absent). */
  cause?: JobCause | null;
  /** Its task's priority in the plan: -1 goes first, 1 only when nothing else is lined up. */
  priority?: number;
}
export interface JobEvent { at: number; kind: string; step: string; stepName: string; action: string; detail: string; elapsedMs: number }
export interface InterruptionChoice { id: string; name: string }
export interface InterruptionOption { id: string; name: string; choices: InterruptionChoice[] }
export interface TaskActionSummary {
  id: string;
  kind: string;
  label: string;
  detail?: string | null;
  consumedFieldIds?: string[];
  usageLabel?: string | null;
}
export interface TaskStepDetail {
  id: string;
  index: number;
  name: string;
  conditionFieldId?: string | null;
  conditionLabel?: string | null;
  conditionEquals?: string | null;
  conditionNot?: boolean;
  providedFieldIds?: string[];
  actionCount?: number;
  actions?: TaskActionSummary[];
}
export interface TaskFieldSummary {
  id: string;
  label: string;
  description?: string | null;
  stepId?: string | null;
  stepName?: string | null;
  defaultLabel?: string | null;
  consumerSummary?: string | null;
}
export interface GameTask extends CloudTask {
  category: string;
  description: string | null;
  steps: string[];
  fields: TaskFieldSummary[];
  stepDetails?: TaskStepDetail[];
  fieldsSchema?: SettingField[];
}
export interface EventFollowUp { id: string; targetId: string; eventName: string; taskId: string; taskName: string; enabled: boolean }
export interface PausedTask { targetId: string; taskId: string; reason: string; at: number }
export interface GameAccount {
  id: string; gameId: string; name: string; uid: string | null; createdAt: number; nickname?: string | null;
  pausedTasks?: PausedTask[]; interruptions?: Record<string, string>; coopPartnerIds?: string[];
  hasLoginSnapshot?: boolean; snapshotPackage?: string | null; snapshotUpdatedAt?: number | null;
  /** The server named it (「区名·用户名」) and may rename it as it learns more; a name the user gave stays. */
  nameAuto?: boolean;
  /** Numbers tasks read off the screen (勾玉、体力、突破券…), latest first reported first. */
  values?: AccountValue[];
}
/** A number a task read for the account: [dayBefore]/[weekBefore] the last read before today / at least a week before today. */
export interface AccountValue { name: string; value: number; total?: number | null; at: number; dayBefore?: number | null; weekBefore?: number | null }
export interface PresetPlan {
  id: string; name: string; days: number[]; minuteOfDay: number; tasks: CloudTask[];
  description?: string | null; jitterMinutes?: number; latestStartMinutes?: number;
  taskConfigs?: Record<string, Record<string, unknown>>;
}
export interface Game { id: string; name: string; tasks: GameTask[]; interruptions: InterruptionOption[]; presetPlans?: PresetPlan[]; pageNames?: Record<string, string> }
export interface Plan {
  id: string; accountId: string; name: string; days: number[]; minuteOfDay: number; tasks: CloudTask[]; deviceIds: string[];
  latestStartMinutes: number; enabled: boolean; revision: number; updatedAt: number; jitterMinutes?: number; coopPartnerIds?: string[];
  /** Only the values this plan changed, by task; a task with no entry follows the account's settings. */
  taskConfigs?: Record<string, Record<string, unknown>>;
  /** When it fires next, jitter included; null while off. */
  nextAt?: number | null;
  /** Its latest firing (立即运行 too); null when it never ran. */
  last?: PlanLastRun | null;
  /** 协战: the account's partners, none, or [coopPartnerIds]. */
  coopMode?: CoopMode;
  /** Copied from a preset with its tasks untouched: it takes the preset's tasks when the task bundle changes them. */
  followsPreset?: boolean;
  /** The preset it was copied from; null or absent for one made by hand. */
  presetId?: string | null;
  /** By task id, only those not normal (older servers: absent). */
  taskPriorities?: Record<string, TaskPriority>;
}
/** first: before every task not marked so; spare: only when nothing else is lined up for the device, dropped quietly when the plan's time is over. */
export type TaskPriority = "first" | "normal" | "spare";
export type CoopMode = "account" | "none" | "custom";
export type PlanRunState = "UNKNOWN" | "ACTIVE" | "COMPLETED" | "PARTIAL_FAILED" | "FAILED" | "CANCELLED" | "SKIPPED";
export interface PlanLastRun { at: number; state: PlanRunState; detail: string; jobIds: string[] }
/** A plan's runs on one day (yyyy-MM-dd in the user's time zone); a day with none is not listed. */
export interface PlanDayRuns { planId: string; day: string; runs: PlanLastRun[] }
/** A page of 战报, newest first; [nextBefore] asks for the page after it, null when there is no more. */
export interface JobPage { items: Job[]; nextBefore: string | null }
/** What a phone read when asked to 读取登录 (or by itself, [requestId] null). */
export interface LoginReportEvent {
  deviceId: string; ok: boolean; gameId?: string | null; created: string[]; synced: string[]; activeAccountId?: string | null;
  skippedPrimary: boolean; reason?: string | null; message: string; requestId?: string | null; at: number;
}
export interface PlanSave {
  name: string; days: number[]; minuteOfDay: number; tasks: CloudTask[]; deviceIds: string[]; latestStartMinutes: number; enabled: boolean; revision: number;
  jitterMinutes?: number; coopPartnerIds?: string[]; coopMode?: CoopMode;
  taskConfigs?: Record<string, Record<string, unknown>>; taskPriorities?: Record<string, TaskPriority>;
}
export type Widget = "SINGLE_CHOICE" | "MULTI_CHOICE" | "SWITCH" | "NUMBER" | "RANGE" | "TEXT" | "TIME" | "DATE" | string;
export interface FieldOption { value: string; label: string }
export interface SettingField {
  id: string; label: string; widget: Widget; required: boolean; description?: string; options?: FieldOption[];
  section?: string; stepId?: string; unit?: string;
  minimum?: number; maximum?: number; step?: number; recommended?: unknown; readOnly?: boolean;
  /** A second-level setting: shown only while [field] has chosen [contains], or is the switch state [equals]. */
  visibleWhen?: { field: string; contains?: string; equals?: boolean };
}
/** Whether [def] shows with these values (a hidden setting has no value and is not asked for). */
export function settingVisible(def: SettingField, values: Record<string, unknown>): boolean {
  const when = def.visibleWhen; if (!when) return true;
  const value = values[when.field];
  // A switch never saved is off.
  if (typeof when.equals === "boolean") return (value === true) === when.equals;
  return Array.isArray(value) ? value.includes(when.contains) : value === when.contains;
}
/** A named set of a task's settings for one account (参数套); running one leaves the task's own settings as they are. */
export interface TaskPreset { id: string; accountId: string; targetId: string; taskId: string; name: string; values: Record<string, unknown>; updatedAt: number }
export interface ConfigView {
  accountId: string; targetId: string; taskId: string; taskName: string; version: string; fields: SettingField[];
  values: Record<string, unknown>; revision: number;
}
export interface ConsoleSnapshot {
  devices: Device[]; jobs: Job[]; accounts: GameAccount[]; plans: Plan[]; games: Game[]; timeZone: string;
}

/** How an event rule decides; see EventRuleView on the server. */
export type RuleKind = "INSTANT" | "COUNT" | "DURATION" | "RESULT";
export type PlanOutcome = "COMPLETED" | "PARTIAL_FAILED" | "FAILED" | "CANCELLED";
/** One of the user's event rules; [threshold] is minutes or a count by [kind], [suggested] only fills the editor. */
export interface EventRule { ruleId: string; name: string; kind: RuleKind; description: string; enabled: boolean; threshold?: number | null; suggested?: number | null; results: PlanOutcome[] }
/** Something a rule noticed. */
export interface Notice { id: string; ruleId: string; ruleName: string; at: number; title: string; detail: string; jobId?: string | null; deviceId?: string | null; accountId?: string | null; planId?: string | null; deliveries: Delivery[] }
export type ChannelKind = "DINGTALK" | "WECOM" | "BARK" | "EMAIL" | "WEBHOOK" | "LOCAL";
/** A channel; [filled] names its secret fields that are set (their values never come back), [fields] its plain ones. */
export interface Channel { id: string; kind: ChannelKind; name: string; enabled: boolean; rules: string[]; target: string; filled: string[]; fields: Record<string, string>; last?: Delivery | null }
export interface ChannelSave { kind: ChannelKind; name: string; enabled: boolean; rules: string[]; fields: Record<string, string>; clear?: string[] }
export type DeliveryState = "PENDING" | "SENT" | "FAILED";
export interface Delivery { id: string; channelId?: string | null; channelName: string; state: DeliveryState; attempts: number; at: number; nextAt?: number | null; error: string; test: boolean }
/** GET /api/jobs/stats: each job once; [failed] ran and failed, [notRun] failed before it started. */
export interface JobTally { completed: number; failed: number; notRun: number; skipped: number; cancelled: number }
export interface TaskTally { taskId: string; taskName: string; tally: JobTally }
export interface ReasonCount { reason: string; count: number }
export interface JobStats { from: number; to: number; total: JobTally; tasks: TaskTally[]; failed: ReasonCount[]; skipped: ReasonCount[]; causes?: CauseCount[] }
/** The kind of reason a job stopped for; see the server's JobCauses. */
export type CauseKind = "CONFIG" | "TEAM" | "RESOURCE" | "SCRIPT" | "DEVICE" | "GAME" | "RELEASE" | "QUEUE" | "UNKNOWN";
/** Who acts on it: the user adjusts (USER), the script needs a fix (FIX), or nothing to do (WAIT). */
export type CauseOwner = "USER" | "FIX" | "WAIT";
export interface JobCause { kind: CauseKind; owner: CauseOwner; label: string; advice: string; byUser?: boolean }
export interface CauseCount { kind: CauseKind; owner: CauseOwner; label: string; failed: number; notRun: number }
