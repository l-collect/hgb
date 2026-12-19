import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Button, Field, Grow, Message, PasswordInput, Row, TextSelect, ui } from "../../components/ui";
import { orToast } from "../../components/useAction";
import { ask } from "../../components/Confirm";
import { toast } from "../../components/Toast";

/** The user's AI 兜底 settings as the server shows them: never the key, only its last 4 characters. */
type Protocol = "anthropic" | "openai-chat" | "openai-responses" | "google";
type AiSettings = {
  configured: boolean;
  provider?: Protocol;
  baseUrl?: string | null;
  model?: string;
  effort?: string | null;
  dailyLimit?: number;
  keyTail?: string;
};
type AiTest = { ok: boolean; model?: string; millis?: number; message: string };

/** The four wire protocols the server speaks; any service that speaks one of them works at its own address. */
const PROTOCOLS: [Protocol, string][] = [
  ["anthropic", "Anthropic Messages"], ["openai-chat", "OpenAI Chat Completions"], ["openai-responses", "OpenAI Responses"], ["google", "Gemini generateContent"],
];
const PROTOCOL_NAME = Object.fromEntries(PROTOCOLS) as Record<Protocol, string>;
const CLAUDE_URL = "https://api.anthropic.com";
const EFFORTS: ["low" | "medium" | "high", string][] = [["low", "快"], ["medium", "中"], ["high", "细"]];

/** Popular services, to fill protocol, address and a suggested model in one pick; everything stays editable. */
type Preset = { id: string; name: string; protocol: Protocol; baseUrl: string; model: string; hint?: string };
// Model names checked against each service's own docs on 2026-12-19; all of them take images.
const PRESETS: Preset[] = [
  { id: "claude", name: "Claude（Anthropic）", protocol: "anthropic", baseUrl: CLAUDE_URL, model: "claude-opus-5-5" },
  { id: "deepseek", name: "DeepSeek", protocol: "openai-chat", baseUrl: "https://api.deepseek.com", model: "deepseek-flash" },
  { id: "openai", name: "OpenAI", protocol: "openai-responses", baseUrl: "https://api.openai.com/v1", model: "gpt-6.3-astra" },
  { id: "gemini", name: "Google Gemini", protocol: "google", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-3.8-flash" },
  { id: "qwen", name: "通义千问（阿里云百炼）", protocol: "openai-chat", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen3.6-plus" },
  { id: "doubao", name: "豆包（火山方舟）", protocol: "openai-chat", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seed-2-1-lite-260915" },
  { id: "openrouter", name: "OpenRouter", protocol: "openai-chat", baseUrl: "https://openrouter.ai/api/v1", model: "anthropic/claude-opus-5.5" },
];
const CUSTOM = "custom";
const presetOf = (protocol: Protocol, baseUrl: string) =>
  PRESETS.find((p) => p.protocol === protocol && p.baseUrl === baseUrl.trim().replace(/\/+$/, ""))?.id ?? CUSTOM;

/** One line saying what is set: 「通义千问（阿里云百炼） · qwen3-vl-plus · 尾号 1234 · 每天 100 次」, or 「没开」. */
const summary = (a: AiSettings) => !a.configured ? "没开" :
  [PRESETS.find((p) => p.id === presetOf(a.provider ?? "anthropic", a.baseUrl ?? ""))?.name ?? PROTOCOL_NAME[a.provider ?? "anthropic"],
    a.model, `尾号 ${a.keyTail}`, `每天 ${a.dailyLimit} 次`].join(" · ");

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
  const [protocol, setProtocol] = useState<Protocol>(settings.provider ?? "anthropic");
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl ?? CLAUDE_URL);
  const [model, setModel] = useState(settings.model ?? "claude-opus-5-5");
  const [key, setKey] = useState("");
  const [effort, setEffort] = useState<"low" | "medium" | "high">((settings.effort as "low" | "medium" | "high" | null) ?? "low");
  const [daily, setDaily] = useState(String(settings.dailyLimit ?? 100));
  const [saving, setSaving] = useState(false);
  const preset = presetOf(protocol, baseUrl);
  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setProtocol(p.protocol); setBaseUrl(p.baseUrl); setModel(p.model);
  };
  const official = protocol === "anthropic" && baseUrl.trim().replace(/\/+$/, "") === CLAUDE_URL;
  const missing = (!settings.configured && !key.trim()) || !baseUrl.trim() || !model.trim();
  const save = async () => {
    if (missing || saving) return;
    setSaving(true);
    try {
      await orToast(async () => saved(await api<AiSettings>("/api/me/ai", { method: "PUT", body: {
        provider: protocol, key: key.trim() || null, baseUrl: baseUrl.trim(), model: model.trim(),
        effort: official ? effort : null, dailyLimit: Number(daily) || undefined,
      } })));
    } finally { setSaving(false); }
  };
  return (
    <form className={ui.formGrid} style={{ padding: "var(--space-3) var(--space-4)" }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className={ui.tiny} style={{ margin: 0 }}>设备卡在认不出的画面、常规关闭都没用时，把截图发给你自己的模型，让它指一个关闭或返回按钮。花勾玉、购买、奉纳、出售之类的一律不点。密钥加密存在服务器，只显示尾号。</p>
      <Row><Grow>常用服务</Grow><TextSelect label="常用服务" value={preset} onChange={pick}
        options={[...PRESETS.map((p) => [p.id, p.name] as [string, string]), [CUSTOM, "自定义"]]} /></Row>
      <Row><Grow>协议</Grow><TextSelect label="协议" value={protocol} onChange={setProtocol} options={PROTOCOLS} /></Row>
      <Field label="接口地址">
        <input type="url" spellCheck={false} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…" />
      </Field>
      <Field label="API 密钥">
        <PasswordInput autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)}
          placeholder={settings.configured ? `不改就留空（尾号 ${settings.keyTail}）` : ""} />
      </Field>
      <Field label="模型（要能看图）">
        <input type="text" spellCheck={false} value={model} onChange={(e) => setModel(e.target.value)}
          placeholder={PRESETS.find((p) => p.id === preset)?.hint ?? "模型名"} />
      </Field>
      {official && <Row><Grow>思考力度</Grow><TextSelect label="思考力度" value={effort} onChange={setEffort} options={EFFORTS} /></Row>}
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
