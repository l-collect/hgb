// node --experimental-strip-types actionRows.test.mjs  (or: node actionRows.test.mjs on Node ≥ 23)
import assert from "node:assert/strict";
const { actionRows, shortReason } = await import("./actionRows.ts");
const ev = (action, detail, elapsedMs = 0) => ({ at: 0, kind: "action", step: "s", stepName: "", action, detail, elapsedMs });
const wait = "UNAVAILABLE：等待 2000ms 后仍未确认任何声明的页面状态（ok：缺「准备」（读到0处文字））";

// A 最多 2秒 that ran out and the script went on: grey.
let rows = actionRows([ev("L18w", wait), ev("L19", "VERIFIED：已在本次画面中核对页面状态")]);
assert.deepEqual(rows.map((r) => r.tone), ["quiet", "ok"]);

// The look that set off a recovery is yellow, the recovery too, and the closers fold into one line.
rows = actionRows([
  ev("L11.L8", wait, 5000), ev("L11.L8~recover", "PRODUCED：认不出当前画面，试通用关闭"),
  ev("L11.L8~close~fb-skip.L2w", "UNAVAILABLE：等待 1500ms 后仍未确认任何声明的页面状态", 1700),
  ev("L11.L8~close~fb-idle.L1w", "UNAVAILABLE：等待 1500ms 后仍未确认任何声明的页面状态", 1700),
  ev("L11.L8~close~fb-idle.L1p", "PRODUCED", 300),
  ev("L11.L8~close~blank.tap", "UNAVAILABLE：空白点附近识别到 2 处文字，不点击", 300),
  ev("L11.L8", "VERIFIED：已在本次画面中核对页面状态"),
]);
assert.deepEqual(rows.map((r) => r.kind + ":" + r.tone), ["event:warn", "event:warn", "probes:warn", "event:ok"]);
assert.equal(rows[2].tried, 3);
assert.equal(rows[2].events.length, 4);
assert.equal(rows[2].ms, 4000);

// A miss followed straight by closers (no ~recover line) still counts as the start of trouble.
rows = actionRows([ev("L198", wait), ev("L198~close~blank-upper.tap", "UNAVAILABLE：空白点附近识别到 1 处文字，不点击")]);
assert.deepEqual(rows.map((r) => r.tone), ["warn", "warn"]);

// A guarded wait looks at the same line again before its recovery: both looks are yellow.
rows = actionRows([ev("L8", wait), ev("L8", wait), ev("L8~recover", "PRODUCED：认不出当前画面，试通用关闭")]);
assert.deepEqual(rows.map((r) => r.tone), ["warn", "warn", "warn"]);
// The same line passing on its second look: the first was only a timeout.
rows = actionRows([ev("L8", wait), ev("L8", "VERIFIED：x")]);
assert.deepEqual(rows.map((r) => r.tone), ["quiet", "ok"]);

// Refusals that are not plain timeouts stay yellow.
rows = actionRows([ev("L3", "UNAVAILABLE：前台不是目标应用"), ev("L4", "VERIFIED：x")]);
assert.equal(rows[0].tone, "warn");
rows = actionRows([{ ...ev("", "结果"), kind: "step-completed" }]);
assert.equal(rows[0].tone, "fact");

assert.equal(shortReason("等待 5000ms 后仍未确认任何声明的页面状态（到了：缺「阴阳寮」（读到2处文字），缺「队伍预设」（读到0处文字）；interruption:lost-connection：缺「已断开游戏服务器」（读到0处文字）；interruption:gam"),
  "5 秒没认出页面（到了：缺「阴阳寮」，缺「队伍预设」）");
assert.equal(shortReason("画面持续变化（连续 2 帧），8267ms 内未确认任何声明的页面状态（ok：图realm-training 0.39<0.8；ok：缺「庭院」（读到3处文字））"),
  "画面一直在动，8.3 秒没认出页面（图realm-training 0.39<0.8；缺「庭院」）");
assert.equal(shortReason("等待 1000ms 后仍未确认任何声明的页面状态（到了：缺「阴阳寮」（读到2处文字）；inter"), "1 秒没认出页面（到了：缺「阴阳寮」）");
assert.equal(shortReason("等待 1500ms 后仍未确认任何声明的页面状态"), "1.5 秒没认出页面");
assert.equal(shortReason("空白点附近识别到 1 处文字，不点击"), "空白点附近识别到 1 处文字，不点击");
console.log("actionRows: ok");
