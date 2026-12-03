import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Message, ui } from "../../../components/ui";
import { Blank, Dot, Hero, Figure, IconButton, Skeleton, StatRow, Tile, type Hue, type StateTone } from "../../dev/kit";
import { navigate } from "../../../router";
import { ask } from "../../../components/Confirm";
import { toast } from "../../../components/Toast";
import { admin, type Code, type CodeFilter, type CodePage } from "../api";
import { failure } from "../failure";
import { CODE_STATUS, duration, shortCode, time, who } from "../format";
import { Generate } from "./Generate";
import { PlusIcon } from "../icons";
import { FilterChip, Pager, Search, Title } from "./parts";
import s from "./pages.module.css";

const DAYS: [CodeFilter["days"], string][] = [["", "全部"], [30, "30 天"], [90, "90 天"], [365, "365 天"], ["forever", "永久"]];

/** A code's color by how long it runs, and its status as a dot. */
const HUE = (days: number | null): Hue => days === null ? 5 : days <= 30 ? 1 : days <= 90 ? 3 : 4;
const DOT: Record<Code["status"], StateTone> = { unused: "ink", used: "ok", revoked: "none", expired: "none" };

/** 兑换码: how many were redeemed on the gradient card, the statuses as figures that filter, and the codes, newest first. Only a code's first characters are ever shown here. */
export function CodesPage() {
  const [filter, setFilter] = useState<CodeFilter>({ status: "all", batch: "", days: "", q: "" });
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<CodePage | null>(null);
  const [error, setError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const change = (next: Partial<CodeFilter>) => { setFilter((current) => ({ ...current, ...next })); setOffset(0); };
  const search = useCallback((q: string) => change({ q }), []);

  // Only the latest request's answer is shown: an older one arriving late (a slow search) is dropped.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    try { const next = await admin.codes(filter, offset); if (ticket === latest.current) { setPage(next); setError(""); } }
    catch (e) { if (ticket === latest.current) setError(failure(e)); }
  }, [filter, offset]);
  useEffect(() => { void load(); }, [load]);

  const revoke = async (code: Code) => {
    if (!await ask({ title: `作废 ${code.prefix ? `${code.prefix}…` : "这个码"}？`, body: "作废后不能再兑换", ok: "作废", danger: true })) return;
    try { await admin.revoke(code.id); toast("已作废", { tone: "ok" }); await load(); } catch (e) { toast(failure(e), { tone: "bad" }); }
  };
  const exportCsv = async () => {
    setExporting(true);
    try { await admin.exportCodes(filter); } catch (e) { toast(failure(e), { tone: "bad" }); } finally { setExporting(false); }
  };

  const counts = page?.counts; const stats = page?.stats;
  const none = page !== null && page.items.length === 0;
  const unfiltered = filter.status === "all" && !filter.batch && !filter.days && !filter.q;
  return (
    <>
      <Title aside={<>
        <IconButton icon="upload" className={s.exportButton} look="raised" label={exporting ? "导出中…" : "导出 CSV"} onClick={exportCsv} disabled={exporting} />
        <Button variant="primary" className={ui.large} onClick={() => setGenerating(true)}><PlusIcon />批量生成</Button>
      </>}>兑换码</Title>
      <Hero aria-label="兑换情况" className={s.hero}>
        <span className={s.heroMain}><span>已兑换</span><span className={s.heroBig}><b>{stats?.redeemed ?? "—"}</b>/ {stats?.issued ?? "—"} 个</span>
          <span className={s.heroBar}><span style={{ width: `${stats?.issued ? stats.redeemed / stats.issued * 100 : 0}%` }} /></span></span>
        <Figure value={stats?.redeemed7d ?? "—"} unit="个" label="近 7 天兑换" /><Figure value={stats?.unused ?? "—"} unit="个" label="还能兑换" />
      </Hero>
      <StatRow label="按状态看" value={filter.status} onChange={(status) => change({ status })}
        items={[["all", "全部", counts?.all], ["unused", "未用", counts?.unused, "ink"], ["used", "已用", counts?.used, "ok"], ["revoked", "作废", counts?.revoked, "none"], ["expired", "过期", counts?.expired, "none"]]} />
      <div className={s.filters}>
        <Search value={filter.q} onChange={search} placeholder="搜码、兑换人" />
        <FilterChip label="批次" value={filter.batch} onChange={(batch) => change({ batch })}
          options={[["", "全部"], ...(page?.batches ?? []).map((name): [string, string] => [name, name])]} />
        <FilterChip label="时长" value={filter.days} onChange={(days) => change({ days })} options={DAYS} />
      </div>
      <Message text={error} />
      {!page && !error && <Skeleton rows={8} />}
      {none && unfiltered && <Blank icon="ticket" title="还没有兑换码"><Button variant="primary" onClick={() => setGenerating(true)}>批量生成</Button></Blank>}
      {none && !unfiltered && <Blank icon="search" title="没有符合的码" />}
      {page && !none && <Card className={s.list}>
        {page.items.map((code) => (
          <div key={code.id} className={s.row}>
            <Tile icon="ticket" hue={code.status === "revoked" || code.status === "expired" ? 0 : HUE(code.days)} size={44} />
            <span className={s.rowText}><b className={s.rowCode}>{shortCode(code.prefix)}</b><span className={s.sub}>{[duration(code.days), code.batch, time(code.createdAt)].filter(Boolean).join(" · ")}</span></span>
            <span className={s.rowWho}>{code.redeemedBy && <>
              <button type="button" className={s.whoLink} onClick={() => navigate(`/admin/users?user=${encodeURIComponent(code.redeemedBy!.userId)}`)}>{who(code.redeemedBy)}</button><span className={s.sub}>{time(code.redeemedAt)}</span></>}</span>
            <span className={s.state}><Dot tone={DOT[code.status]} />{CODE_STATUS[code.status][0]}</span>
            {code.status === "unused" ? <IconButton icon="x" size={18} look="danger" label={`作废 ${shortCode(code.prefix)}`} onClick={() => void revoke(code)} />
              : code.redeemedBy ? <IconButton icon="next" size={18} label={`看兑换人 ${who(code.redeemedBy)}`} onClick={() => navigate(`/admin/users?user=${encodeURIComponent(code.redeemedBy!.userId)}`)} /> : <span className={s.noAction} />}
          </div>
        ))}
      </Card>}
      {page && <Pager offset={offset} total={page.total} onChange={setOffset} />}
      {generating && <Generate onClose={() => setGenerating(false)} onGenerated={() => void load()} />}
    </>
  );
}
