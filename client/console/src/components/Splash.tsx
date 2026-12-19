import { useEffect, useState } from "react";
import { Button, Mark } from "./ui";
import s from "./Splash.module.css";

/**
 * The first wait, before anything is known: the mark and 「正在连接…」 in the middle of the screen. Past [slowAfter] ms it
 * says the server is slow and offers 重试, since a slow start (a cold server) is not a failure; 连不上服务器 is kept for
 * a read that actually failed.
 */
export function Splash({ retry, slowAfter = 5000 }: { retry?: () => void; slowAfter?: number }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setSlow(true), slowAfter); return () => window.clearTimeout(timer); }, [slowAfter]);
  return (
    <div className={s.splash} role="status" aria-live="polite">
      <span className={s.mark}><Mark size={44} /></span>
      <span className={s.text}>{slow ? "服务器响应慢，还在等" : "正在连接…"}</span>
      {slow && retry && <Button small onClick={retry}>重试</Button>}
    </div>
  );
}

/**
 * The page while the console's first data is on its way: grey blocks where the header, the cards and the rows will be,
 * so the frame does not jump when they arrive. Past [slowAfter] ms a line above them says the server is slow, with 重试.
 */
export function PageSkeleton({ retry, slowAfter = 5000 }: { retry?: () => void; slowAfter?: number }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setSlow(true), slowAfter); return () => window.clearTimeout(timer); }, [slowAfter]);
  return (
    <div className={s.page} role="status" aria-live="polite" aria-label="读取中">
      {slow && <p className={s.slow}>服务器响应慢，还在等{retry && <Button small variant="link" onClick={retry}>重试</Button>}</p>}
      <span className={`${s.block} ${s.title}`} />
      <span className={`${s.block} ${s.strip}`} />
      <div className={s.cols}>
        <span className={`${s.block} ${s.card}`} />
        <span className={`${s.block} ${s.card}`} />
      </div>
      <span className={`${s.block} ${s.tall}`} />
    </div>
  );
}
