/**
 * The element editor's address (/dev/pages/element). [name]: the element to change, or (with [isNew]) the name a script
 * wants; [back]: where to go when it is saved, with [line] of that script and [lineText], `{元素}` standing for the name.
 */
export interface ElementLink { name?: string; isNew?: boolean; page?: string; sample?: string; back?: string; line?: number; lineText?: string }
export const ELEMENT_PATH = "/dev/pages/element";
/** Where the name goes in [ElementLink.lineText]. */
export const HOLE = "{元素}";
export function elementPath(link: ElementLink): string {
  const q = new URLSearchParams();
  if (link.name) q.set("name", link.name);
  if (link.isNew) q.set("new", "1");
  if (link.page) q.set("page", link.page);
  if (link.sample) q.set("sample", link.sample);
  if (link.back) q.set("back", link.back);
  if (link.line) q.set("line", String(link.line));
  if (link.lineText) q.set("text", link.lineText);
  const s = q.toString();
  return ELEMENT_PATH + (s ? `?${s}` : "");
}
/** Back from the editor: the script with its line rewritten to name [name] (only one saved), else as it was. */
export function backFrom(q: URLSearchParams, name: string | null): string {
  const back = q.get("back");
  // Only a place in the workbench: the address could have been made by anyone.
  if (!back || !/^\/dev(\/|\?|$)/.test(back)) return ELEMENT_PATH;
  const line = q.get("line"), text = q.get("text");
  if (!name || !line || !text) return back + (line ? `${back.includes("?") ? "&" : "?"}line=${line}` : "");
  return `${back}${back.includes("?") ? "&" : "?"}insert=${encodeURIComponent(text.replace(HOLE, name))}&line=${line}&replace=1`;
}
