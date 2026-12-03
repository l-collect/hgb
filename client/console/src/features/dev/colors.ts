import { ApiFailure } from "../../api/client";
import { placeBox, thirdOf, toRefBox, type Size } from "./layout";

/** A picked colour point on a sample, in sample pixels. */
export interface ColorPick { x: number; y: number; hex: string }

/** A few samples' pixels at most (about 10 MB each), the latest used kept. */
const cache = new Map<string, Promise<ImageData>>();
const KEPT = 4;

/** A sample's pixels (fetched once per page), to read colours on it without the phone. */
export function pixelsOf(url: string): Promise<ImageData> {
  let found = cache.get(url);
  if (found) { cache.delete(url); cache.set(url, found); }
  if (!found) {
    found = (async () => {
      let reply: Response;
      try { reply = await fetch(url, { headers: { "X-YYS-Request": "1" }, credentials: "include" }); }
      catch { throw new ApiFailure(0, "network", "无法连接服务器，请检查网络"); }
      if (!reply.ok) throw new ApiFailure(reply.status, "error", "样本图没取到");
      const bitmap = await createImageBitmap(await reply.blob());
      const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    })();
    found.catch(() => cache.delete(url));
    cache.set(url, found);
    while (cache.size > KEPT) cache.delete(cache.keys().next().value!);
  }
  return found;
}

const hex2 = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();

export function colorAt(pixels: ImageData, x: number, y: number): string | null {
  if (x < 0 || y < 0 || x >= pixels.width || y >= pixels.height) return null;
  const i = (y * pixels.width + x) * 4;
  return hex2(pixels.data[i]) + hex2(pixels.data[i + 1]) + hex2(pixels.data[i + 2]);
}

/** Points dock together: to the third of the screen their box is in. */
const dockOf = (picks: ColorPick[], size: Size) => {
  const x0 = Math.min(...picks.map((p) => p.x)), y0 = Math.min(...picks.map((p) => p.y));
  return { layer: "ui", anchor: thirdOf([x0, y0, Math.max(...picks.map((p) => p.x)) - x0, Math.max(...picks.map((p) => p.y)) - y0], size) };
};
/**
 * The worst channel difference of [picks] (made on a picture of [size]) on [pixels], each point placed as a ui element
 * docked in the third of the screen the points are in; null when one falls outside.
 */
export function worstOf(pixels: ImageData, picks: ColorPick[], size: Size): number | null {
  const dock = dockOf(picks, size);
  let worst = 0;
  for (const p of picks) {
    const [x, y] = placeBox({ ...dock, box: [...toRefBox([p.x, p.y], size, dock), 0, 0] }, [pixels.width, pixels.height]);
    const seen = colorAt(pixels, Math.round(x), Math.round(y));
    if (!seen) return null;
    for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(parseInt(seen.slice(c * 2, c * 2 + 2), 16) - parseInt(p.hex.slice(c * 2, c * 2 + 2), 16)));
  }
  return worst;
}
/** The points as an element of the UI library says them: on the reference, from their top-left. */
export function colorElement(picks: ColorPick[], tolerance: number, size: Size): string {
  const dock = dockOf(picks, size);
  const pts = picks.map((p) => toRefBox([p.x, p.y], size, dock));
  const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]));
  return JSON.stringify({ ...dock, box: [x0, y0, Math.max(...pts.map((p) => p[0])) - x0 + 1, Math.max(...pts.map((p) => p[1])) - y0 + 1],
    color: { points: pts.map((p, i) => `${p[0] - x0},${p[1] - y0}#${picks[i].hex}`), tolerance } });
}

/** A set name a script can refer to: no spaces, @, #, commas or quotes. */
export const validSetName = (name: string) => /^[^\s@#,，"“”]{1,32}$/.test(name);
