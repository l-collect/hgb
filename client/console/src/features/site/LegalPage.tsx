import { useEffect, type ReactNode } from "react";
import { Mark } from "../../components/ui";
import { Link, paths } from "../../router";
import { Hero, Tile, type Hue, type IconName } from "../dev/kit";
import s from "./Legal.module.css";

const repoUrl = `https://github.com/${import.meta.env.VITE_CODE_REPO}`;

/**
 * 隐私政策 or 服务条款: a page anyone can open, signed in or not, with the home page's bar and foot. The home page ("/")
 * and the docs are the docs build's, so they are plain links.
 */
export function LegalPage({ page }: { page: "privacy" | "terms" }) {
  const [title, body, intro] = page === "privacy" ? ["隐私政策", <Privacy />, PRIVACY_INTRO] : ["服务条款", <Terms />, TERMS_INTRO];
  useEffect(() => { document.title = `${title} · 护肝宝`; window.scrollTo(0, 0); return () => { document.title = "护肝宝控制台"; }; }, [title]);
  return (
    <div className={s.home}>
      <header className={s.top}>
        <nav className={s.bar} aria-label="网站导航">
          <a className={s.brand} href="/" aria-label="护肝宝首页"><Mark /><span>护肝宝</span></a>
          <a className={s.docs} href="/docs/">文档</a>
          <Link className={s.cta} to={paths.tasks}>控制台</Link>
        </nav>
      </header>
      <main className={`${s.wrap} ${s.legal}`}>
        <Hero look={2} className={s.hero}><h1>{title}</h1><span className={s.date}>生效日期：2026 年 12 月 20 日</span>{intro}</Hero>
        {body}
      </main>
      <footer className={s.foot}>
        <div className={`${s.wrap} ${s.row}`}>
          <span className={`${s.brand} ${s.brandSmall}`}><Mark size={22} />护肝宝</span>
          <a href="/docs/">文档</a><a href={`${repoUrl}/releases/latest`}>下载</a><Link to={paths.tasks}>控制台</Link><a href={repoUrl}>GitHub</a><a href={`${repoUrl}/issues`}>反馈问题</a><Link to={paths.privacy}>隐私政策</Link><Link to={paths.terms}>服务条款</Link>
        </div>
      </footer>
    </div>
  );
}

const PRIVACY_INTRO = <p>护肝宝是一个开源项目，代码公开在 GitHub。这份政策说明本站（网页控制台、安卓 App、Windows 客户端连接的这台服务器）怎样处理你的信息。如果你用的是别人自己部署的护肝宝，由那位运营者负责，以他的政策为准。</p>;
const TERMS_INTRO = <p>欢迎使用护肝宝。注册、登录或使用护肝宝（网页控制台、安卓 App、Windows 客户端和本服务器），即表示你同意本条款和<Link to={paths.privacy}>《隐私政策》</Link>。如果不同意，请不要使用。</p>;

/** Each row as a card: its first cell names it, the others are told by the column's name. */
const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <div className={s.cards}>
    <span className="visually-hidden">{head[0]}</span>
    {rows.map((row, i) => { const [icon, hue] = cardLook(String(row[0]));
      return <article key={i}><div className={s.cardHead}><Tile icon={icon} hue={hue} size={44} /><h3>{row[0]}</h3></div>
        <dl>{row.slice(1).map((cell, j) => <div key={j}><dt>{head[j + 1]}</dt><dd>{cell}</dd></div>)}</dl></article>; })}
  </div>
);
function cardLook(name: string): [IconName, Hue] {
  return /邮箱|邮件/.test(name) ? ["user", 1] : /GitHub/.test(name) ? ["dev", 0] : /设备/.test(name) ? ["phone", 4] : /游戏账号/.test(name) ? ["star", 2] : /任务设置/.test(name) ? ["list", 3]
    : /通知渠道/.test(name) ? ["flag", 5] : /时区/.test(name) ? ["clock", 3] : /访问日志/.test(name) ? ["eye", 5] : /Cloudflare/.test(name) ? ["shield", 5] : /Vercel/.test(name) ? ["upload", 3] : ["house", 1];
}

