import { useEffect, useRef, useState } from "react";
import { Link, navigate, useQuery } from "../../router";
import { dev, type SettingUse } from "./api";
import { devPaths, useDev } from "./context";
import { snippets, str, tasks } from "./model";
import { placeText, typeName } from "./config/fields";
import { ConfigForm } from "./config/ConfigForm";
import { NewConfigDialog } from "./config/NewConfigDialog";
import { PlayerPreview } from "./config/Preview";
import { useTestValues } from "./config/testValues";
import { Blank, categoryHue, Dot, Figure, Hero, Icon, taskIcon, Tile, type Hue, type IconName } from "./kit";
import { findUses, standingOf } from "./config/UsesView";
import { wbPaths } from "./wb";
import w from "./Wb.module.css";
import c from "./Config.module.css";

export { findUses } from "./config/UsesView";

/** A setting's picture and color, by how the player sets it. */
const LOOK: Record<string, [IconName, Hue]> = { SWITCH: ["power", 4], SINGLE_CHOICE: ["list", 1], MULTI_CHOICE: ["check", 2], NUMBER: ["sliders", 5], RANGE: ["sliders", 5], TIME: ["clock", 3], DATE: ["clock", 3], TEXT: ["text", 1] };

/** 配置项: the task's card, its settings as cards | the selected one's whole form (config/ConfigForm) | what the player sees, with the test values a trial takes. */
export function ConfigPage({ id }: { id: string }) {
  const { draft, game } = useDev();
  const [pick, setPick] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  // ?field=<id> (the editor's 去配置项) opens on that setting.
  const wanted = useQuery().get("field");
  useEffect(() => { if (wanted) setPick(wanted); }, [wanted]);
  const test = useTestValues(id);
  const task = draft ? tasks(draft.body).find((x) => x.id === id) : undefined;
  // Where the server's check says each setting is read (it compiles the scripts, so it sees every {x}); null until it
  // answers, or when it is an older server: then the scripts are read here.
  const [served, setServed] = useState<SettingUse[] | null>(null);
  const body = draft?.body;
  // The whole draft goes up (the task's scripts read snippets and the game's library), so once per revision of it,
  // a moment after the last change; the same revision read back again keeps the answer it has.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    const key = JSON.stringify([game, draft?.revision, id]);
    if (!body || !task) { asked.current = null; setServed(null); return; }
    if (asked.current === key) return;
    asked.current = null; setServed(null);
    let live = true;
    const timer = setTimeout(() => {
      dev.check({ bundle: body, task: id, measure: false }).then((r) => { if (live) { asked.current = key; setServed(r.settingUses ?? null); } }, () => undefined);
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [body, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!draft || !task) return <Blank icon="sliders" title="草稿里没有这个任务" />;
  const fields = task.fields;
  const current = fields.find((x) => String(x.id) === pick) ?? fields[0];
  const lib = snippets(draft.body);
  const readBy = new Set(fields.map((x) => x.stepId).filter(Boolean)).size || task.steps.filter((st) => fields.some((x) => JSON.stringify(st).includes(`设置.${String(x.id)}`) || JSON.stringify(st).includes(`{${String(x.id)}`))).length;
  /** Medium and narrow: the form is under the list; the one chosen comes into view. */
  const choose = (fid: string) => { setPick(fid); if (form.current && form.current.getBoundingClientRect().top > 400) setTimeout(() => form.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); };
  return (
    <>
      <Hero className={c.hero} aria-label={`${task.name}的配置项`}>
        <Link to={devPaths.task(id)} className={c.back} aria-label={`回${task.name}`}><Icon name="back" /></Link>
        <Tile icon={taskIcon(id, str(task.raw.category))} hue={categoryHue(str(task.raw.category))} size={44} on />
        <span className={w.heroText}><span>{task.name}</span><b>配置项</b></span>
        <Figure value={fields.length} unit="项" label={readBy ? `${readBy} 步在用` : "没有步骤在用"} />
        <button type="button" className={`${w.btn} ${w.raised}`} onClick={() => setAdding(true)}><Icon name="plus" size={18} />配置项</button>
      </Hero>
      <div className={c.layout}>
        <nav aria-label="配置项" className={c.nav}>
          {fields.map((x) => { const tone = standingOf(x, fields, findUses(task.raw, task.steps, lib, String(x.id), id, served)); const [icon, hue] = LOOK[String(x.widget)] ?? ["sliders", 1];
            return <button key={String(x.id)} type="button" className={c.field} aria-current={x === current ? "true" : undefined} style={{ marginLeft: x.visibleWhen ? 16 : undefined }} onClick={() => choose(String(x.id))}>
              <Tile icon={icon} hue={hue} /><span className={c.fieldText}><b>{str(x.label)}</b><span>{placeText(x, task.steps)} · {typeName(x.widget)}</span></span>
              {tone && <Dot tone={tone} label={tone === "bad" ? "用法有错" : "有没处理的值"} />}
            </button>; })}
          {!fields.length && <div className={w.empty}>还没有</div>}
        </nav>
        <div ref={form} className={c.formWrap}>
        {current ? <ConfigForm key={String(current.id)} inline taskId={id} fieldId={String(current.id)} onSaved={(next) => setPick(next)} onDeleted={() => setPick(null)} />
          : <Blank icon="sliders" title="还没有配置项" />}</div>

        <aside aria-label="玩家看到的" className={c.aside}>
          <div className={`${w.card} ${c.preview}`}><h2 className={c.asideTitle}>玩家看到的</h2>
            <PlayerPreview fields={fields} steps={task.steps} values={test.values} onChange={(fid, v) => test.set(fid, v)} />
          </div>
          {Object.keys(test.own).length > 0 && <button type="button" className={`${w.btn} ${w.raised}`} onClick={test.reset}><Icon name="undo" size={18} />恢复默认</button>}
          <button type="button" className={`${w.btn} ${w.primary} ${c.go}`} onClick={() => navigate(`${wbPaths.task(id)}?values=${encodeURIComponent(JSON.stringify(test.trial))}`)}><Icon name="play" size={18} />拿去试跑</button>
        </aside>
      </div>
      {adding && <NewConfigDialog taskId={id} onDone={(fid) => { setAdding(false); if (fid) setPick(fid); }} />}
    </>
  );
}
