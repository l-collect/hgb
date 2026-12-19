import { useEffect, useReducer, useRef } from "react";
import { setPageNames } from "../format";
import { api, ApiFailure, apiUrl } from "../api/client";
import type { Account, ConsoleSnapshot, Device, GameAccount, Game, Job, LoginReportEvent, Plan } from "../api/types";

/** Everything the console shows, as the server's event stream last described it. */
export interface ConsoleData {
  devices: Device[]; jobs: Job[]; accounts: GameAccount[]; plans: Plan[]; games: Game[]; timeZone: string;
  /** Bumped when a job's log grows, so an open log knows to read it again. */
  logVersion: Record<string, number>;
  /** Bumped when a rule notices something or the rules change, so the 通知 page knows to read them again. */
  noticeVersion: number;
  /** Bumped by every snapshot: after a gap, anything read before may be stale. */
  epoch: number;
}
export type Connection = "connecting" | "live" | "lost";

type Action =
  | { type: "snapshot"; snapshot: ConsoleSnapshot }
  | { type: "device"; device: Device }
  | { type: "device-removed"; id: string }
  | { type: "jobs"; jobs: Job[] }
  | { type: "accounts"; accounts: GameAccount[] }
  | { type: "plans"; plans: Plan[] }
  | { type: "games"; games: Game[] }
  | { type: "time-zone"; timeZone: string }
  | { type: "job-log"; id: string }
  | { type: "notices" };

const empty: ConsoleData = { devices: [], jobs: [], accounts: [], plans: [], games: [], timeZone: "Asia/Shanghai", logVersion: {}, noticeVersion: 0, epoch: 0 };
const byName = (a: Device, b: Device) => a.name.localeCompare(b.name, "zh-CN") || a.id.localeCompare(b.id);

function reduce(state: ConsoleData, action: Action): ConsoleData {
  switch (action.type) {
    // The stream is asked to leave games out (they come from /api/games, compressed and cached); an older server still
    // sends them, and then they are used.
    case "snapshot": {
      const games = action.snapshot.games?.length ? action.snapshot.games : state.games;
      if (games !== state.games) setPageNames(games);
      return { ...action.snapshot, games, devices: [...action.snapshot.devices].sort(byName), logVersion: {}, noticeVersion: state.noticeVersion + 1, epoch: state.epoch + 1 };
    }
    case "device": return { ...state, devices: [...state.devices.filter((d) => d.id !== action.device.id), action.device].sort(byName) };
    case "device-removed": return { ...state, devices: state.devices.filter((d) => d.id !== action.id) };
    case "jobs": return { ...state, jobs: action.jobs };
    case "accounts": return { ...state, accounts: action.accounts };
    case "plans": return { ...state, plans: action.plans };
    case "games": setPageNames(action.games); return { ...state, games: action.games };
    case "time-zone": return { ...state, timeZone: action.timeZone };
    case "notices": return { ...state, noticeVersion: state.noticeVersion + 1 };
    case "job-log": return { ...state, logVersion: { ...state.logVersion, [action.id]: (state.logVersion[action.id] ?? 0) + 1 } };
  }
}

/**
 * 读取登录's results as they come (login-report). The latest few are kept, so one that arrives before its request has
 * returned its id is still found.
 */
const loginReports: LoginReportEvent[] = [];
const loginListeners = new Set<(report: LoginReportEvent) => void>();
function heardLoginReport(report: LoginReportEvent) {
  loginReports.unshift(report); loginReports.length = Math.min(loginReports.length, 20);
  loginListeners.forEach((listen) => listen(report));
}
/** Calls [listen] with the result of request [requestId], now if it is already here; returns how to stop. */
export function awaitLoginReport(requestId: string, listen: (report: LoginReportEvent) => void): () => void {
  const seen = loginReports.find((report) => report.requestId === requestId);
  if (seen) { listen(seen); return () => {}; }
  const one = (report: LoginReportEvent) => { if (report.requestId === requestId) { loginListeners.delete(one); listen(report); } };
  loginListeners.add(one);
  return () => { loginListeners.delete(one); };
}

/**
 * Follows the server's event stream: a snapshot first, then changes. The browser retries a dropped stream by itself,
 * but not after an error status (a proxy's 502 during a deploy); then it is opened again here, a little later each time.
 * [signedOut] is called when the session turns out to be gone.
 */
