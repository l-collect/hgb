/** What 添加 offers, grouped as the cards are coloured (Add.dc.html): the lines each one writes into the script. */
import type { Group, Kind } from "./script";

export interface MakeCtx {
  /** The library's first area and first element that can be tapped: what a new line names until it is changed. */
  area: string; element: string; grid: string | null; quiz: string | null;
  page: string | null; snippet: string | null;
  /** Whether the place is inside a 反复 (跳出 only makes sense there), inside a 流程 (设标志), and whether the script is still empty (流程). */
  inLoop: boolean; inFlow: boolean; empty: boolean;
  /** In a snippet: no settings, no 流程. */
  snippetScript: boolean;
  /** Whether a line starting so may stand at the place. */
  allows: (code: string) => boolean;
}
export interface Item {
  id: string; kind: Kind; group: Group; icon: string; label: string; hint: string; menu: string;
  /** The lines to write (relative indentation), or "field" when a setting has to be chosen first (按配置项分). */
  make: (c: MakeCtx) => string[] | "field";
  when?: (c: MakeCtx) => boolean;
}
export const MENUS: [string, string][] = [["run", "走到哪"], ["act", "操作"], ["if", "判断"], ["loop", "反复"], ["end", "复用与收尾"]];

/** A flow as it starts: what the engine asks every one to have. */
export const FLOW_STARTER = ["流程 名字 最多 10 局 最长 30分钟", "  阶段 首页 页面.元素 可停", "    点 页面.元素", "  结束 体力不足 页面.体力不足 \"体力不足\""];

