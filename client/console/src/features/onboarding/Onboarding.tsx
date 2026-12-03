import { useNextPlan } from "../../components/Hero";
import { join, ui } from "../../components/ui";
import { Figure, Icon, Tile, type Hue, type IconName } from "../dev/kit";
import s from "./Onboarding.module.css";

/** Where the App is downloaded: this deployment's latest release (the link 我的 uses too). */
export const APP_DOWNLOAD = `https://github.com/${import.meta.env.VITE_CODE_REPO}/releases/latest`;

const DOWNLOAD = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v10M8 10l4 4 4-4M5 19h14" /></svg>;

/**
 * 新手引导: with no device yet, what the 任务, 账号 and 设备 pages show first, as the page's gradient card — the first of
 * three steps and a phone, then the steps. The device appears here once the App signs in with this account. On a page that shows
 * [NextPlanHero] for [nextPlanGame] (its game, "" for every game) and has a next plan, it is a plain white card instead:
 * one hero card per page.
 */
export function InstallAppCard({ className, nextPlanGame }: { className?: string; nextPlanGame?: string }) {
  const next = useNextPlan(nextPlanGame || undefined);
  const plain = nextPlanGame !== undefined && !!next;
  return (
    <section aria-label="新手引导" className={join(s.page, className)}>
      <div className={join(plain ? s.plain : ui.hero, s.card)}>
        {!plain && <svg aria-hidden="true" viewBox="0 0 800 120" preserveAspectRatio="none" className={s.wave}><path d="M0 70 C140 20 260 110 420 66 S680 24 800 58 V120 H0z" /></svg>}
        <span className={s.text}>
          <Figure value="0" unit="/ 3 步" />
          <b className={s.title}>在手机上装护肝宝</b>
          <a className={join(ui.button, ui.primary, ui.large, s.button)} href={APP_DOWNLOAD} target="_blank" rel="noreferrer">{DOWNLOAD}下载 App</a>
        </span>
        <span aria-hidden="true" className={s.phone}><span><Tile icon="phone" hue={1} size={52} /><i /><b /></span></span>
      </div>
      <ol className={s.steps}>{STEPS.map(([icon, hue, name], i) => <li key={name} data-now={i === 0 ? "true" : undefined}><Tile icon={icon} hue={hue} size={44} /><span><b>{name}</b><span>{i ? "等会儿" : "现在做"}</span></span>{i === 0 && <Icon name="arrow" size={18} />}</li>)}</ol>
    </section>
  );
}
const STEPS: [IconName, Hue, string][] = [["phone", 1, "装 App"], ["user", 4, "用这个账号登录"], ["shield", 5, "按提示开权限"]];
