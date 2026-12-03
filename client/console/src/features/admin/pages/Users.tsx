import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, join, Message, SegmentTabs, ui } from "../../../components/ui";
import { Blank, Hero, Skeleton, Tile } from "../../dev/kit";
import { navigate, useQuery } from "../../../router";
import { admin, type Tier, type UserDetail, type UserFilter, type UserPage } from "../api";
import { failure } from "../failure";
import { dateInput, day, endOfDay, expiry, MAX_DAYS, since, time, who } from "../format";
import { Pager, Search, Title } from "./parts";
import s from "./pages.module.css";

/** 用户: how many are Pro on the gradient card with the tiers, the people, and the chosen person's detail on the right (?user=). */
export function UsersPage({ me }: { me: string }) {
  const [filter, setFilter] = useState<UserFilter>({ tier: "all", q: "" });
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<UserPage | null>(null);
  const [error, setError] = useState("");
  const chosen = useQuery().get("user");
  // Medium and narrow, the detail sits under the list: a row tapped there brings it into view (at once when motion is reduced).
  const side = useRef<HTMLDivElement>(null);
  const tapped = useRef(false);
  useEffect(() => {
    if (!chosen || !tapped.current) return;
    tapped.current = false;
    if (!matchMedia("(max-width: 1023px)").matches) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    side.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }, [chosen]);
  const change = (next: Partial<UserFilter>) => { setFilter((current) => ({ ...current, ...next })); setOffset(0); };
  const search = useCallback((q: string) => change({ q }), []);

  // Only the latest request's answer is shown: an older one arriving late (a slow search) is dropped.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    try { const next = await admin.users(filter, offset); if (ticket === latest.current) { setPage(next); setError(""); } }
    catch (e) { if (ticket === latest.current) setError(failure(e)); }
  }, [filter, offset]);
  useEffect(() => { void load(); }, [load]);

  const counts = page?.counts;
  return (
    <>
      <Title>用户</Title>
      <Hero look={2} aria-label="档位" className={s.hero}>
        <span className={s.heroMain}><span>{PRO}</span><span className={s.heroBig}><b>{counts?.pro ?? "—"}</b>/ {counts?.all ?? "—"} 人</span>
          <span className={s.heroBar}><span style={{ width: `${counts?.all ? counts.pro / counts.all * 100 : 0}%` }} /></span></span>
        <div className={s.heroSeg}><SegmentTabs label="按档位看" value={filter.tier} onChange={(tier) => change({ tier })} items={[["all", `全部 ${counts?.all ?? ""}`], ["pro", `${PRO} ${counts?.pro ?? ""}`], ["free", `${FREE} ${counts?.free ?? ""}`]]} /></div>
      </Hero>
      <div className={s.filters}><Search value={filter.q} onChange={search} placeholder="搜邮箱、GitHub" /></div>
      <Message text={error} />
      <div className={s.split}>
        <div className={s.splitMain}>
          {!page && !error && <Skeleton rows={6} />}
          {page && page.items.length === 0 && <Blank icon="user" title="没有用户" />}
          {page && page.items.length > 0 && <Card className={s.list}>
            {page.items.map((user) => (
              <button key={user.id} type="button" className={join(s.row, user.id === chosen && s.rowOn)} aria-current={user.id === chosen ? "true" : undefined}
                onClick={() => { tapped.current = true; navigate(`/admin/users?user=${encodeURIComponent(user.id)}`, { replace: true }); }}>
                <Face user={user} />
                <span className={s.rowText}><span className={s.rowName}>{who(user)}</span>
                  <span className={s.sub}>{[user.email && user.githubLogin ? `gh:${user.githubLogin}` : "", `${user.devices} 台设备`, `${user.accounts} 个号`, `${user.plans} 个计划`, `${day(user.createdAt)} 注册`].filter(Boolean).join(" · ")}</span></span>
                <TierPill tier={user.tier} until={user.tier === "PRO" ? user.proExpiresAt == null ? "永久" : expiry(user) : ""} />
              </button>
            ))}
          </Card>}
          {page && <Pager offset={offset} total={page.total} onChange={setOffset} />}
        </div>
        <div ref={side} className={s.side}>{chosen ? <Detail key={chosen} id={chosen} self={chosen === me} onSaved={() => void load()} /> : <Blank icon="user" title="点一个人看详情" />}</div>
      </div>
    </>
  );
}

