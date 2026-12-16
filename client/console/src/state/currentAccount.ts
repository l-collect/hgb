import { useSyncExternalStore } from "react";
import type { GameAccount } from "../api/types";

/**
 * The game account the console is looking at, chosen once in the top bar and followed by every section (今天, 计划,
 * 任务): "" means all accounts. Kept in this browser, so the next visit opens on the same one.
 */
const KEY = "hgb.account";
const CHANGE = "console:account";
const read = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
let current = read();
const subscribe = (listener: () => void) => {
  const sync = (event: StorageEvent) => { if (event.key === KEY) { current = read(); listener(); } };
  window.addEventListener(CHANGE, listener); window.addEventListener("storage", sync);
  return () => { window.removeEventListener(CHANGE, listener); window.removeEventListener("storage", sync); };
};

export function setCurrentAccount(id: string) {
  if (id === current) return;
  current = id;
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* this tab only */ }
  window.dispatchEvent(new Event(CHANGE));
}

/** The chosen account id, or "" for all; an id no longer among [accounts] reads as all. */
export function useCurrentAccountId(accounts: GameAccount[]): string {
  const id = useSyncExternalStore(subscribe, () => current);
  return accounts.some((account) => account.id === id) ? id : "";
}

/**
 * For a page that needs one account (its plans, a task's values): the chosen one, else the first of [accounts]. With
 * all accounts chosen the page says which one it shows.
 */
export function useOneAccount(accounts: GameAccount[]): { account: GameAccount | undefined; chosen: boolean } {
  const id = useCurrentAccountId(accounts);
  const account = accounts.find((item) => item.id === id) ?? accounts[0];
  return { account, chosen: !!id };
}
