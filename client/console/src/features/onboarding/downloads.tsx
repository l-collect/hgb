import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { ui } from "../../components/ui";

const REPO = import.meta.env.VITE_CODE_REPO;
const PAGE = `https://github.com/${REPO}/releases`;
export type Platform = "windows" | "macos" | "android";
/** The file itself once GitHub has said which is the latest; until then (or when it does not answer) its releases page. */
interface Download { href: string; version: string | null; mirror: string | null }
export type Downloads = Record<Platform, Download>;

const FALLBACK: Downloads = {
  // The App's releases are GitHub's 「latest」; the computers' (tags win-v… and mac-v…) never are, so their page is the list.
  windows: { href: PAGE, version: null, mirror: null },
  macos: { href: PAGE, version: null, mirror: null },
  android: { href: `${PAGE}/latest`, version: null, mirror: null },
};
const SUFFIX: Record<Platform, string> = { windows: ".exe", macos: ".dmg", android: ".apk" };

interface Release { draft: boolean; prerelease: boolean; published_at: string; assets: { name: string; browser_download_url: string }[] }
/** Newest first by date, so a later page of an older line never wins. */
function pick(releases: Release[], platform: Platform, mirror: string | undefined): Download {
  const shown = releases.filter((r) => !r.draft && !r.prerelease).sort((a, b) => b.published_at.localeCompare(a.published_at));
  for (const release of shown) {
    const asset = release.assets.find((a) => a.name.endsWith(SUFFIX[platform]));
    if (asset) return { href: asset.browser_download_url, version: asset.name.match(/(\d+\.\d+\.\d+)/)?.[1] ?? null, mirror: mirror ? mirror + asset.browser_download_url : null };
  }
  return FALLBACK[platform];
}

let read: Promise<Downloads> | null = null;
/** Asked once per visit. The mirrors are the ones this server gives the Apps for their own updates. */
function load(): Promise<Downloads> {
  read ??= (async () => {
    const [reply, mirrors] = await Promise.all([
      fetch(`https://api.github.com/repos/${REPO}/releases?per_page=50`),
      api<{ github: string[] }>("/api/mirrors").catch(() => ({ github: [] as string[] })),
    ]);
    if (!reply.ok) throw new Error(`GitHub ${reply.status}`);
    const releases = await reply.json() as Release[];
    return { windows: pick(releases, "windows", mirrors.github[0]), macos: pick(releases, "macos", mirrors.github[0]), android: pick(releases, "android", mirrors.github[0]) };
  })().catch((error) => { read = null; throw error; });
  return read;
}
export function useDownloads(): Downloads {
  const [downloads, setDownloads] = useState(FALLBACK);
  useEffect(() => {
    let live = true;
    load().then((next) => { if (live) setDownloads(next); }).catch(() => { /* the pages still open */ });
    return () => { live = false; };
  }, []);
  return downloads;
}

/** 我的 › 设备's 添加 line: every program, one link each. */
export function DownloadLinks() {
  const downloads = useDownloads();
  return (
    <span style={{ display: "inline-flex", gap: 14, whiteSpace: "nowrap" }}>
      <a className={ui.link} href={downloads.windows.href}>Windows</a>
      {downloads.macos.version && <a className={ui.link} href={downloads.macos.href}>Mac</a>}
      <a className={ui.link} href={downloads.android.href}>安卓</a>
    </span>
  );
}