/** The two tiers, named the same in the tabs, the table and the detail. */
const PRO = "Cloud Pro"; const FREE = "免费";
const TierPill = ({ tier, until }: { tier: Tier; until?: string }) => <span className={s.tierBox}><span className={join(s.tier, tier === "PRO" && s.tierPro)}>{tier === "PRO" ? PRO : FREE}</span>{until && <span className={s.sub}>{until}</span>}</span>;
/** The first letter on the person's own light color. */
function Face({ user, size = 44 }: { user: { id: string; email: string | null; githubLogin: string | null }; size?: number }) {
  const hue = [...user.id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 5 + 1;
  return <span aria-hidden="true" className={join(s.face, ui[`k${hue}`])} style={{ width: size, height: size }}>{(user.email ?? user.githubLogin ?? "?").slice(0, 1).toUpperCase()}</span>;
}

/** One person: change their tier by hand (免费 / Pro, 永久 or until a day), then their redeems and changes, newest first. */
function Detail({ id, self, onSaved }: { id: string; self: boolean; onSaved: () => void }) {
  const [user, setUser] = useState<UserDetail | null>(null);
  const [error, setError] = useState("");
  const [tier, setTier] = useState<Tier>("FREE");
  const [forever, setForever] = useState<"forever" | "until">("forever");
  const [until, setUntil] = useState(() => dateInput(Date.now() + 30 * 86400000));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");

  const show = (next: UserDetail) => {
    setUser(next); setTier(next.tier);
    setForever(next.tier === "PRO" && next.proExpiresAt != null ? "until" : "forever");
    if (next.tier === "PRO" && next.proExpiresAt != null) setUntil(dateInput(next.proExpiresAt));
  };
  useEffect(() => { admin.user(id).then(show).catch((e) => setError(failure(e))); }, [id]);

  const save = async () => {
    setBusy(true); setError(""); setSaved("");
    try {
      show(await admin.setTier(id, tier, tier === "PRO" && forever === "until" ? endOfDay(until) : null));
      setSaved("已保存"); onSaved();
    } catch (e) { setError(failure(e)); } finally { setBusy(false); }
  };

  if (!user) return <Card>{error ? <Message text={error} /> : <Skeleton rows={4} />}</Card>;
  const changed = tier !== user.tier || tier === "PRO" && (forever === "until" ? user.proExpiresAt == null || until !== dateInput(user.proExpiresAt) : user.proExpiresAt != null);
  return (
    <Card className={s.detail}>
      <div className={s.detailHead}><Face user={user} size={56} /><span><b>{who(user)}</b><span>注册 {day(user.createdAt)} · 最近活跃 {since(user.lastSeenAt)}</span></span></div>
      <div className={s.nums}>{([["设备", user.devices], ["游戏号", user.accounts], ["计划", user.plans]] as const).map(([t, n]) => <span key={t}><b>{n}</b>{t}</span>)}</div>
      <fieldset className={s.fields} disabled={self}>
        <legend className="visually-hidden">改档位</legend>
        <SegmentTabs label="档位" value={tier} onChange={setTier} items={[["FREE", FREE], ["PRO", PRO]]} />
        {tier === "PRO" && <SegmentTabs label="到期" value={forever} onChange={setForever} items={[["forever", "永久"], ["until", "指定日期"]]} />}
        {tier === "PRO" && forever === "until" && <label className={s.dateField}>到期日<input type="date" className={s.input} value={until} min={dateInput(Date.now())} max={dateInput(Date.now() + MAX_DAYS * 86400000)} onChange={(e) => setUntil(e.target.value)} /></label>}
      </fieldset>
      {/* One's own tier (refused by the server too): the button stays focusable so a screen reader still hears why it does nothing. */}
      <Button variant="primary" className={join(ui.large, self && s.inert)} aria-disabled={self || undefined} onClick={self ? undefined : save}
        disabled={busy || !self && !changed || (tier === "PRO" && forever === "until" && !until)}>{self ? "不能改自己" : busy ? "保存中…" : "保存"}</Button>
      <Message text={error || saved} ok={!error} />
      <section className={s.history} aria-label="兑换与改动"><b>兑换与改动</b>
        {user.history.length === 0 && <span className={s.muted}>还没有记录</span>}
        {user.history.map((entry, i) => (
          <div key={i} className={s.historyRow}><Tile icon={entry.kind === "redeem" ? "ticket" : "edit"} hue={entry.kind === "redeem" ? 1 : 4} size={36} /><span>{entry.text}</span><span className={s.sub}>{time(entry.at)}</span></div>
        ))}</section>
    </Card>
  );
}