function Privacy() {
  return (
    <>
      <h2>我们收集什么</h2>
      <p>只收集让护肝宝运转所必需的信息：</p>
      <Table head={["信息", "从哪来", "用来做什么"]} rows={[
        ["邮箱地址、密码", "你注册或绑定邮箱时填写", "登录、找回密码、发送验证码和你订阅的通知。密码只保存经过 Argon2id 处理后的结果，任何人都看不到原文"],
        ["GitHub 账号编号和用户名", "你用 GitHub 登录或绑定时由 GitHub 提供", "登录。我们不读取你的仓库，也不保存 GitHub 的访问令牌"],
        ["设备信息：设备名称、系统类型、App 生成的安装编号、在线状态、最后在线时间、装了哪些游戏", "你登录的 App 上报", "在控制台里显示设备，把任务派给正确的设备"],
        ["游戏账号：你起的名字、游戏内编号和昵称", "你填写，或 App 在游戏界面上读到后上报", "区分多个游戏账号，让任务跑在正确的账号上"],
        ["任务设置、计划、作业记录（每一步做了什么、结果如何）、通知记录", "你在控制台设置，App 运行时上报", "定时执行任务，显示运行结果，提醒你出了什么事"],
        ["作业停下时的游戏画面（一张截图）", "作业失败或停下等你处理时，App 上传", "让你在控制台看到停在了哪，排查失败原因"],
        ["AI 兜底时的游戏画面截图和它的回答", "你开了 AI 兜底、脚本认不出画面时，App 上传", "转给你自己配置的 AI 模型服务，让它建议下一步；记录留给你查看"],
        ["通知渠道配置（如钉钉、企业微信机器人地址和密钥）", "你填写", "把通知发到你指定的地方。密钥加密保存"],
        ["计划时区", "你选择", "按你的时间执行计划"],
        ["访问日志：IP 地址、时间、请求的地址", "访问服务器时自动产生", "排查故障、防止滥用"],
      ]} />
      <p className={s.note}><b>不收集</b>：游戏的登录密码（你在游戏里自己输入，护肝宝不读取也不保存）、平时运行时的画面（识别都在你的设备上完成，只有上表列出的作业停下画面和 AI 兜底截图会上传）、通讯录、位置、短信等与任务无关的信息。网站和控制台不使用统计分析或广告追踪。</p>

      <h2>存在哪里，交给了谁</h2>
      <p>我们不出售、不出租你的信息，也不把它用于广告。下面这些服务商在提供服务时会接触到部分信息：</p>
      <Table head={["服务商", "做什么", "接触到什么"]} rows={[
        ["Oracle Cloud（新加坡）", "托管服务器、存放数据库", "上面列出的全部账号数据"],
        ["Cloudflare", "域名解析、HTTPS、防攻击，所有请求都经过它", "IP 地址和请求内容"],
        ["Vercel", "托管网站和网页控制台的页面文件", "访问网页时的 IP 地址"],
        ["阿里云邮件推送", "发送验证码和邮件通知", "你的邮箱地址和邮件内容"],
        ["GitHub", "用 GitHub 登录；托管 App 安装包和任务包的下载", "你在 GitHub 上的登录行为；下载时的 IP 地址"],
        ["你自己配置的通知渠道（钉钉、企业微信、Bark、Webhook 等）", "接收你订阅的通知", "通知的标题和内容"],
        ["你自己配置的 AI 模型服务（如 Anthropic、OpenAI、Google）", "AI 兜底时看画面、建议下一步，用你自己的密钥", "当时的游戏画面截图和正在做的步骤"],
      ]} />
      <p>服务器位于新加坡，你的数据会被传输到中国大陆以外存储和处理。使用护肝宝即表示你知悉这一点。</p>

      <h2>保留多久</h2>
      <ul>
        <li>账号数据：保留到你注销账号为止。注销后立即从数据库删除。</li>
        <li>作业记录（每一步做了什么、结果如何）：保留 90 天，到期自动删除。</li>
        <li>作业停下时的画面、AI 兜底用的截图和回答：保留 30 天，到期自动删除。</li>
        <li>数据库备份：每天备份一次，每次更新服务器前也会备份一次，超过 14 天的自动删除。所以注销后，你的数据最多还会在备份里留存 14 天，期间不会被使用，到期即删除。</li>
        <li>验证码：10 分钟后失效。</li>
        <li>访问日志：保留 14 天。</li>
      </ul>

      <h2>你的权利</h2>
      <ul>
        <li><b>查看和修改</b>：登录控制台即可查看设备、游戏账号、计划、作业记录和通知，并随时修改或删除。</li>
        <li><b>绑定和解绑登录方式</b>：在“我的 → 登录方式”里绑定邮箱或 GitHub，至少保留一种。</li>
        <li><b>合并账号</b>：如果你用邮箱和 GitHub 各注册过一个账号，绑定时证明两个都是你的，即可合并成一个。合并后另一个账号被删除，在浏览器里登录着它的会退出。</li>
        <li><b>注销账号</b>：在“我的”页面底部注销。账号有邮箱时需要输入邮箱验证码。注销会删除账号和其中的全部数据，不能恢复。</li>
        <li><b>导出或其他请求</b>：在 <a href={`${repoUrl}/issues`}>GitHub Issues</a> 提出（请勿在公开 Issue 里写邮箱等个人信息，我们会另行联系你）。</li>
      </ul>

      <h2>未成年人</h2>
      <p>护肝宝面向能够自行管理游戏账号的用户。未满 14 周岁的未成年人请在监护人同意和陪同下使用。</p>

      <h2>安全</h2>
      <p>数据传输全程使用 HTTPS；密码只保存不可逆的处理结果；通知渠道的密钥加密保存；网页登录状态保存在浏览器无法被脚本读取的 Cookie 里。没有任何系统能保证绝对安全，如果发生影响你的安全事件，我们会通过你的邮箱或站内通知告诉你。</p>

      <h2>政策更新</h2>
      <p>政策有变化时，我们会更新这一页并修改顶部的生效日期；重大变化会在控制台里提示。更新后继续使用即表示你接受新的政策。</p>
    </>
  );
}

