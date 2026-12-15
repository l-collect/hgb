// The element editor's rules: names, costs, where scripts name an element, the changes saving makes, and finding on a picture.
// Run: node src/features/dev/elements.test.mjs   (from client/console)
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ configFile: false, logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
globalThis.location ??= { pathname: "/", search: "", hash: "", href: "http://localhost/" };
globalThis.window ??= { addEventListener() {}, location: globalThis.location, innerWidth: 1280 };
const load = (path) => server.ssrLoadModule(new URL(path, import.meta.url).pathname);
let failed = 0, ran = 0;
const test = (name, f) => { ran++; try { f(); } catch (e) { failed++; console.error(`✗ ${name}\n  ${e.message}`); } };
try {
  const m = await load("./elements.ts"), v = await load("./vision.ts"), layout = await load("./layout.ts");
  const box = [10, 10, 100, 50], el = (x) => ({ layer: "ui", anchor: "左上", box, ...x });
  const body = {
    targets: [{ id: "g", library: { pages: [{ id: "p1", name: "庭院图" }], ui: { areas: { 技能区: {} }, pages: {
      公共: { is: [], elements: { 确定: el({ text: "确定" }), 返回: el({ template: "back" }), 返回键: el({ text: "返回" }) } },
      商店: { is: ["招牌"], dangerZone: true, elements: { 招牌: el({ text: "商店" }) } } } } } }],
    tasks: [{ id: "t", steps: [{ id: "s", script: "等 公共.返回\n点 公共.返回键 # 公共.返回\n看 \"公共.返回\"\n点 图 a @公共.返回" }, { id: "u", use: "x" }] }],
    snippets: [{ id: "sn", script: "点 公共.确定" }],
  };
  test("names", () => {
    const p = (n, was = null) => m.nameProblem(body, "g", n, was);
    for (const bad of ["", "1号", "没有", "a.b", "a b", "且", "确定", "商店", "技能区", "庭院图", "x".repeat(25)]) assert.ok(p(bad), bad);
    assert.equal(p("挑战"), null); assert.equal(p("确定", "确定"), null); assert.equal(m.freeName(body, "g", "确 定"), "确定2");
    assert.equal(p(m.freeName(body, "g", "3.没12")), null);
  });
  test("costs", () => {
    assert.equal(m.costOfText("购买礼包").kind, "recharge"); assert.equal(m.costOfText("6 元").kind, "recharge"); assert.equal(m.costOfText("确定"), null);
    assert.ok(m.elementProblem(body, "g", "公共", el({ text: "刷新" }))); assert.equal(m.elementProblem(body, "g", "公共", el({ text: "刷新", danger: "spend" })), null);
    assert.ok(m.elementProblem(body, "g", "商店", el({ text: "关闭" }))); assert.equal(m.elementProblem(body, "g", "商店", el({ text: "关闭", danger: "none", note: "只关窗口" })), null);
  });
  test("uses: whole names only, not in quotes or comments", () => {
    const n = m.countUses(m.scriptsOf(body, {}), ["公共.返回", "公共.返回键", "公共.确定"]);
    assert.deepEqual([...n.values()], [2, 1, 1]);
    assert.equal(m.countUses(m.scriptsOf(body, { "snippet:sn": "" }), ["公共.确定"]).get("公共.确定"), 0);
  });
  test("rename takes the scripts and the order along", () => {
    const out = m.applyChange(body, "g", { page: "公共", was: "返回", name: "回去", value: el({ template: "back" }) });
    assert.deepEqual(out.map((x) => x.path), ["targets:g", "tasks:t"]);
    assert.deepEqual(Object.keys(out[0].value.library.ui.pages.公共.elements), ["确定", "回去", "返回键"]);
    assert.equal(out[1].value.steps[0].script, "等 公共.回去\n点 公共.返回键 # 公共.返回\n看 \"公共.返回\"\n点 图 a @公共.回去");
    assert.deepEqual(out[1].value.steps[1], body.tasks[0].steps[1]);
  });
  test("a page's teller renamed, taken away, replaced", () => {
    const is = (c) => m.applyChange(body, "g", { page: "商店", was: "招牌", ...c })[0].value.library.ui.pages.商店.is;
    assert.deepEqual(is({ name: "牌子", value: el({ text: "商店" }) }), ["牌子"]); assert.deepEqual(is({ swap: "公共.确定" }), []); assert.deepEqual(is({ swap: "商店.别的" }), []);
    assert.equal(m.onlyTeller(body, "g", "商店", "招牌"), true);
  });
  test("a change made elsewhere is kept, the same field changed twice is not mixed", () => {
    const base = el({ text: "a" }), mine = { ...base, box: [1, 2, 30, 40] };
    assert.deepEqual(m.rebase(base, mine, { ...base, danger: "spend" }), { ...mine, danger: "spend" }); assert.equal(m.rebase(base, mine, { ...base, box: [9, 9, 9, 9] }), null);
    assert.equal(m.rebase(base, { ...base, text: "b" }, el({ template: "t" })), null); assert.deepEqual(m.rebase(base, mine, base), mine);
    assert.deepEqual(m.tidy(el({ text: "确定", danger: "none" })), el({ text: "确定" })); assert.ok(m.tidy(el({ danger: "none", note: "不花" })).danger);
  });
  test("a grid stays on the picture; what cannot tell a page is not put in its place", () => {
    assert.ok(m.elementProblem(body, "g", "公共", el({ grid: { cols: 5, rows: 1, step: [600, 0], cell: [100, 50] } }))); assert.equal(m.elementProblem(body, "g", "公共", el({ grid: { cols: 3, rows: 1, step: [600, 0], cell: [100, 50] } })), null);
    const b = structuredClone(body); b.targets[0].library.ui.pages.商店.elements.门 = el({ text: "门" }); assert.deepEqual(m.applyChange(b, "g", { page: "商店", was: "招牌", swap: "商店.门" })[0].value.library.ui.pages.商店.is, ["门"]); b.targets[0].library.ui.pages.商店.elements.点 = el({ redDot: true }); assert.deepEqual(m.applyChange(b, "g", { page: "商店", was: "招牌", swap: "商店.点" })[0].value.library.ui.pages.商店.is, []);
  });
  test("of several lines, the one the phone takes", () => {
    const look = (e, texts) => v.lookText(el(e), { layer: "ui", anchor: "中中", box: [0, 0, 1920, 1080] }, { size: [1920, 1080], pixels: null, recognized: true, texts: texts.map((text, i) => ({ text, box: [100, 100 + i * 100, 80, 30] })) });
    assert.equal(look({ text: "寮信息" }, ["结界寮信息", "寮信息"]).st, "ok"); assert.equal(look({ text: "寮信息" }, ["结界寮信息", "寮信息"]).hits[0][1], 200);
    assert.equal(look({ text: "完成" }, ["完成", "完成"]).st, "multi"); assert.equal(look({ text: "挑战", exact: true }, ["挑 战"]).st, "miss");
  });
  test("another way drops what belonged to the old one", () => {
    const e = m.withWay(el({ text: "a", exact: true, danger: "spend" }), { template: "t" }); assert.deepEqual(e, el({ danger: "spend", template: "t" }));
    assert.equal("anchor" in m.withPlace(el({ text: "a" }), "screen", "左上"), false); assert.equal(m.withPlace(el({}), "span", "右下").anchor, "中下");
  });
  test("boxes stay on the reference, and come back from any screen", () => {
    assert.deepEqual(m.fitBox([-5, 2000, 9999, NaN]), [0, 1076, 1920, 4]);
    for (const size of [[1920, 1080], [2400, 1080], [2048, 1536]]) for (const anchor of m.ANCHORS) {
      const p = { layer: "ui", anchor, box: [400, 300, 200, 100] };
      const back = layout.toRefBox(layout.placeBox(p, size), size, p); back.forEach((x, i) => assert.ok(Math.abs(x - p.box[i]) <= 1.5, `${size} ${anchor} ${back}`));
    }
  });
  // A picture of noise with the same 20×16 patch on it twice.
  const W = 200, H = 120, rnd = (() => { let a = 7; return () => (a = (a * 16807) % 2147483647) & 255; })();
  const pic = { w: W, h: H, data: new Uint8ClampedArray(W * H * 4).map((_, i) => i % 4 === 3 ? 255 : rnd()) };
  const tpl = { w: 20, h: 16, data: new Uint8ClampedArray(20 * 16 * 4).map((_, i) => i % 4 === 3 ? 255 : (i >> 4) % 2 ? 220 : rnd()) };
  for (const [x0, y0] of [[30, 20], [131, 77]]) for (let y = 0; y < 16; y++) pic.data.set(tpl.data.subarray(y * 80, y * 80 + 80), ((y0 + y) * W + x0) * 4);
  test("a template is found at every place it is", () => {
    const all = v.matchAll(pic, tpl, [0, 0, W, H], .9); assert.deepEqual(all.hits.map((h) => h.box.slice(0, 2).join()).sort(), ["131,77", "30,20"]);
    assert.equal(v.matchAll(pic, tpl, [0, 0, 100, H], .9).hits.length, 1); assert.equal(v.matchAll(pic, tpl, [60, 0, 60, 60], .9).hits.length, 0);
  });
  test("colours picked are inside the box and as read", () => {
    const got = v.pickColors({ width: W, height: H, data: pic.data }, [30, 20, 20, 16]); assert.ok(got.length > 1);
    for (const q of got) { assert.ok(q.x >= 30 && q.x < 50 && q.y >= 20 && q.y < 36); const i = (q.y * W + q.x) * 4; assert.equal(q.hex.toLowerCase(), [0, 1, 2].map((k) => pic.data[i + k].toString(16).padStart(2, "0")).join("")); }
  });
  test("renaming an element follows it into other pages' is (cross-page and 没)", () => {
    const b = { targets: [{ id: "g", library: { ui: { pages: {
      公共: { is: [], elements: { 获得奖励: { layer: "ui", anchor: "中上", box: [0, 0, 10, 10], text: "获得奖励" } } },
      庭院: { is: ["探索", "没 公共.获得奖励", "公共.获得奖励"], elements: { 探索: { layer: "ui", anchor: "中上", box: [0, 0, 10, 10], text: "探索" } } } } } } }] };
    const v = b.targets[0].library.ui.pages.公共.elements.获得奖励;
    const out = m.applyChange(b, "g", { page: "公共", name: "奖励弹窗", was: "获得奖励", value: v });
    assert.deepEqual(out[0].value.library.ui.pages.庭院.is, ["探索", "没 公共.奖励弹窗", "公共.奖励弹窗"]);
    const gone = m.applyChange(b, "g", { page: "公共", was: "获得奖励", swap: null });
    assert.deepEqual(gone[0].value.library.ui.pages.庭院.is, ["探索"]);
    assert.deepEqual(m.isRef("庭院", "没 获得奖励"), { ref: "庭院.获得奖励", not: true });
  });
} finally { await server.close(); }
console.log(failed ? `${failed} / ${ran} failed` : `${ran} passed`); process.exit(failed ? 1 : 0);
