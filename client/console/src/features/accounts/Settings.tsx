import { useEffect, useRef, useState, type ReactNode } from "react";
import { CONFIG_TONE } from "../../format";
import { api, ApiFailure, enc } from "../../api/client";
import { settingVisible, type CloudTask, type ConfigView, type TaskPreset, type GameAccount, type GameTask, type SettingField, type TaskStepDetail } from "../../api/types";
import { Button, Card, CardHead, Check, Chips, Choices, Empty, ErrorCard, FootBar, join, Loading, Pill, Row, Stepper, Switch, TextSelect, toNumber, ui } from "../../components/ui";
import { ask } from "../../components/Confirm";
import { TimePicker } from "../../components/TimePicker";
import { useAction } from "../../components/useAction";
import { toast } from "../../components/Toast";
import { Link } from "../../router";
import { useConsole } from "../../state/context";
import { setCurrentAccount } from "../../state/currentAccount";
import s from "./Accounts.module.css";

function compactLabel(label: string): string {
  const noParen = label.replace(/\s*[（(][^）)]*[）)]\s*$/, "").trim();
  const beforeColon = (noParen.split(/[：:]/)[0] || noParen).trim();
  const dot = beforeColon.lastIndexOf("·");
  const core = dot > 0 && dot < beforeColon.length - 1 ? beforeColon.slice(dot + 1).trim() : beforeColon;
  return core.length > 10 ? `${core.slice(0, 10)}…` : core;
}

export function formatSettingValue(def: SettingField | undefined, value: unknown): string | null {
  if (!def || value === undefined || value === null) return null;
  if (def.widget === "SWITCH") return value === true ? "开启" : "关闭";
  if (def.widget === "SINGLE_CHOICE") {
    const str = String(value);
    const hit = (def.options ?? []).find((o) => o.value === str);
    return hit ? compactLabel(hit.label) : str;
  }
  if (def.widget === "MULTI_CHOICE") {
    const arr = Array.isArray(value) ? value.map(String) : [];
    if (!arr.length) return "未选";
    const labels = arr.slice(0, 3).map((v) => {
      const hit = (def.options ?? []).find((o) => o.value === v);
      return hit ? compactLabel(hit.label) : v;
    });
    return `${labels.join("、")}${arr.length > 3 ? ` 等${arr.length}项` : ""}`;
  }
  if (def.widget === "NUMBER" || def.widget === "RANGE") {
    const text = String(toNumber(value) ?? value).trim();
    if (!text) return null;
    return def.unit ? `${text} ${def.unit.trim()}` : text;
  }
  return String(value) || null;
}

/**
 * NUMBER/RANGE values given as numeric text become numbers ("10" → 10), blank text becomes unset; the rest is kept.
 * Settings saved before a field became a number (the 阴阳师 rounds were once the choice "10") are read and saved this way.
 */
export function numbersOf(fields: SettingField[] | undefined, values: Record<string, unknown>): Record<string, unknown> {
  const numeric = new Set((fields ?? []).filter((f) => f.widget === "NUMBER" || f.widget === "RANGE").map((f) => f.id));
  if (!numeric.size) return values;
  const out: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(values)) {
    if (!numeric.has(id) || typeof value !== "string") { out[id] = value; continue; }
    if (value.trim() === "") continue;
    out[id] = toNumber(value) ?? value;
  }
  return out;
}

export function resolveTaskDefaults(detail: GameTask | undefined, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const schema = detail?.fieldsSchema ?? [];
  const merged: Record<string, unknown> = numbersOf(schema, overrides);
  for (let pass = 0; pass < 2; pass++) {
    for (const f of schema) {
      if ((merged[f.id] === undefined || merged[f.id] === null) && f.recommended !== undefined && f.recommended !== null && settingVisible(f, merged)) {
        merged[f.id] = f.recommended;
      }
    }
  }
  return merged;
}

