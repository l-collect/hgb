import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from "react";
import { join, ui } from "../../components/ui";
import k from "./kit.module.css";

/** What every workbench page is built from (UI v8): line icons, colored tiles, the gradient card on top, figures that filter. */

export const ICON = {
  back: "m15 6-6 6 6 6", next: "m9 6 6 6-6 6", down: "m6 9 6 6 6-6", x: "M6 6l12 12M18 6 6 18", plus: "M12 5v14M5 12h14", play: "M8 5.5v13l10-6.5z",
  check: "m5 12 5 5 9-10", bang: "M12 6v7M12 17v.5", dev: "m8 8-4 4 4 4M16 8l4 4-4 4", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  frame: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4", newframe: "M4 8V4h4M16 4h4v4M8 20H4v-4M18 14v8M14 18h8", full: "M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5", shrink: "M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5",
  phone: "M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 18h2",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13", edit: "M4 20h4L19 9l-4-4L4 16z", clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  house: "M4 11 12 4l8 7v9H4zM10 20v-5h4v5", swap: "M5 19 19 5M14 5h5v5M5 14v5h5", cross: "M4 12h16M12 4v16",
  team: "M9 5.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM3 19a6 6 0 0 1 12 0M16 7h5M18.5 4.5v5", heart: "M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.2C20 15 12 20 12 20z",
  moon: "M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z", star: "m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  map: "M9 5 4 7v12l5-2 6 2 5-2V5l-5 2zM9 5v12M15 7v12", power: "M12 4v8M7 6.5a7 7 0 1 0 10 0", shield: "M12 3.5 5 6v5.5c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z",
  gem: "M7 4h10l4 5-9 11L3 9zM3 9h18", ticket: "M4 8a2 2 0 0 0 0 8v2h16v-2a2 2 0 0 1 0-8V6H4z", list: "M8 6h12M8 12h12M8 18h12M4 6h.5M4 12h.5M4 18h.5",
  bag: "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2", flame: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-5 1-9z",
  tap: "M9 11V5.5a1.5 1.5 0 0 1 3 0V10l5 1.2a2 2 0 0 1 1.5 2.2L18 20h-7l-4.5-5.5a1.4 1.4 0 0 1 2-2z", wait: "M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8s8 3 8 8",
  fork: "M6 4v5a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v3M6 13v7M15.5 17.5 18 20l2.5-2.5", piece: "M10 5a2 2 0 1 1 4 0h5v5a2 2 0 1 1 0 4v5H5V5z", flag: "M6 21V4h11l-2 4 2 4H6",
  loop: "M4 11a7 7 0 0 1 12-4l3 3M20 13a7 7 0 0 1-12 4l-3-3M19 5v5h-5M5 19v-5h5", arrow: "M5 12h14M13 6l6 6-6 6", text: "M5 6V4h14v2M12 4v16M9 20h6",
  drop: "M12 4c4 5 6 7.5 6 10.5a6 6 0 0 1-12 0C6 11.5 8 9 12 4z", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.5", upload: "M12 19V6M6 12l6-6 6 6",
  undo: "M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2", eye: "M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4", user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20a7.5 7.5 0 0 1 15 0", copy: "M9 9h11v11H9zM15 9V4H4v11h5", sync: "M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5",
} as const;
export type IconName = keyof typeof ICON;
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={k.icon}><path d={ICON[name]} /></svg>;
}

/** A category's colors: 1 杏 · 2 粉 · 3 黄绿 · 4 薄荷 · 5 奶黄; 0 is grey. */
export type Hue = 0 | 1 | 2 | 3 | 4 | 5;
/** A round block in the category's light color with its icon. [on]: it lies on a gradient card, so its ground is the surface. */
export function Tile({ icon, hue, size = 40, on }: { icon: IconName; hue: Hue; size?: number; on?: boolean }) {
  return <span aria-hidden="true" className={join(k.tile, ui[`k${hue}`], on && k.onHero)} style={{ width: size, height: size }}><Icon name={icon} size={Math.round(size * .5)} /></span>;
}
/** A state to notice: a solid block in the state's color with its sign. */
export function Sign({ tone, size = 28 }: { tone: "ok" | "warn" | "bad"; size?: number }) {
  return <span aria-hidden="true" className={join(ui.statusTile, ui[`statusTile_${tone}`])} style={{ width: size, height: size }}><Icon name={tone === "ok" ? "check" : tone === "warn" ? "bang" : "x"} size={Math.round(size * .57)} /></span>;
}
export type StateTone = "ok" | "bad" | "warn" | "ink" | "none";
/** A state as a dot and a word. */
export function State({ tone, children }: { tone: StateTone; children: ReactNode }) { return <span className={k.state} data-tone={tone}><Dot tone={tone} />{children}</span>; }
export function Dot({ tone, label }: { tone: StateTone; label?: string }) { return <span className={k.dot} data-tone={tone} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />; }