export const ITEMS: Item[] = [
  { id: "go", kind: "go", group: "run", menu: "run", icon: "→", label: "去", hint: "去某个页面", make: (c) => [`去 ${c.page ?? "页面名"}`] },
  { id: "wait", kind: "wait", group: "run", menu: "run", icon: "⏱", label: "等", hint: "等到出现", make: (c) => [`等 ${c.element} 最多 8秒`] },
  { id: "pause", kind: "pause", group: "run", menu: "run", icon: "⌛", label: "等一会", hint: "固定秒数", make: () => ["等 2秒"] },
  { id: "launch", kind: "launch", group: "run", menu: "run", icon: "▶", label: "启动游戏", hint: "启动并等到前台", make: () => ["启动游戏"] },
  { id: "restart", kind: "restart", group: "run", menu: "run", icon: "⟲", label: "重启游戏", hint: "关掉再打开", make: () => ["重启游戏"] },
  { id: "tap", kind: "tap", group: "act", menu: "act", icon: "☝", label: "点", hint: "点元素", make: (c) => [`点 ${c.element}`] },
  { id: "tapText", kind: "tap", group: "act", menu: "act", icon: "☝", label: "点文字", hint: "点区域里的字", make: (c) => [`点 "文字"@${c.area}`] },
  { id: "tapBeside", kind: "tap", group: "act", menu: "act", icon: "☝", label: "点旁边", hint: "目标旁的空白处", make: (c) => [`点 ${c.element} 偏 0,100 空白`] },
  { id: "drag", kind: "drag", group: "act", menu: "act", icon: "↔", label: "拖", hint: "从元素拖开", make: (c) => [`拖 ${c.element} 到 0,-200`] },
  { id: "reset", kind: "reset", group: "act", menu: "act", icon: "↺", label: "清零", hint: "计数归零", make: () => ["清零 计数名"] },
  { id: "quiz", kind: "quiz", group: "act", menu: "act", icon: "?", label: "答题", hint: "看题点答案", make: (c) => [`答题 ${c.quiz}`], when: (c) => !!c.quiz },
  { id: "flag", kind: "flag", group: "act", menu: "act", icon: "⚐", label: "设标志", hint: "流程里做个记号", make: () => ["设标志 标志名"], when: (c) => c.inFlow },
  { id: "record", kind: "record", group: "act", menu: "act", icon: "⚖", label: "记胜负", hint: "看见结算当场记", make: () => ["记 胜"], when: (c) => c.inFlow },
  { id: "if", kind: "if", group: "if", menu: "if", icon: "◇", label: "如果", hint: "带两条支路", make: (c) => [`如果 ${c.element} 最多 3秒`, `  点 ${c.element}`] },
  { id: "ifText", kind: "if", group: "if", menu: "if", icon: "◇", label: "如果有字", hint: "看区域里的字", make: (c) => [`如果 "文字"@${c.area}`, `  点 "文字"@${c.area}`] },
  { id: "count", kind: "if", group: "if", menu: "if", icon: "◇", label: "如果没满", hint: "计数没到就做", make: () => ["如果 计.计数名 < 3", "  等 1秒"] },
  { id: "cases", kind: "cases", group: "if", menu: "if", icon: "⑂", label: "分情况", hint: "取第一个成立的", make: (c) => ["分情况 最多 8秒", `  情况一 ${c.element}`, `  情况二 "文字"@${c.area}`] },
  { id: "setting", kind: "cases", group: "if", menu: "if", icon: "⑂", label: "按配置项分", hint: "每个选项一条支路", make: () => "field", when: (c) => !c.snippetScript },
  { id: "scan", kind: "scan", group: "if", menu: "if", icon: "▦", label: "扫描", hint: "看网格每一格", make: (c) => [`扫描 ${c.grid}`, "  有", "    点 命中格", "  无"], when: (c) => !!c.grid },
  { id: "repeat", kind: "repeat", group: "loop", menu: "loop", icon: "⟳", label: "反复", hint: "圈住后面几步", make: () => ["反复 最多 3 次", "  等 1秒"] },
  { id: "until", kind: "repeat", group: "loop", menu: "loop", icon: "⟳", label: "反复直到", hint: "到了就停", make: (c) => [`反复 最多 3 次 直到 ${c.element}`, "  等 1秒"] },
  { id: "each", kind: "each", group: "loop", menu: "loop", icon: "⟳", label: "逐个", hint: "每个值做一遍", make: () => ["逐个 名 在 甲、乙", "  等 1秒"] },
  { id: "exit", kind: "exit", group: "end", menu: "loop", icon: "⤴", label: "跳出", hint: "结束所在的反复", make: () => ["跳出"], when: (c) => c.inLoop },
  { id: "flow", kind: "flow", group: "loop", menu: "loop", icon: "⟳", label: "流程", hint: "每轮认阶段再处理", make: () => FLOW_STARTER, when: (c) => c.empty && !c.snippetScript },
  { id: "use", kind: "use", group: "end", menu: "end", icon: "⧉", label: "片段", hint: "调用片段", make: (c) => [`用 ${c.snippet ?? "片段名"}`] },
  { id: "result", kind: "result", group: "end", menu: "end", icon: "⚑", label: "结果", hint: "写一句结果", make: () => ["结果 \"完成\""] },
  { id: "stop", kind: "stop", group: "end", menu: "end", icon: "■", label: "停下", hint: "失败，退出任务", make: () => ["停下 \"原因\""], when: (c) => !c.inFlow },
  { id: "report", kind: "report", group: "end", menu: "end", icon: "⇪", label: "上报", hint: "排后续任务", make: () => ["上报 事件名"] },
];

/** What usually comes after [kind]: the short menu when a line is dragged out to empty space. */
export function suggest(kind: Kind | null): string[] {
  switch (kind) {
    case "tap": return ["wait", "pause", "if", "tap"];
    case "go": return ["tap", "wait", "if", "tapText"];
    case "wait": return ["tap", "tapText", "if", "cases"];
    case "if": return ["tap", "wait", "result", "exit"];
    default: return ["tap", "wait", "pause", "if"];
  }
}

/** The three common starts of an empty step (Add.dc.html D). */
export const STARTERS: { label: string; make: (c: MakeCtx) => string[] }[] = [
  { label: "去页面 → 点 → 结果", make: (c) => [`去 ${c.page ?? "页面名"}`, `点 ${c.element}`, "结果 \"完成\""] },
  { label: "如果 → 点", make: (c) => [`如果 ${c.element} 最多 3秒`, `  点 ${c.element}`] },
  { label: "反复 N 次", make: (c) => ["反复 最多 3 次", `  点 ${c.element}`, "  等 1秒"] },
];