export function summarizeWebTaskConfig(detail: GameTask | undefined, overrides: Record<string, unknown> = {}, maxChips = 3): string[] {
  const schema = detail?.fieldsSchema ?? [];
  if (!schema.length || maxChips <= 0) return [];
  const effective = resolveTaskDefaults(detail, overrides);
  const visible = schema.filter((f) => !f.readOnly && settingVisible(f, effective));
  const chips: string[] = [];
  const switches = visible.filter((f) => f.widget === "SWITCH" && f.id !== "returnHome");
  const enabledSwitches = switches.filter((f) => effective[f.id] === true);
  if (switches.length >= 3) {
    if (!enabledSwitches.length) chips.push("未勾选项");
    else {
      const preview = enabledSwitches.slice(0, 3).map((sw) => compactLabel(sw.label).replace(/^(开启|参与|领取|执行|自动)/, "").slice(0, 5)).filter(Boolean).join("·");
      chips.push(enabledSwitches.length <= 3 ? preview : `已开${enabledSwitches.length}项（${preview}）`);
    }
  }
  let presetChip: string | null = null;
  for (const f of visible) {
    if (chips.length >= maxChips) break;
    const raw = effective[f.id];
    if (raw === undefined || raw === null) continue;
    if (f.widget === "SINGLE_CHOICE") {
      const matrix = parseGroupTeamMatrix(f.options ?? []);
      if (matrix) {
        if (String(raw) !== matrix.noneOpt?.value) presetChip = `预设 ${String(raw)}`;
      } else if (switches.length < 3) {
        const txt = formatSettingValue(f, raw);
        if (txt && txt !== "不选，停下来由我处理") chips.push(txt);
      }
    } else if ((f.widget === "NUMBER" || f.widget === "RANGE") && switches.length < 3) {
      const txt = formatSettingValue(f, raw);
      if (txt) chips.push(txt);
    }
  }
  if (presetChip) {
    if (chips.length >= maxChips) chips[chips.length - 1] = presetChip;
    else chips.push(presetChip);
  }
  return chips.slice(0, maxChips);
}

export function stepWillRun(step: TaskStepDetail, values: Record<string, unknown>): boolean {
  const fid = step.conditionFieldId;
  if (!fid) return true;
  const raw = values[fid];
  if (Array.isArray(raw)) {
    const hit = step.conditionEquals != null && raw.map(String).includes(step.conditionEquals);
    return step.conditionNot ? !hit : hit;
  }
  const actual = raw === undefined || raw === null ? "false" : String(raw);
  const matched = actual === step.conditionEquals;
  return step.conditionNot ? !matched : matched;
}

