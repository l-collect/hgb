import { TextSelect } from "../components/ui";
import { accountLabel } from "../format";
import { leave } from "../router";
import { setCurrentAccount, useCurrentAccountId } from "../state/currentAccount";
import { useConsole } from "../state/context";
import s from "./Shell.module.css";

/**
 * Which game account the console looks at, in the top bar: 全部账号 or one. Every section follows it, so no page has a
 * picker of its own. Hidden with fewer than two accounts, where there is nothing to choose. Switching with unsaved
 * edits asks first, as leaving the page would.
 */
export function AccountSwitch({ compact }: { compact?: boolean }) {
  const { data } = useConsole();
  const id = useCurrentAccountId(data.accounts);
  if (data.accounts.length < 2) return null;
  const options: [string, string][] = [["", "全部账号"], ...data.accounts.map((account): [string, string] => [account.id, compact ? account.name : accountLabel(account)])];
  return (
    <span className={compact ? s.accountSwitchCompact : s.accountSwitch}>
      {!compact && <span className={s.accountSwitchLabel}>账号</span>}
      <TextSelect label="切换账号" value={id} options={options} onChange={(next) => leave(() => setCurrentAccount(next))} />
    </span>
  );
}
