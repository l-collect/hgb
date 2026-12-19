import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Button, Field, Grow, Message, PasswordInput, Row, Segments, TextSelect, ui } from "../../components/ui";
import { orToast } from "../../components/useAction";
import { ask } from "../../components/Confirm";
import { toast } from "../../components/Toast";

/** The user's AI 兜底 settings as the server shows them: never the key, only its last 4 characters. */
type AiSettings = {
  configured: boolean;
  provider?: "anthropic" | "openai";
  baseUrl?: string | null;
  model?: string;
  effort?: string | null;
  dailyLimit?: number;
  keyTail?: string;
};
type AiTest = { ok: boolean; model?: string; millis?: number; message: string };

const PROVIDERS: ["anthropic" | "openai", string][] = [["anthropic", "Claude"], ["openai", "OpenAI 兼容"]];
const EFFORTS: ["low" | "medium" | "high", string][] = [["low", "快"], ["medium", "中"], ["high", "细"]];

/** One line saying what is set: 「Claude · claude-opus-5-5 · 尾号 1234 · 每天 100 次」, or 「没开」. */
const summary = (a: AiSettings) => !a.configured ? "没开" :
  [a.provider === "openai" ? "OpenAI 兼容" : "Claude", a.model, `尾号 ${a.keyTail}`, `每天 ${a.dailyLimit} 次`].join(" · ");

/**
 * AI 兜底: the user's own model and API key. When a device is stuck on a screen it does not know and the usual ways
 * to close it failed, the server shows that screen to this model and taps the one safe button it names.
 */
export function AiSettingsRows() {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<AiTest | null>(null);
  useEffect(() => { api<AiSettings>("/api/me/ai").then(setSettings).catch(() => setSettings({ configured: false })); }, []);
  if (!settings) return <Row><Grow>AI 兜底</Grow><span className={ui.tiny}>…</span></Row>;
  const test = async () => {
    setTesting(true); setResult(null);
    try { await orToast(async () => setResult(await api<AiTest>("/api/me/ai/test", { method: "POST", body: {} }))); } finally { setTesting(false); }
  };
  const off = async () => {
    if (!await ask({ title: "关掉 AI 兜底？", body: "密钥会从服务器删掉", ok: "关掉", danger: true })) return;
    await orToast(async () => { await api("/api/me/ai", { method: "DELETE" }); setSettings({ configured: false }); setResult(null); }, "已关掉");
  };
  return (
    <>
      <Row>
        <Grow>AI 兜底<span className={ui.tiny} style={{ display: "block" }}>{summary(settings)}</span></Grow>
        {!editing && settings.configured && <Button small disabled={testing} onClick={() => void test()}>{testing ? "试中…" : "试一下"}</Button>}
        {!editing && <Button small onClick={() => setEditing(true)}>{settings.configured ? "修改" : "设置"}</Button>}
      </Row>
      {result && !editing && <Row><Grow><Message text={result.message + (result.millis != null ? `（${(result.millis / 1000).toFixed(1)} 秒）` : "")} ok={result.ok} /></Grow></Row>}
      {editing && <AiForm settings={settings} saved={(next) => { setSettings(next); setEditing(false); setResult(null); toast("已保存", { tone: "ok" }); }}
        close={() => setEditing(false)} off={settings.configured ? () => { setEditing(false); void off(); } : undefined} />}
    </>
  );
}

function AiForm({ settings, saved, close, off }: { settings: AiSettings; saved: (next: AiSettings) => void; close: () => void; off?: () => void }) {
  const [provider, setProvider] = useState<"anthropic" | "openai">(settings.provider ?? "anthropic");
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl ?? "");
  const [model, setModel] = useState(settings.model ?? "");
  const [effort, setEffort] = useState<"low" | "medium" | "high">((settings.effort as "low" | "medium" | "high" | null) ?? "low");
  const [daily, setDaily] = useState(String(settings.dailyLimit ?? 100));
  const [saving, setSaving] = useState(false);
  const sameProvider = settings.configured && settings.provider === provider;
  const missing = (!sameProvider && !key.trim()) || (provider === "openai" && !model.trim());
  const save = async () => {
    if (missing || saving) return;
    setSaving(true);
    try {
      await orToast(async () => saved(await api<AiSettings>("/api/me/ai", { method: "PUT", body: {
        provider, key: key.trim() || null, baseUrl: provider === "openai" ? baseUrl.trim() || null : null,
        model: model.trim() || null, effort: provider === "anthropic" ? effort : null, dailyLimit: Number(daily) || undefined,
      } })));
    } finally { setSaving(false); }
  };
  return (
    <form className={ui.formGrid} style={{ padding: "var(--space-3) var(--space-4)" }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className={ui.tiny} style={{ margin: 0 }}>设备卡在认不出的画面、常规关闭都没用时，把截图发给你自己的模型，让它指一个关闭或返回按钮。花勾玉、购买、奉纳、出售之类的一律不点。密钥加密存在服务器，只显示尾号。</p>
      <Segments label="服务商" items={PROVIDERS} value={provider} onChange={setProvider} role="radiogroup" />
      <Field label="API 密钥">
        <PasswordInput autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)}
          placeholder={sameProvider ? `不改就留空（尾号 ${settings.keyTail}）` : provider === "anthropic" ? "sk-ant-…" : "sk-…"} />
      </Field>
      {provider === "openai" && <Field label="接口地址">
        <input type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
      </Field>}
      <Field label={provider === "openai" ? "模型（要能看图）" : "模型"}>
        <input type="text" spellCheck={false} value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider === "anthropic" ? "claude-opus-5-5" : "如 gpt-5"} />
      </Field>
      {provider === "anthropic" && <Row><Grow>思考力度</Grow><TextSelect label="思考力度" value={effort} onChange={setEffort} options={EFFORTS} /></Row>}
      <Field label="每天最多调用">
        <input type="number" min={1} max={1000} value={daily} onChange={(e) => setDaily(e.target.value)} />
      </Field>
      <div style={{ display: "flex", gap: "var(--space-2)", justifyContent: "flex-end", flexWrap: "wrap" }}>
        {off && <Button variant="danger" onClick={off} style={{ marginRight: "auto" }}>关掉</Button>}
        <Button onClick={close}>取消</Button>
        <Button type="submit" variant="primary" disabled={missing || saving}>{saving ? "保存中…" : "保存"}</Button>
      </div>
    </form>
  );
}
