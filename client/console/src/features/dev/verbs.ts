import type { Hue, IconName } from "./kit";

/** A script line's sign and color by the word it starts with (spec: 点去滑答题 杏 · 等直到 奶黄 · 如果分情况反复 薄荷 · 用 黄绿 · 结果停下 粉). */
const LOOK = new Map<string, [IconName, Hue]>(Object.entries({
  点: ["tap", 1], 去: ["arrow", 1], 拖: ["swap", 1], 滑: ["swap", 1], 答题: ["text", 1], 启动游戏: ["power", 1], 重启游戏: ["power", 1],
  等: ["wait", 5], 直到: ["wait", 5],
  如果: ["fork", 4], 否则: ["fork", 4], 分情况: ["fork", 4], 反复: ["loop", 4], 逐个: ["loop", 4], 扫描: ["loop", 4], 流程: ["loop", 4], 阶段: ["fork", 4], 用完: ["loop", 4], 跳出: ["loop", 4],
  用: ["piece", 3], 入口: ["piece", 3],
  结果: ["flag", 2], 停下: ["flag", 2], 停: ["flag", 2], 完成: ["flag", 2], 结束: ["flag", 2], 收尾: ["flag", 2], 上报: ["flag", 2], 跳过: ["flag", 2],
} as Record<string, [IconName, Hue]>));
export const verbLook = (line: string): [IconName, Hue] => LOOK.get(line.trim().split(/\s+/)[0] ?? "") ?? ["list", 0];
export const isVerb = (word: string) => LOOK.has(word);
/** An element's color by how it is told: 文字 杏 · 图 薄荷 · 取色 奶黄. */
export const kindHue = (kind: string): Hue => kind === "文字" ? 1 : kind === "模板" ? 4 : kind === "取色" ? 5 : 0;
export const kindIcon = (kind: string): IconName => kind === "文字" ? "text" : kind === "模板" ? "image" : kind === "取色" ? "drop" : "frame";
/** What people are told: the library's 模板 is 图. */
export const kindWord = (kind: string) => kind === "模板" ? "图" : kind;