function Terms() {
  return (
    <>
      <h2>1. 护肝宝是什么</h2>
      <p>护肝宝是一个开源的游戏日常辅助工具：在你自己的设备上，按你的设置自动完成游戏里的重复操作，并在控制台里显示运行情况。本站提供的云端服务免费，用于在你的多台设备之间同步设置、安排计划和发送通知。</p>
      <p>护肝宝的代码按其开源许可证发布，许可证见 <a href={repoUrl}>代码仓库</a>。本条款约束的是你对本站服务的使用。</p>

      <h2>2. 账号</h2>
      <ul>
        <li>你可以用邮箱或 GitHub 账号登录。请保管好自己的密码和设备，账号下的操作视为你本人所为。</li>
        <li>一个人可以把邮箱和 GitHub 绑定到同一个账号，也可以把自己的两个账号合并。不要试图登录、合并或控制别人的账号。</li>
        <li>你可以随时在“我的”里注销账号，注销后数据不可恢复。</li>
      </ul>

      <h2>3. 你需要遵守的</h2>
      <ul>
        <li><b>游戏规则由你自己负责。</b> 使用自动化工具可能违反游戏运营方的用户协议，可能导致警告、限制或封号。是否使用、在哪些游戏和账号上使用，由你自行判断并承担后果。护肝宝与任何游戏的开发商和运营方没有关联，也没有得到它们的授权。</li>
        <li>不要用护肝宝做违法的事，不要侵犯他人权益。</li>
        <li>不要攻击、干扰或滥用服务器，例如大量注册账号、高频请求、试图绕过限制或访问他人数据。</li>
        <li>你上传或发布的任务包、配置和其他内容，须由你有权使用，并对其负责。</li>
      </ul>
      <p>违反以上规定的，我们可以不经通知暂停或终止你的账号。</p>

      <h2>4. 我们不保证的</h2>
      <ul>
        <li>护肝宝按“现状”提供。我们尽力让它可靠，但不保证服务不中断、没有错误，也不保证任务一定成功、一定按时执行，或结果完全正确。</li>
        <li>游戏更新可能让任务暂时失效，需要等任务包更新。</li>
        <li>服务器可能为了维护、升级或其他原因暂停，我们会尽量提前告知。</li>
        <li>在法律允许的范围内，对于因使用或无法使用护肝宝造成的任何损失（包括但不限于游戏账号被处罚、游戏内资源损失、数据丢失），我们不承担责任。</li>
      </ul>

      <h2>5. 服务的变更和终止</h2>
      <p>本站是个人维护的免费服务。我们可能修改、暂停或停止部分或全部服务；停止前会提前在网站或控制台公告，并给你时间导出数据。代码开源，你也可以自己部署一套。</p>

      <h2>6. 条款更新</h2>
      <p>条款有变化时，我们会更新这一页并修改顶部的生效日期；重大变化会在控制台里提示。更新后继续使用即表示你接受新的条款。</p>

      <h2>7. 联系我们</h2>
      <p>对本条款或服务有疑问，请在 <a href={`${repoUrl}/issues`}>GitHub Issues</a> 提出。</p>
    </>
  );
}