/** [accountChanged]: the server pushed a newer copy of the account (a code redeemed elsewhere, an admin changing the tier). */
export function useConsoleStream(signedOut: () => void, accountChanged: (account: Account) => void = () => {}): { data: ConsoleData; connection: Connection; loaded: boolean; retry: () => void } {
  const [data, dispatch] = useReducer(reduce, empty);
  const [connection, setConnection] = useReducer((_: Connection, next: Connection) => next, "connecting" as Connection);
  const [loaded, setLoaded] = useReducer(() => true, false);
  // Shown once both the stream's snapshot and the games (tasks of each game) are here.
  const [parts, setParts] = useReducer((have: { snapshot: boolean; games: boolean }, part: "snapshot" | "games") => have[part] ? have : { ...have, [part]: true }, { snapshot: false, games: false });
  useEffect(() => { if (parts.snapshot && parts.games) setLoaded(); }, [parts]);
  const leave = useRef(signedOut); leave.current = signedOut;
  const changed = useRef(accountChanged); changed.current = accountChanged;
  const again = useRef(() => {});

  useEffect(() => {
    let stream: EventSource | null = null;
    let retryMs = 2000;
    let timer: number | undefined;
    let stopped = false;
    const json = (event: Event) => JSON.parse((event as MessageEvent<string>).data);
    // Games pushed by the stream since a fetch started win over what that fetch brings back.
    let gamesPushed = 0;
    async function fetchGames(tries = 3) {
      const pushedBefore = gamesPushed;
      try {
        const games = await api<Game[]>("/api/games");
        if (!stopped && gamesPushed === pushedBefore) dispatch({ type: "games", games });
        setParts("games");
      } catch (error) {
        if (error instanceof ApiFailure && error.status === 401) return; // the stream finds that out too
        if (tries > 1 && !stopped) window.setTimeout(() => fetchGames(tries - 1), 3000); else setParts("games");
      }
    }
    function connect() {
      stream?.close();
      const current = new EventSource(apiUrl("/api/events?games=0"), { withCredentials: true });
      stream = current;
      // Fetched beside the stream on every (re)connect: after a gap the games may have changed, and an unchanged list
      // costs one 304.
      fetchGames();
      current.addEventListener("snapshot", (event) => { retryMs = 2000; dispatch({ type: "snapshot", snapshot: json(event) }); setParts("snapshot"); });
      current.addEventListener("device", (event) => dispatch({ type: "device", device: json(event) }));
      current.addEventListener("device-removed", (event) => dispatch({ type: "device-removed", id: json(event).id }));
      current.addEventListener("jobs", (event) => dispatch({ type: "jobs", jobs: json(event) }));
      current.addEventListener("accounts", (event) => dispatch({ type: "accounts", accounts: json(event) }));
      current.addEventListener("plans", (event) => dispatch({ type: "plans", plans: json(event) }));
      current.addEventListener("games", (event) => { gamesPushed++; dispatch({ type: "games", games: json(event) }); });
      current.addEventListener("time-zone", (event) => dispatch({ type: "time-zone", timeZone: json(event).timeZone }));
      current.addEventListener("job-log", (event) => dispatch({ type: "job-log", id: json(event).id }));
      current.addEventListener("login-report", (event) => heardLoginReport(json(event)));
      current.addEventListener("account", (event) => changed.current(json(event)));
      current.addEventListener("notice", () => dispatch({ type: "notices" }));
      current.addEventListener("rules", () => dispatch({ type: "notices" }));
      current.addEventListener("delivery", () => dispatch({ type: "notices" }));
      current.onopen = () => setConnection("live");
      current.onerror = async () => {
        setConnection("lost");
        try { await api("/api/me"); } catch (error) { if (error instanceof ApiFailure && error.status === 401) { current.close(); leave.current(); return; } }
        if (!stopped && stream === current && current.readyState === EventSource.CLOSED) {
          timer = window.setTimeout(() => { if (!stopped && stream === current) connect(); }, retryMs);
          retryMs = Math.min(retryMs * 2, 60000);
        }
      };
    }
    connect();
    // 重试 / 重连: now, not after the growing wait.
    again.current = () => { if (stopped) return; window.clearTimeout(timer); retryMs = 2000; setConnection("connecting"); connect(); };
    return () => { stopped = true; window.clearTimeout(timer); stream?.close(); };
  }, []);
  return { data, connection, loaded, retry: () => again.current() };
}
