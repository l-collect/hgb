import { useState } from "react";
import { api, enc } from "../../api/client";
import type { App, Device, GameAccount } from "../../api/types";
import { Button, Field, Form, Message, TextSelect, ui } from "../../components/ui";
import { useAction } from "../../components/useAction";
import { isComputer } from "../../format";
import { useConsole } from "../../state/context";
import { setCurrentAccount } from "../../state/currentAccount";
import s from "./AddByHand.module.css";

export interface Place { device: Device; app: App }
/** The apps of [gameId] on every device; [free] only those no saved account is signed in to. */
export function placesOf(devices: Device[], gameId: string, free = false): Place[] {
  return devices.flatMap((device) => device.apps.filter((app) => app.gameId === gameId && !(free && app.accountId)).map((app) => ({ device, app })));
}
export const placeName = ({ device, app }: Place) => device.apps.length > 1 || isComputer(device.platform) ? `${device.name} · ${app.name}` : device.name;

/** Says [accountId] is the one signed in to [place]'s game: jobs for it go there without a switch. */
export const bindAccount = ({ device, app }: Place, accountId: string) =>
  api(`/api/devices/${enc(device.id)}/apps/${enc(app.key)}`, { method: "PUT", body: { accountId, defaultAccountId: app.defaultAccountId } });

/**
 * Adds an account by its name alone and ties it to the emulator or phone the game is signed in on. For where 护肝宝 cannot
 * read the login itself: a computer, or a phone without Root. The tie is what lets the first run start.
 */
export function AddByHand({ gameId, done }: { gameId: string; done?: (account: GameAccount) => void }) {
  const { data } = useConsole();
  const places = placesOf(data.devices, gameId, true);
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState("");
  const { busy, message, run } = useAction();
  const keyOf = ({ device, app }: Place) => JSON.stringify([device.id, app.key]);
  const place = places.find((item) => keyOf(item) === chosen) ?? places[0];
  const submit = () => run(async () => {
    // Made on an earlier try whose tie failed: only tie it now.
    const made = data.accounts.find((account) => account.gameId === gameId && account.name === name.trim());
    const unbound = made && !data.devices.some((device) => device.apps.some((app) => app.accountId === made.id));
    const account = made && unbound ? made : await api<GameAccount>("/api/accounts", { method: "POST", body: { gameId, name: name.trim(), uid: null, nickname: null } });
    if (place) await bindAccount(place, account.id);
    if (data.accounts.length > 0) setCurrentAccount(account.id);
    setName(""); done?.(account);
  });
  return (
    <>
      <Form className={s.form} onSubmit={submit}>
        <Field label="账号名称" className={s.name}><input type="text" placeholder="如：主号" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {places.length > 1 && place && <Field label="登录在"><TextSelect label="登录在哪里" value={keyOf(place)} onChange={setChosen} options={places.map((item): [string, string] => [keyOf(item), placeName(item)])} /></Field>}
        <Button variant="primary" type="submit" disabled={busy || !name.trim()}>{busy ? "添加中…" : "添加"}</Button>
      </Form>
      {places.length === 1 && place && <span className={ui.tiny}>登录在 {placeName(place)}</span>}
      <Message text={message?.text} ok={message?.ok} />
    </>
  );
}