/** The page's one gradient card (1: 杏→粉, 2: 薄荷→奶黄) with a wave under what it says. */
export function Hero({ look = 1, className, children, ...rest }: HTMLAttributes<HTMLElement> & { look?: 1 | 2 }) {
  return (
    <section className={join(look === 1 ? ui.hero : ui.hero2, k.hero, className)} {...rest}>
      <svg aria-hidden="true" viewBox="0 0 800 120" preserveAspectRatio="none" className={k.wave}><path d="M0 70 C140 20 260 110 420 66 S680 24 800 58 V120 H0z" /></svg>
      {children}
    </section>
  );
}
/** A large figure with its unit, and what it counts under it. */
export function Figure({ value, unit, label }: { value: ReactNode; unit?: ReactNode; label?: ReactNode }) {
  return <span className={k.figure}><span className={k.figureLine}><b>{value}</b>{unit}</span>{label && <span className={k.figureLabel}>{label}</span>}</span>;
}
/** Figures that are also the filter: the one pressed is black. */
export function StatRow<T extends string>({ label, items, value, onChange }: { label: string; items: [id: T, name: string, count: number | undefined, tone?: StateTone][]; value: T; onChange: (id: T) => void }) {
  return <div role="group" aria-label={label} className={k.stats} style={{ "--n": items.length } as CSSProperties}>
    {items.map(([id, name, count, tone]) => <button key={id} type="button" aria-pressed={value === id} className={k.stat} onClick={() => onChange(id)}>
      <span className={k.statTop}><b>{count ?? "—"}</b>{tone && <Dot tone={value === id ? "none" : tone} />}</span><span className={k.statName}>{name}</span></button>)}
  </div>;
}
/** Category pills in their own light colors; pressed again, the filter is off. */
export function HuePills({ label, items, value, onChange }: { label: string; items: [id: string, name: string, hue: Hue][]; value: string; onChange: (id: string) => void }) {
  return <div role="group" aria-label={label} className={k.pills}>
    {items.map(([id, name, hue]) => <button key={id} type="button" aria-pressed={value === id} className={join(k.pill, ui[`k${hue}`])} onClick={() => onChange(value === id ? "" : id)}>{name}</button>)}
  </div>;
}
export function SearchBox({ value, onChange, label, hint, inputRef }: { value: string; onChange: (v: string) => void; label: string; hint?: string; inputRef?: React.Ref<HTMLInputElement> }) {
  return <label className={k.search}><Icon name="search" size={18} /><input ref={inputRef} type="search" aria-label={label} placeholder={hint ?? label} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}
/** Thin segments, one a step or line: how each went. */
export function Bars({ items }: { items: (StateTone | "done")[] }) {
  return <span aria-hidden="true" className={k.bars}>{items.map((t, i) => <span key={i} data-tone={t} />)}</span>;
}
/** A round button that is only an icon; [label] says it. */
export function IconButton({ icon, label, look, size = 20, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; look?: "raised" | "sunken" | "danger" | "primary"; size?: number }) {
  return <button type="button" aria-label={label} title={label} className={join(k.iconButton, className)} data-look={look} {...rest}><Icon name={icon} size={size} /></button>;
}
/** Nothing here, not read, not allowed: one line and what to do. */
export function Blank({ title, icon, children }: { title: string; icon?: IconName; children?: ReactNode }) {
  return <div role="status" className={k.blank}>{icon && <Tile icon={icon} hue={0} size={56} />}<b>{title}</b>{children}</div>;
}
export function Skeleton({ rows = 6 }: { rows?: number }) {
  return <div role="status" aria-label="加载中" className={k.skeleton}>{Array.from({ length: rows }, (_, i) => <span key={i} style={{ width: `${[62, 88, 74, 92, 56, 80][i % 6]}%` }} />)}</div>;
}

/** A task's icon, by its id (the game's own tasks) or its category; and its category's color. */
const TASK_ICON: Record<string, IconName> = { "daily-activities": "moon", "daily-tour": "clock", duel: "swap", "explore-chapter": "map", "game-lifecycle": "power", "guild-evening": "house", "realm-breach": "shield",
  "shikigami-foster": "heart", "soul-farming": "gem", "spirit-realm": "star", "team-farming": "team", "version-event": "flame", "wanted-quests": "ticket", "weekly-challenges": "cross", "weekly-routine": "bag" };
const CATEGORY_ICON: Record<string, IconName> = { daily: "clock", weekly: "bag", battle: "swap", guild: "house", event: "flame", account: "user" };
const CATEGORY_HUE: Record<string, Hue> = { daily: 1, battle: 2, soul: 3, event: 4 };
export const taskIcon = (id: string, category?: string): IconName => TASK_ICON[id] ?? CATEGORY_ICON[category ?? ""] ?? "list";
export const categoryHue = (category?: string): Hue => CATEGORY_HUE[category ?? ""] ?? 0;
