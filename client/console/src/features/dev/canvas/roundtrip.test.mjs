// 画板 round trip over every task script: read → (no change) → write must give the same text, character for character;
// and the edits the board makes must change only the lines they touch.
// Run: node src/features/dev/canvas/roundtrip.test.mjs [tasks repo dir]   (from client/console)
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";

const repo = process.argv[2] ?? "/Users/liuchunlang/hgb/hgb-tasks";
const server = await createServer({ configFile: false, logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
// The router reads the page's address as it loads: none here.
globalThis.location ??= { pathname: "/", search: "", hash: "", href: "http://localhost/" };
globalThis.window ??= { addEventListener() {}, location: globalThis.location, innerWidth: 1280 };
const load = (path) => server.ssrLoadModule(new URL(path, import.meta.url).pathname);
const m = await load("./script.ts");
const use = await load("../settingUse.ts"), uses = await load("../config/uses.ts"), catalog = await load("./catalog.ts"), words = await load("../sentence.tsx"), layout = await load("../layout.ts"), graph = await load("./graph.ts");

/** Every script: each step of a task file (the lines under `=== id: name ===`, without its [..] header lines) and each snippet file. */
function scripts() {
  const out = [];
  const games = join(repo, "games");
  for (const game of readdirSync(games)) {
    const tasks = join(games, game, "tasks"), snips = join(games, game, "snippets");
    if (existsSync(tasks)) for (const f of readdirSync(tasks).filter((x) => x.endsWith(".hgb"))) {
      const text = readFileSync(join(tasks, f), "utf8");
      const parts = text.split(/^=== .* ===$/m).slice(1);
      parts.forEach((p, i) => {
        const body = p.split("\n").slice(1);
        while (body.length && /^\[[^\]]+\]/.test(body[0])) body.shift();
        out.push({ name: `${game}/tasks/${f}#${i + 1}`, text: body.join("\n") });
      });
    }
    if (existsSync(snips)) for (const f of readdirSync(snips).filter((x) => x.endsWith(".hgb")))
      out.push({ name: `${game}/snippets/${f}`, text: readFileSync(join(snips, f), "utf8") });
  }
  return out;
}

const fails = [];
let lines = 0, stmts = 0, raw = 0, errors = 0, edits = 0;
const rawWords = new Map();
const fail = (name, what) => { if (fails.length < 40) fails.push(`${name}: ${what}`); else fails.length++; };
const all = scripts();
for (const { name, text } of all) {
  lines += text.split("\n").length;
  const doc = m.read(text);
  if (doc.error) { errors++; fail(name, `读不成树：第 ${doc.error.line} 行 ${doc.error.reason}`); continue; }
  // 1. Unchanged, written back the same.
  if (m.write(doc) !== text) fail(name, "写回和原文不一致");
  // 2. Every statement once, in order; every line with code is a statement.
  const order = m.walkOrder(doc);
  if (order.some((n, i) => i && n <= order[i - 1])) fail(name, "语句顺序乱了");
  const codeLines = text.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => m.splitLine(l).code.trim()).map(([n]) => n);
  if (codeLines.join() !== order.join()) fail(name, "有行没读成语句");
  for (const s of m.allStmts(doc)) {
    stmts++;
    if (s.kind === "raw") { raw++; rawWords.set(s.word, (rawWords.get(s.word) ?? 0) + 1); }
    const rawLine = doc.lines[s.line - 1];
    const { code } = m.splitLine(rawLine);
    // 3. Every field the drawer edits, set to what it is, leaves the line as it was.
    const same = (label, x) => { if (x !== code) fail(name, `L${s.line} ${label} 改回原值后变了：${code} → ${x}`); };
    for (const l of m.limits(code)) same(`最多…${l.unit}`, m.setLimit(code, l.unit, l.value));
    const r = m.regionOf(code); if (r) same("区域", m.setRegion(code, r.value));
    const c = m.condOf(s, code); if (c) { same("条件", m.putSpan(code, c, c.value)); const one = m.oneCond(c.value); if (one) same("单个条件", m.putSpan(code, c, m.writeCond(one))); }
    if (s.kind === "tap" || s.kind === "drag") { const t = m.targetOf(code); if (!t) fail(name, `L${s.line} 没认出目标`); else if (t.one) same("目标", m.putSpan(code, t, m.writeCond(t.one))); }
    if ((s.kind === "wait" || s.kind === "if" || s.kind === "case" && s.parent.kind === "cases" && s.word !== "其他") && !c) fail(name, `L${s.line} 没认出条件：${code}`);
    const q = m.quotedOf(code); if (q) same("文字", m.setQuoted(code, q.value));
    if (["go", "use", "reset", "flag", "clause", "flow"].includes(s.kind)) { const a = m.argOf(code); if (a) same("参数", m.setArg(code, a.value)); }
    if (s.kind === "pause") { const x = m.secondsOf(code); if (x) same("秒数", m.setSeconds(code, x.value)); }
    if (m.withCode(rawLine, code) !== rawLine) fail(name, `L${s.line} 缩进或注释没保住`);
    // 4. Edits touch only their lines: removing a statement takes exactly its lines; a copy adds exactly them.
    if (s.kind !== "else") {
      edits++;
      const before = text.split("\n");
      const removed = m.remove(text, s.line).split("\n");
      const expect = [...before.slice(0, m.leadOf(doc, s) - 1), ...before.slice(s.end)];
      if (removed.join("\n") !== expect.join("\n")) fail(name, `删 L${s.line} 动了别的行`);
      if (s.kind !== "case") {
        const dup = m.duplicate(text, s.line).text.split("\n");
        const want = [...before.slice(0, s.end), ...before.slice(s.line - 1, s.end), ...before.slice(s.end)];
        if (["flow", "clause", "overflow"].includes(s.kind) || s.parent?.kind === "scan") { if (dup.join("\n") !== text) fail(name, `L${s.line} 不该能复制`); }
        else if (dup.join("\n") !== want.join("\n")) fail(name, `复制 L${s.line} 动了别的行`);
        // Put back where it was (after the line before it, or first in its block) gives the same text.
        const parent = s.parent;
        const siblings = parent ? (parent.else && parent.else.children.includes(s) ? parent.else.children : parent.children) : doc.roots;
        const i = siblings.indexOf(s);
        const place = i > 0 ? { kind: "after", line: siblings[i - 1].line }
          : { kind: "first", parent: parent ? (parent.kind === "else" ? parent.parent.line : parent.line) : null, branch: parent?.kind === "else" ? "else" : "children" };
        const back = m.move(text, s.line, place);
        if (!back.line) fail(name, `L${s.line} 移不回原处`);
        else if (back.text !== text) fail(name, `把 L${s.line} 移回原处后变了`);
      }
      // 5. A new line after it: one line more, all others the same.
      if (s.kind !== "case") {
        // Under a 流程 (and in a phase snippet) only its own lines go in: 标志 there, a 阶段 at a phase snippet's top, else a pause.
        const line = s.parent?.kind === "flow" ? "标志 新标志" : s.kind === "clause" ? "阶段 新 页.元素" : s.kind === "flow" || !s.parent && doc.roots.some((r) => r.kind === "flow") ? "结果 \"x\"" : "等 1秒";
        const added = m.insert(text, { kind: "after", line: s.line }, [line]);
        const a = added.text.split("\n");
        const back = [...a.slice(0, added.line - 1), ...a.slice(added.line)];
        if (back.join("\n") !== text || a[added.line - 1]?.trim() !== line) fail(name, `在 L${s.line} 后插入动了别的行`);
        else if (m.read(added.text).error) fail(name, `在 L${s.line} 后插入后读不成树`);
      }
    }
  }
}
// Cases found in review: each edit's exact result.
const at = (text, line, place) => m.move(text, line, place).text;
const field = { id: "mode", widget: "SINGLE_CHOICE", options: [{ value: "a", label: "甲" }, { value: "b", label: "乙" }] };
const rounds = { id: "rounds", widget: "NUMBER", minimum: 1, maximum: 30, step: 1, recommended: 10 };
const lint = (text, fields = [field, rounds]) => use.lintSettings(text, fields).map((x) => `${x.severity[0]}${x.line}`).join();
const cases = [
  ["分情况：在最后一支后面加一支（同级，不进这一支里面）", () => m.insert("分情况\n  甲 页.a\n    点 页.a\n  乙 页.b\n    点 页.b\n等 1秒", { kind: "after", line: 4 }, ["其他"]).text,
    "分情况\n  甲 页.a\n    点 页.a\n  乙 页.b\n    点 页.b\n  其他\n等 1秒"],
  ["分情况：一支的第一句之前插入", () => m.insert("分情况\n  甲 页.a\n    点 页.a\n  乙 页.b", { kind: "first", parent: 2, branch: "children" }, ["等 1秒"]).text,
    "分情况\n  甲 页.a\n    等 1秒\n    点 页.a\n  乙 页.b"],
  ["空的一支：插进这一支", () => m.insert("分情况\n  开 设置.x = 开\n  关 设置.x = 关\n等 1秒", { kind: "first", parent: 2, branch: "children" }, ["等 2秒"]).text,
    "分情况\n  开 设置.x = 开\n    等 2秒\n  关 设置.x = 关\n等 1秒"],
  ["搬动：上方第 0 列注释不把语句带出块外", () => at("如果 页.x\n# note\n  点 页.a\n  点 页.b\n反复 最多 3 次\n  等 1秒", 3, { kind: "first", parent: 5, branch: "children" }),
    "如果 页.x\n  点 页.b\n反复 最多 3 次\n  # note\n  点 页.a\n  等 1秒"],
  ["搬动：Tab 缩进的注释", () => at("反复 最多 3 次\n\t# tab\n  点 页.a\n  等 1秒\n等 2秒", 3, { kind: "after", line: 5 }),
    "反复 最多 3 次\n  等 1秒\n等 2秒\n# tab\n点 页.a"],
  ["搬动：只有一句时放回开头，空行和注释不动", () => at("\n# 说明\n\n流程 名 最多 1 局 最长 5分钟\n  标志 x\n", 4, { kind: "first", parent: null, branch: "children" }), "\n# 说明\n\n流程 名 最多 1 局 最长 5分钟\n  标志 x\n"],
  ["只有注释的脚本插第一句：不多空行、末尾换行保留", () => m.insert("# hello\n", { kind: "top" }, ["等 1秒"]).text, "# hello\n等 1秒\n"],
  ["CRLF 的脚本插入后仍是 CRLF", () => m.insert("等 1秒\r\n如果 页.x\r\n  点 页.a\r\n", { kind: "first", parent: 2, branch: "else" }, ["点 页.b"]).text,
    "等 1秒\r\n如果 页.x\r\n  点 页.a\r\n否则\r\n  点 页.b\r\n"],
  ["反复的第二支写成 用完", () => m.insert("反复 最多 3 次\n  点 页.a\n等 1秒", { kind: "first", parent: 1, branch: "else" }, ["停下 \"x\""]).text, "反复 最多 3 次\n  点 页.a\n用完\n  停下 \"x\"\n等 1秒"],
  ["流程下面放不进语句，阶段里放得进", () => [m.insert("流程 名\n  标志 x", { kind: "after", line: 2 }, ["点 页.a"]).line, m.insert("流程 名\n  标志 x", { kind: "first", parent: 2, branch: "children" }, ["点 页.a"]).line,
    m.insert("流程 名\n  阶段 甲 页.a\n    点 页.a", { kind: "first", parent: 2, branch: "children" }, ["等 1秒"]).line, m.move("流程 名\n  阶段 甲 页.a\n    点 页.a\n    点 页.b", 3, { kind: "after", line: 2 }).line].join(), "0,0,3,0"],
  ["引号：“” 留在 \"…\" 里", () => m.setQuoted("结果 \"旧\"", "没看到“领取”"), "结果 \"没看到“领取”\""],
  ["引号：收不住的那个引号去掉", () => m.setQuoted("结果 “旧”", "a”b\"c"), "结果 “ab\"c”"],
  ["原因只改最后那句", () => m.setQuoted("结束 没体力 \"取消\"@弹窗 \"体力不足\"", "没了"), "结束 没体力 \"取消\"@弹窗 \"没了\""],
  ["反复：次数写在 直到 前面", () => m.setLimit("反复 直到 页.a", "次", "3"), "反复 最多 3 次 直到 页.a"],
  ["去掉 最多 N 次，计 一起去掉", () => m.setLimit("点 页.a 最多 3 次 计 名 最多 5秒", "次", null), "点 页.a 最多 5秒"],
  ["带空格的 {x | 3}", () => m.setLimit("反复 最多 {x | 3} 次", "次", "5"), "反复 最多 5 次"],
  ["等 的两种写法", () => ["等 2秒", "等 {p|2} 秒", "等 页.a 最多 2秒", "等 \"3秒\"@区"].map(m.isPause).join(), "true,true,false,false"],
  ["条件：阶段到可停为止", () => m.condOf({ kind: "clause", word: "阶段" }, "阶段 甲 页.a 且 没 \"x\"@区 可停 最多 6 次").value, "页.a 且 没 \"x\"@区"],
  ["旧写法都认不出", () => m.read("等待 2秒\n长等待 300秒\n如果看到 页.a\n  等 1秒\n如果有 页.a\n  等 1秒\n点空白 页.a\n直到 页.a\n  等 1秒\n按设置 x\n  开\n扫描网格 x").roots.map((s) => s.kind).join(), Array(8).fill("raw").join()],
  ["替换条件：留下限制、偏移和注释", () => words.replaceCondition("  点 页.a 偏 1,2 大小 3,4 最多 3 次 计 名 # 说明", "\"x\"@区"), "  点 \"x\"@区 偏 1,2 大小 3,4 最多 3 次 计 名 # 说明"],
  ["改名：设置.x、{x}、\"{设置.x}\"", () => uses.renameInScript("如果 设置.a = 开\n  等 {a|2}秒\n点 \"{设置.a}\"@区\n分情况\n  甲 设置.a=开\n  其他\n结果 \"{a} 设置.a\"", "a", "b"),
    "如果 设置.b = 开\n  等 {b|2}秒\n点 \"{设置.b}\"@区\n分情况\n  甲 设置.b=开\n  其他\n结果 \"{a} 设置.a\""],
  ["改选项值", () => uses.renameValueInScript("分情况\n  甲 设置.mode = a\n  乙 设置.mode = \"b\"\n如果 设置.mode != \"a\"\n  等 1秒", "mode", "a", "c"), "分情况\n  甲 设置.mode = \"c\"\n  乙 设置.mode = \"b\"\n如果 设置.mode != \"c\"\n  等 1秒"],
  ["删配置项：嵌套的分支留默认那一支", () => uses.inlineInScript("分情况\n  甲 设置.mode = \"a\"\n    如果 设置.mode = \"b\"\n      等 1秒\n      等 2秒\n    点 页.a\n  乙 设置.mode = \"b\"\n    点 页.b\n等 3秒", field, "b").script, "点 页.b\n等 3秒"],
  ["删配置项：如果 / 否则，!=", () => uses.inlineInScript("如果 设置.mode != \"a\"\n  点 页.a\n否则\n  点 页.b\n如果 设置.mode = \"b\"\n  等 1秒\n等 2秒", field, "a").script, "点 页.b\n等 2秒"],
  ["删配置项：{x/30} 按默认值算", () => uses.inlineInScript("如果 计.a < {rounds/3}\n  等 1秒", rounds, 10).script, "如果 计.a < 3\n  等 1秒"],
  ["补一支：放在末尾，有 其他 就不补", () => uses.addCaseInScript("分情况\n  a 设置.mode = \"a\"\n    等 1秒\n等 2秒", field, "b", "乙").script, "分情况\n  a 设置.mode = \"a\"\n    等 1秒\n  b 设置.mode = \"b\"\n    # 乙 时做什么\n等 2秒"],
  ["查错：少一支、没有的选项、没有的配置项", () => lint("分情况\n  a 设置.mode = \"a\"\n分情况\n  a 设置.mode = \"z\"\n  其他\n如果 设置.no = 开\n  等 1秒"), "w1,e4,e6"],
  ["查错：数字的位置", () => lint("反复 最多 {rounds} 次\n  等 {rounds}秒\n等 页.a 最多 {rounds/2}秒\n如果 计.a < {rounds/2}\n  等 1秒\n流程 名 最多 {rounds} 局 最长 {rounds}分钟"), "e3,e4,e6"],
  ["逐个的 {名} 不是配置项", () => String(use.readsOf("逐个 名 在 甲、乙\n  点 \"{名}\"@区 偏 1,{名}").reads.length), "0"],
  ["配置项分支的写法", () => use.branchLines(field, "mode").filter((l) => !l.includes("#")).join("|"), "分情况|  a 设置.mode = \"a\"|  b 设置.mode = \"b\"|  其他"],
  ["目录里每一项都读得成语句", () => { const c = { area: "区", element: "页.元素", grid: "页.网格", quiz: "页.题", page: "庭院", snippet: "s", inLoop: true, inFlow: true, empty: true, snippetScript: false };
    return [...catalog.ITEMS, ...catalog.STARTERS].flatMap((i) => { const l = i.make(c); return l === "field" ? [] : m.allStmts(m.read(l.join("\n"))).filter((s) => s.kind === "raw").map((s) => s.text); }).join("|"); }, ""],
  ["位置换算：20:9 上贴右下的框，来回一致", () => { const box = [1680, 840, 210, 210]; const on = layout.placeBox({ layer: "ui", anchor: "右下", box }, [2400, 1080]); return `${on.join()}|${layout.toRefBox(on, [2400, 1080], { layer: "ui", anchor: "右下" }).join()}`; }, "2160,840,210,210|1680,840,210,210"],
  ["位置换算：每一层在 20:9 和 4:3 上都能换回来", () => [["ui", "左中"], ["scene"], ["span", "中下"], ["screen"], ["scene-ui"], ["scene-ui", undefined, undefined, [700, 600]], ["bar", "中下", [57, 1741]]].flatMap(([layer, anchor, bar, pivot]) => [[2400, 1080], [1440, 1080]].map((size) => {
    const p = { layer, anchor, bar, pivot }, box = [600, 400, 600, 200]; const back = layout.toRefBox(layout.placeBox({ ...p, box }, size), size, p); return back.every((v, i) => Math.abs(v - box[i]) <= 1) ? "" : `${layer} ${size[0]}：${back}`; })).join(""), ""],
  ["删配置项：块里只剩它时留一句空等", () => uses.inlineInScript("反复 最多 3 次\n  如果 设置.mode = \"b\"\n    点 页.a\n等 1秒", field, "a").script, "反复 最多 3 次\n  等 0.1秒\n等 1秒"],
  ["删配置项：块里还有别的就不留", () => uses.inlineInScript("如果 页.x\n  如果 设置.mode = \"b\"\n    点 页.a\n  点 页.c", field, "a").script, "如果 页.x\n  点 页.c"],
  ["删配置项：默认值也除", () => uses.inlineInScript("点 页.a 最多 {rounds/30|60} 次", rounds, 10).script, "点 页.a 最多 2 次"],
  ["删配置项：按它找的字换成默认，没有默认算没换成", () => { const t = { id: "t", widget: "TEXT" }, sc = "点 \"{设置.t}\"@区"; return [uses.inlineInScript(sc, t, "小明").script, uses.inlineInScript(sc, t, undefined).left].join(); }, "点 \"小明\"@区,1"],
  ["没有值时 > 走第一支", () => uses.inlineInScript("如果 设置.rounds > 5\n  点 页.a\n否则\n  点 页.b", rounds, undefined).script, "点 页.a"],
  ["逐个里的 设置.{名}：值是配置项编号，改名跟着改", () => { const sc = "逐个 名 在 mode、rounds\n  如果 设置.{名} = 开\n    等 1秒"; return `${lint(sc)}|${uses.renameInScript(sc, "mode", "z").split("\n")[0]}`; }, "|逐个 名 在 z、rounds"],
  ["阶段片段里能读配置项", () => use.lintSettings("阶段 甲 页.a 最多 {n/30} 次\n  点 页.a", null, true).length + "," + use.lintSettings("点 页.a 最多 {n} 次", null, true).length, "0,1"],
  ["替换条件：等它消失还是等消失", () => words.replaceCondition("等 没 页.a 最多 5秒", "\"加载\"@区"), "等 没 \"加载\"@区 最多 5秒"],
  ["干等的行不给替换", () => String(words.lineVerb("  等 2秒  # 说明")), "null"],
  ["条件：最多写在前面也认得出", () => ["等 最多 8秒 页.a", "如果 最多 3秒 页.a 且 页.b 看刚才"].map((x) => m.condOf({ kind: "wait" }, x)?.value).join("|"), "页.a|页.a 且 页.b"],
  ["扫描的标签可带冒号", () => m.read("扫描 页.网格\n  有：\n    点 命中格\n  无:").roots[0].children.map((k) => k.word).join(), "有,无"],
  ["流程后面只能接 结果", () => ["点 页.a", "结果 \"x\""].map((x) => m.insert("流程 名\n  标志 x", { kind: "after", line: 1 }, [x]).line).join(), "0,3"],
  ["位置换算：4:3 上居中、场景、满屏", () => [["ui", "中中"], ["scene"], ["screen"]].map(([layer, anchor]) => layout.placeBox({ layer, anchor, box: [960, 540, 192, 108] }, [1440, 1080]).join()).join("|"), "720,540,144,81|720,540,192,108|720,540,144,108"],
];
// Every script is drawn: each statement has a card (its own, or the one it is said on).
const lib = { elements: new Map(), areas: new Map(), pages: [], interruptions: [] };
for (const { name, text } of all) {
  const doc = m.read(text); if (doc.error) continue;
  const built = graph.build({ doc, ctx: { label: () => undefined, test: () => undefined, reads: new Map(), lib, snippetLines: () => undefined }, folded: new Set(), run: new Map(), walked: new Set(), issues: new Map(), hot: null });
  const cards = new Set(built.nodes.map((n) => n.id));
  const without = m.allStmts(doc).filter((s) => !cards.has(`L${graph.cardLine(s)}`));
  if (without.length) fail(name, `画板上没有 L${without[0].line}：${without[0].text}`);
  if (new Set(built.edges.map((e) => e.id)).size !== built.edges.length) fail(name, "画板上有重复的线");
}
if (raw) fail("当前脚本", `${raw} 句认不出：${[...rawWords].map(([w, n]) => `${w || "(空)"}×${n}`).join("、")}`);
let caseFails = 0;
for (const [name, run, want] of cases) { const got = run(); if (got !== want) { caseFails++; console.log(`没通过：${name}\n  得到 ${JSON.stringify(got)}\n  应为 ${JSON.stringify(want)}`); } }
console.log(`编辑用例 ${cases.length} 个，没通过 ${caseFails} 个`);
if (caseFails) process.exitCode = 1;
await server.close();
console.log(`脚本 ${all.length} 段 · ${lines} 行 · 语句 ${stmts} 句（原样 ${raw} 句${raw ? `：${[...rawWords].map(([w, n]) => `${w || "(空)"}×${n}`).join("、")}` : ""}）· 读不成树 ${errors} 段 · 编辑检查 ${edits} 句`);
if (fails.length) { console.log(`没通过 ${fails.length} 处：`); for (const f of fails.slice(0, 40)) console.log("  " + f); process.exit(1); }
console.log("往返一致：读取 → 不改 → 写回，逐字相同；删、复制、移回、插入都只动涉及的行");