/** The 步骤 tab: each step a row that opens its detail (`stepHref`). */
export function TaskStepsList({
  detail, values, stepHref,
}: {
  detail: GameTask;
  values: Record<string, unknown>;
  stepHref: (stepId: string) => string;
}) {
  const steps = detail.stepDetails ?? [];
  if (!steps.length) {
    return (
      <Card flush>
        {detail.steps.map((st, idx) => <Row key={idx}><b>{idx + 1}. {st}</b></Row>)}
      </Card>
    );
  }
  return (
    <Card flush>
      {steps.map((step) => {
        const willRun = stepWillRun(step, values);
        const provided = step.providedFieldIds?.length ?? 0;
        const summary = [
          step.conditionLabel || null,
          provided ? `${provided} 项设置` : null,
          `${step.actionCount ?? step.actions?.length ?? 0} 个动作`,
        ].filter(Boolean).join(" · ");
        return (
          <Link key={step.id} to={stepHref(step.id)} className={`${ui.row} ${ui.rowLink}`} style={{ opacity: willRun ? 1 : 0.65 }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>步骤 {step.index} · {step.name}</b>
              <span className={ui.tiny} style={{ display: "block" }}>{summary}</span>
            </span>
            <Pill tone={willRun ? CONFIG_TONE.set : CONFIG_TONE.unset} dot>{willRun ? "执行" : "跳过"}</Pill>
          </Link>
        );
      })}
    </Card>
  );
}

/** A task's visible settings grouped as the 参数 cards show them: by step, else by section, else one plain group. */
export interface FieldGroup { key: string; step?: TaskStepDetail; heading: string | null; fields: SettingField[] }
export function groupFields(detail: GameTask | undefined, fields: SettingField[], values: Record<string, unknown>): FieldGroup[] {
  const visible = fields.filter((def) => settingVisible(def, values));
  const stepById = new Map((detail?.stepDetails ?? []).map((st) => [st.id, st]));
  const metaById = new Map((detail?.fields ?? []).map((f) => [f.id, f]));
  const groups = new Map<string, SettingField[]>();
  for (const def of visible) {
    const sid = def.stepId ?? metaById.get(def.id)?.stepId ?? undefined;
    const key = sid && stepById.has(sid) ? `step:${sid}` : def.section ? `sec:${def.section}` : "default";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(def);
  }
  return [...groups.entries()].map(([key, list]) => {
    const step = key.startsWith("step:") ? stepById.get(key.slice(5)) : undefined;
    return { key, step, heading: step ? `步骤 ${step.index} · ${step.name}` : key.startsWith("sec:") ? key.slice(4) : null, fields: list };
  });
}

/** The 参数 tab: one card per step (grey heading「步骤 1 · 进突破 … 2 项 · 动作 ›」), each setting a row. [idOf] names each card for a jump list. */
export function StepGroupedFieldsets({
  detail, fields, values, change, stepHref, idOf, flat, bare,
}: {
  detail?: GameTask;
  fields: SettingField[];
  values: Record<string, unknown>;
  change: (id: string, val: unknown) => void;
  stepHref?: (stepId: string) => string;
  idOf?: (index: number) => string;
  /** One plain list, no step cards (a plan's task panel). */
  flat?: boolean;
  /** No card around it (already inside one). */
  bare?: boolean;
}) {
  const metaById = new Map((detail?.fields ?? []).map((f) => [f.id, f]));
  const groups: FieldGroup[] = flat
    ? [{ key: "all", heading: null, fields: fields.filter((def) => settingVisible(def, values)) }]
    : groupFields(detail, fields, values);
  return (
    <>
      {groups.map(({ key: groupKey, step, heading, fields: list }, index) => {
        const count = `${list.length} 项`;
        return (
          <Card key={groupKey} flush as="section" id={idOf?.(index)} className={join(idOf && s.anchored, bare && s.flatFields)}>
            {heading && (
              <CardHead soft title={heading} aside={step && stepHref
                ? <Link to={stepHref(step.id)} className={ui.tiny} style={{ textDecoration: "none", whiteSpace: "nowrap" }}>步骤详情 ›</Link>
                : <span className={ui.tiny}>{count}</span>} />
            )}
            {list.map((def) => {
              const meta = metaById.get(def.id);
              const defLabel = meta?.defaultLabel ?? formatSettingValue(def, def.recommended);
              const hasRecommended = def.recommended !== undefined && def.recommended !== null;
              const same = hasRecommended && JSON.stringify(values[def.id]) === JSON.stringify(def.recommended);
              // Only a changed value says what the default was, with 还原 to put it back.
              const modified = hasRecommended && values[def.id] !== undefined && !same && !def.readOnly;
              const wide = def.widget === "SINGLE_CHOICE" || def.widget === "MULTI_CHOICE";
              return (
                <div key={def.id} className={s.fieldRow} style={def.visibleWhen ? { paddingLeft: 32 } : undefined}>
                  <div className={s.fieldName}>
                    <b>{def.label}{def.required ? " *" : ""}</b>
                    {modified && (
                      <span className={ui.tiny} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span className={s.changed}>已改{defLabel ? ` · 默认 ${defLabel}` : ""}</span>
                        <button type="button" className={s.configLink} onClick={() => change(def.id, def.recommended)}>还原</button>
                      </span>
                    )}
                  </div>
                  <div className={wide ? s.fieldWide : s.fieldControl}>
                    <SettingInput def={def} value={values[def.id]} change={(val) => change(def.id, val)} />
                  </div>
                </div>
              );
            })}
          </Card>
        );
      })}
    </>
  );
}

/**
 * The account's own copy of [task]'s settings, as group cards with the bar fixed at the bottom:
 * 默认 / 保存 / ▶ 保存并开跑 ([onRun] runs it after saving).
 * [desk] is the wide layout: the bar fixed at the top after [head], a jump list of the steps on the left, and every card,
 * the steps last, on one page.
 */
export function SettingsForm({
  account, task, stepHref, onRun, onRunPreset, runBusy, runLocked, replace, desk, head, where,
}: {
  account: GameAccount;
  /** Which device ▶ runs on, said beside the account it runs on. */
  where?: ReactNode;
  task: CloudTask;
  stepHref?: (stepId: string) => string;
  onRun?: () => void | Promise<void>;
  /** Runs the task once with one of its 参数套 (the settings here stay as they are). */
  onRunPreset?: (presetId: string) => void | Promise<void>;
  runBusy?: boolean;
  /** Shown in place of ▶ 保存并开跑 when running needs Pro (an account switch on the free tier). */
  runLocked?: ReactNode;
  /** Shown instead of the settings (the 步骤 tab), keeping the unsaved edits and the bar. */
  replace?: ReactNode;
  desk?: boolean;
  head?: ReactNode;
}) {
  const { data } = useConsole();
  const detail = data.games.find((g) => g.id === task.targetId)?.tasks.find((t) => t.taskId === task.taskId);
  const [view, setView] = useState<ConfigView | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [showSteps, setShowSteps] = useState(false);
  /** A newer copy saved elsewhere (the App, another tab) while this one has edits; 载入 takes it. */
  const [newer, setNewer] = useState<ConfigView | null>(null);
  const { busy, message, run } = useAction();
  const path = `/api/accounts/${enc(account.id)}/configs/${enc(task.targetId)}/${enc(task.taskId)}`;
  const dirtyNow = useRef(dirty); dirtyNow.current = dirty;
  const revision = useRef(-1);

  const startOf = (loaded: ConfigView) => {
    const start: Record<string, unknown> = {};
    for (const def of loaded.fields) {
      if (Object.prototype.hasOwnProperty.call(loaded.values, def.id)) start[def.id] = loaded.values[def.id];
      else if (def.recommended != null) start[def.id] = def.recommended;
    }
    return numbersOf(loaded.fields, start);
  };
  const take = (loaded: ConfigView) => { revision.current = loaded.revision; setView(loaded); setValues(startOf(loaded)); setDirty(false); setNewer(null); };

  useEffect(() => {
    let current = true;
    setLoadError(null); setView(null); setDirty(false); setNewer(null); revision.current = -1;
    api<ConfigView>(path).then((loaded) => { if (current) take(loaded); }).catch((error: Error) => { if (current) setLoadError(error.message); });
    return () => { current = false; };
  }, [path, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Read again when the page comes back into view or the stream reconnects: an untouched form takes a newer copy, an
  // edited one keeps its edits and offers it.
  useEffect(() => {
    let current = true;
    const check = () => {
      if (document.visibilityState === "hidden" || revision.current < 0) return;
      api<ConfigView>(path).then((loaded) => {
        if (!current || loaded.revision === revision.current) return;
        if (dirtyNow.current) setNewer(loaded); else take(loaded);
      }).catch(() => {});
    };
    if (data.epoch > 1) check();
    window.addEventListener("focus", check); document.addEventListener("visibilitychange", check);
    return () => { current = false; window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [path, data.epoch]); // eslint-disable-line react-hooks/exhaustive-deps

  const persist = async () => {
    if (!view) return;
    const shown = new Set(view.fields.filter((def) => settingVisible(def, values)).map((def) => def.id));
    const body = numbersOf(view.fields, Object.fromEntries(Object.entries(values).filter(([id, value]) => value !== undefined && shown.has(id))));
    try {
      const saved = await api<ConfigView>(path, { method: "PUT", body: { values: body, revision: view.revision } });
      revision.current = saved.revision; setView(saved); setDirty(false); setNewer(null);
    } catch (error) {
      // Saved elsewhere since this was read: keep the edits and offer the newer copy.
      if (error instanceof ApiFailure && error.status === 409) {
        const loaded = await api<ConfigView>(path).catch(() => null);
        if (loaded) setNewer(loaded);
        throw new Error("已在别处更新，先载入");
      }
      throw error;
    }
  };
  // Every change saves itself a moment later (and on leaving); ▶ saves first if that moment has not come yet.
  const [autoState, setAutoState] = useState<"saving" | "saved" | null>(null);
  const persistRef = useRef(persist); persistRef.current = persist;
  const pending = useRef(false); pending.current = dirty && !newer;
  const valuesKey = JSON.stringify(values);
  useEffect(() => {
    if (!pending.current) return;
    const timer = setTimeout(() => {
      setAutoState("saving");
      void run(async () => { await persistRef.current(); setAutoState("saved"); });
    }, 700);
    return () => clearTimeout(timer);
  }, [valuesKey, newer]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (pending.current) void persistRef.current()?.catch(() => {}); }, []);
  const saveAndRun = () => run(async () => { if (dirty) await persist(); await onRun?.(); });

  const recommended = (fields: SettingField[]) => {
    const defaults: Record<string, unknown> = {};
    for (const def of fields) if (def.recommended != null) defaults[def.id] = def.recommended;
    return defaults;
  };
  const hasAccountOverrides = view != null && Object.keys(view.values).length > 0;
  // 默认: with a saved copy, clear it on the server (after asking); otherwise just put the unsaved edits back.
  const resetDefaults = () => {
    if (!view) return;
    if (!hasAccountOverrides) { setValues(recommended(view.fields)); setDirty(false); return; }
    void ask({ title: "清掉已存参数？", body: "用账号设置的计划也会变", ok: "清掉", danger: true }).then((yes) => {
      if (!yes) return;
      run(async () => {
        const saved = await api<ConfigView>(path, { method: "PUT", body: { values: {}, revision: view.revision } });
        revision.current = saved.revision; setView(saved); setValues(recommended(saved.fields)); setDirty(false); setNewer(null);
        toast("已恢复默认", { tone: "ok" });
      });
    });
  };

  const change = (id: string, value: unknown) => { setValues((now) => ({ ...now, [id]: value })); setDirty(true); };
  /** 套用: a 参数套's values into the form, over the recommended ones; saving makes them the task's own. */
  const applyPreset = (preset: TaskPreset) => {
    if (!view) return;
    setValues(numbersOf(view.fields, { ...recommended(view.fields), ...preset.values })); setDirty(true);
  };
  const presetBar = view && view.fields.length > 0
    ? <PresetBar account={account} task={task} fields={view.fields} values={values} apply={applyPreset} onRun={onRunPreset} busy={busy || runBusy} /> : null;

  if (loadError) return <>{desk && <div className={s.deskBar}>{head}</div>}<ErrorCard text={loadError} retry={() => setAttempt((n) => n + 1)} /></>;
  if (!view) return <>{desk && <div className={s.deskBar}>{head}</div>}<Loading card /></>;
  const status = (
    <span role="status" className={newer ? s.statusWarn : message && !message.ok ? s.statusBad : ui.tiny} style={desk ? { whiteSpace: "normal" } : { flex: 1, minWidth: 0, whiteSpace: "normal" }}>
      {newer ? <>已在别处更新 · <button type="button" className={s.configLink} onClick={() => take(newer)}>载入</button></>
        : message && !message.ok ? message.text : dirty || autoState === "saving" && busy ? "保存中…" : autoState === "saved" ? "已自动保存" : ""}
    </span>
  );
  const buttons = (
    <>
      <Button small={desk} onClick={resetDefaults} disabled={busy || (!hasAccountOverrides && !dirty)}>恢复默认</Button>
    </>
  );
  // Which account: picked right here, since ▶ runs on it (the top bar's 全部账号 does not say which).
  const peers = data.accounts.filter((item) => item.gameId === account.gameId);
  // Whose settings these are: the account's own copy, which every plan uses unless it changes a value for itself.
  const scope = (
    <p className={s.scope}>
      账号 {peers.length > 1
        ? <TextSelect label="哪个账号的参数" value={account.id} options={peers.map((item): [string, string] => [item.id, item.name])} onChange={(id) => setCurrentAccount(id)} />
        : <b>{account.name}</b>}{where && <> · 设备 {where}</>}
    </p>
  );
  if (desk) {
    return (
      <>
        <div className={s.deskBar}>
          {head}{status}{buttons}
          {onRun && (runLocked ?? <Button small variant="primary" onClick={saveAndRun} disabled={runBusy}>▶ 开跑</Button>)}
        </div>
        <div className={s.stack}>
          {scope}
          {presetBar}
          {view.fields.length === 0
            ? <Card><Empty>没有参数</Empty></Card>
            : <StepGroupedFieldsets flat detail={detail} fields={view.fields} values={values} change={change} />}
          {detail && <button type="button" className={s.configLink} style={{ alignSelf: "flex-start" }} aria-expanded={showSteps} onClick={() => setShowSteps(!showSteps)}>
            {showSteps ? "收起步骤" : `步骤（${detail.stepDetails?.length ?? detail.steps.length}）›`}</button>}
          {detail && showSteps && <TaskStepsList detail={detail} values={values} stepHref={stepHref ?? (() => "")} />}
        </div>
      </>
    );
  }
  return (
    <>
      {!replace && scope}
      {!replace && presetBar}
      {replace ?? (view.fields.length === 0
        ? <Card><Empty>没有参数</Empty></Card>
        : <StepGroupedFieldsets flat detail={detail} fields={view.fields} values={values} change={change} />)}
      <FootBar>
        {buttons}
        {status}
        {onRun && (runLocked ?? <Button variant="primary" onClick={saveAndRun} disabled={runBusy} style={{ flex: "1 1 160px" }}>▶ 开跑</Button>)}
      </FootBar>
    </>
  );
}

/**
 * Jumps within the page (锚点跳转，不切页): each item scrolls its card into view; the one at the top of the window is marked.
 */
export function JumpList({ items }: { items: [string, string][] }) {
  const [current, setCurrent] = useState(items[0]?.[0] ?? "");
  const ids = items.map(([id]) => id).join(" ");
  useEffect(() => {
    const spy = () => {
      let at = ids.split(" ")[0] ?? "";
      for (const id of ids.split(" ")) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < 140) at = id; }
      setCurrent(at);
    };
    spy();
    window.addEventListener("scroll", spy, { passive: true });
    return () => window.removeEventListener("scroll", spy);
  }, [ids]);
  if (items.length < 2) return <span />;
  return (
    <nav className={s.jumps} aria-label="步骤跳转">
      {items.map(([id, text]) => (
        <a key={id} href={`#${id}`} aria-current={id === current ? "true" : undefined} onClick={(event) => {
          event.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}>{text}</a>
      ))}
    </nav>
  );
}

type MatrixOption = { value: string; label: string };
function parseGroupTeamMatrix(options: MatrixOption[]) {
  if (options.length < 6) return null;
  let noneOpt: MatrixOption | null = null;
  const groups = new Map<string, { team: string; opt: MatrixOption }[]>();
  for (const opt of options) {
    const m = /^(\d+)-(\d+)$/.exec(opt.value);
    if (m) {
      const [, g, t] = m;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push({ team: t, opt });
    } else if (!noneOpt && (opt.value === "none" || opt.label.startsWith("不切换"))) {
      noneOpt = opt;
    } else {
      return null;
    }
  }
  if (groups.size < 2 || [...groups.values()].some((arr) => arr.length < 2)) return null;
  return { noneOpt, groups };
}

function SettingInput({ def, value, change }: { def: SettingField; value: unknown; change: (value: unknown) => void }) {
  const disabled = def.readOnly === true;
  const options = def.options ?? [];
  switch (def.widget) {
    case "SINGLE_CHOICE": {
      const matrix = parseGroupTeamMatrix(options);
      if (matrix) {
        const strVal = typeof value === "string" ? value : "";
        const m = /^(\d+)-(\d+)$/.exec(strVal);
        const activeGroup = m && matrix.groups.has(m[1]) ? m[1] : null;
        const activeTeam = m ? m[2] : null;
        const NONE = "__none__";
        const groupValue = activeGroup ?? (matrix.noneOpt != null && strVal === matrix.noneOpt.value ? NONE : null);
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <Chips label={`${def.label}：分组`} disabled={disabled} value={groupValue}
              items={[...(matrix.noneOpt ? [[NONE, "不切换"] as [string, string]] : []), ...[...matrix.groups.keys()].map((g): [string, string] => [g, `分组 ${g}`])]}
              onChange={(g) => {
                if (g === NONE) { change(matrix.noneOpt!.value); return; }
                const teams = matrix.groups.get(g)!;
                change((teams.find((item) => item.team === activeTeam) ?? teams[0]).opt.value);
              }} />
            {activeGroup && (
              <Chips label={`${def.label}：队伍`} disabled={disabled} value={strVal}
                items={matrix.groups.get(activeGroup)!.map(({ team, opt }): [string, string] => [opt.value, `队伍 ${team}`])} onChange={change} />
            )}
          </div>
        );
      }
      if (options.every((option) => option.label.length <= 8)) {
        return <Chips label={def.label} disabled={disabled} value={typeof value === "string" ? value : null}
          items={options.map((option): [string, string] => [option.value, option.label])} onChange={change} />;
      }
      return (
        <div role="radiogroup" aria-label={def.label} className={s.optionGrid}>
          {options.map((option) => (
            <button key={option.value} type="button" role="radio" aria-checked={value === option.value} disabled={disabled}
              className={value === option.value ? `${s.option} ${s.optionOn}` : s.option} onClick={() => change(option.value)}>{option.label}</button>
          ))}
        </div>
      );
    }
    case "MULTI_CHOICE": {
      const chosen = new Set(Array.isArray(value) ? value as string[] : []);
      return (
        <Choices>
          {options.map((option) => <Check key={option.value} label={option.label} disabled={disabled} checked={chosen.has(option.value)}
            onChange={(on) => change(options.map((item) => item.value).filter((id) => id === option.value ? on : chosen.has(id)))} />)}
        </Choices>
      );
    }
    case "SWITCH": return <Switch label={def.label} disabled={disabled} checked={value === true} onChange={change} />;
    case "NUMBER": case "RANGE":
      return <Stepper label={def.label} disabled={disabled} clearable={!def.required} min={def.minimum} max={def.maximum} step={def.step ?? 1} unit={def.unit?.trim() || undefined}
        value={toNumber(value)} onChange={change} />;
    case "TIME":
      return <TimePicker label={def.label} disabled={disabled} clearable={!def.required}
        value={typeof value === "string" ? value : ""} onChange={(next) => change(next || undefined)} />;
    case "TEXT": case "DATE":
      return <input className={s.input} aria-label={def.label} type={def.widget === "TEXT" ? "text" : "date"} disabled={disabled}
        value={typeof value === "string" ? value : ""} onChange={(e) => change(e.target.value || undefined)} />;
    default: return <span className={ui.tiny}>在 App 里改</span>;
  }
}

/**
 * 参数套: named copies of this task's settings for the account (「御魂 · 10 层」). A chip picks one; then 套用 puts it into
 * the form, ▶ runs the task once with it, 更新 overwrites it with the form, and 删除 removes it. 存为一套 names the form.
 */
function PresetBar({ account, task, fields, values, apply, onRun, busy }: {
  account: GameAccount; task: CloudTask; fields: SettingField[]; values: Record<string, unknown>;
  apply: (preset: TaskPreset) => void; onRun?: (presetId: string) => void | Promise<void>; busy?: boolean;
}) {
  const path = `/api/accounts/${enc(account.id)}/presets/${enc(task.targetId)}/${enc(task.taskId)}`;
  const [presets, setPresets] = useState<TaskPreset[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const action = useAction();
  useEffect(() => {
    let current = true; setPresets(null); setPicked(null);
    api<TaskPreset[]>(path).then((list) => { if (current) setPresets(list); }).catch(() => { if (current) setPresets([]); });
    return () => { current = false; };
  }, [path]);
  const body = () => {
    const shown = new Set(fields.filter((def) => settingVisible(def, values)).map((def) => def.id));
    return numbersOf(fields, Object.fromEntries(Object.entries(values).filter(([id, value]) => value !== undefined && shown.has(id))));
  };
  const create = () => action.run(async () => {
    const made = await api<TaskPreset>(path, { method: "POST", body: { name: name.trim(), values: body() } });
    setPresets((now) => [...(now ?? []), made]); setPicked(made.id); setNaming(false); setName("");
    toast(`已存为「${made.name}」`, { tone: "ok" });
  });
  const chosen = presets?.find((p) => p.id === picked) ?? null;
  const overwrite = (preset: TaskPreset) => action.run(async () => {
    const saved = await api<TaskPreset>(`${path}/${enc(preset.id)}`, { method: "PUT", body: { name: preset.name, values: body() } });
    setPresets((now) => (now ?? []).map((p) => (p.id === saved.id ? saved : p)));
    toast(`「${saved.name}」已更新`, { tone: "ok" });
  });
  const remove = (preset: TaskPreset) => void ask({ title: `删除「${preset.name}」？`, ok: "删除", danger: true }).then((yes) => {
    if (!yes) return;
    action.run(async () => {
      await api(`${path}/${enc(preset.id)}`, { method: "DELETE" });
      setPresets((now) => (now ?? []).filter((p) => p.id !== preset.id)); setPicked(null);
    });
  });
  if (presets === null) return null;
  // None saved yet: one quiet button instead of a whole card.
  if (presets.length === 0 && !naming) {
    return <Button small variant="link" style={{ alignSelf: "flex-start" }} onClick={() => { setNaming(true); setName(""); }}>＋ 把当前参数存为一套</Button>;
  }
  return (
    <Card>
      <CardHead title="参数套" aside={!naming && <Button small onClick={() => { setNaming(true); setName(""); }}>＋ 存为一套</Button>} />
      {presets.length > 0 && <Chips label="参数套" items={presets.map((p): [string, string] => [p.id, p.name])} value={picked} onChange={(id) => setPicked(id === picked ? null : id)} />}
      {chosen && (
        <Row>
          <span style={{ flex: 1 }} className={ui.tiny}>{presetSummary(fields, chosen.values)}</span>
          <Button small onClick={() => apply(chosen)} disabled={action.busy}>套用</Button>
          <Button small onClick={() => overwrite(chosen)} disabled={action.busy}>用当前参数更新</Button>
          <Button small variant="danger" onClick={() => remove(chosen)} disabled={action.busy}>删除</Button>
          {onRun && <Button small variant="primary" onClick={() => void onRun(chosen.id)} disabled={action.busy || busy}>▶ 用这套跑</Button>}
        </Row>
      )}
      {naming && (
        <form style={{ display: "flex", gap: 8, alignItems: "center" }} onSubmit={(event) => { event.preventDefault(); if (name.trim()) create(); }}>
          <input aria-label="参数套名字" placeholder="比如 御魂 10 层" maxLength={20} value={name} autoFocus onChange={(event) => setName(event.target.value)} style={{ flex: 1, minWidth: 0 }} />
          <Button small variant="primary" type="submit" disabled={action.busy || !name.trim()}>存当前参数</Button>
          <Button small onClick={() => setNaming(false)}>取消</Button>
        </form>
      )}
      {action.message && !action.message.ok && <p role="status" className={s.statusBad}>{action.message.text}</p>}
    </Card>
  );
}

/** A 参数套 in one line: its first few values that are set, as the settings show them. */
function presetSummary(fields: SettingField[], values: Record<string, unknown>): string {
  const parts = fields.filter((def) => Object.prototype.hasOwnProperty.call(values, def.id))
    .map((def) => { const text = formatSettingValue(def, values[def.id]); return text ? `${compactLabel(def.label)} ${text}` : null; })
    .filter(Boolean);
  return parts.length ? `${parts.slice(0, 4).join(" · ")}${parts.length > 4 ? " …" : ""}` : "全部用默认";
}
