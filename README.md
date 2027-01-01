# MailStack — 多站点临时邮箱客户端

桌面客户端（Electron + Vue3），用于批量注册、收信管理多个临时邮箱站点，支持自动收信、验证码提取、发送邮件、账号库管理。

## 功能

- **国际化**：简体中文 / 繁體中文 / English / 日本語 四语实时切换（含站点特点说明、系统通知、日期格式），偏好持久化
- **多主题**：浅色 / 深色 / 跟随系统 三种模式 + 5 种主题色（蓝/绿/紫/橙/红），即时生效并持久化
- **批量注册邮箱**：选择站点 + 域名 + 数量，用户名生成采用**策略模式**（`shared/username.ts`，注册表式，可扩展），内置三种策略：随机（交给站点原生规则）、固定前缀+序号（`myapp1`、`myapp2`…）、模板变量替换（`{n}` 序号、`{n:3}` 补零、`{rand:6}` 随机字母数字、`{alpha:4}` 字母、`{num:4}` 数字、`{hex:6}` 十六进制、`{date}` `{time}`），界面实时预览、失败逐条展示原因；默认策略可在「设置 → 默认用户名生成策略」配置，批量注册页自动带入并允许临时修改
- **自动收信**：后台定时轮询所有启用账号，新邮件系统通知 + 托盘未读角标，点击通知直达收件箱
- **验证码提取**：自动识别邮件中的验证码（中英文上下文）与激活链接，邮件列表一键复制
- **发送邮件**：支持支持发件的站点（见下表），HTML/纯文本
- **账号库管理**：SQLite 持久化保存邮箱凭证、备注、启用开关、搜索、JSON 导入导出（含凭证，可迁移）
- **站点级代理**：每个站点可独立配置代理（如 FlClash `http://127.0.0.1:7890`），默认跟随系统代理

## 支持的站点（已实测）

| 站点 | 接入方式 | 需代理 | 可发件 | 特点 |
|---|---|---|---|---|
| Cloudflare 临时邮件 (sbmlai.de5.net) | 开源 cloudflare_temp_email 官方 API | ❌ 国内直连 | ✅（需站点发件余额） | 免人机验证、自定义前缀、邮箱长期有效、可删邮件/邮箱 |
| 临时邮箱 (linshiyouxiang.net) | 逆向网页接口 | ⚠️ 部分网络需要 | ❌ | 免费8域名+VIP域名7个、Gmail别名、24h网页记忆；客户端保存 (邮箱, mailCode) 凭证可长期收信；带 Cloudflare 防护（已用真实浏览器网络栈通过） |
| mail.tm | 官方 REST API | ⚠️ 国内可能不稳 | ❌ | 文档齐全、JWT、限流8QPS、随机密码由客户端保管 |
| temp-mail.io | 逆向 API（实验性） | ⚠️ 国内可能不稳 | ❌ | 7公共域名、地址即凭证 |

> 排除的站点：1secmail（2024 停服）、mail.gw（拒连）、24mail.chacuo.net（证书过期）

## 开发

```bash
npm install          # 首次安装（自动下载 Electron 预编译依赖）
npm run dev          # 开发模式（热更新）
npm run build        # 构建产物到 out/
npm run typecheck    # TypeScript 检查
npm run dist         # 打包：NSIS 安装包 + 单文件免安装版，输出到 release/
npm run dist:portable # 仅打包单文件免安装版
```

## 打包产物

| 文件 | 类型 | 数据目录 |
|---|---|---|
| `MailStack-1.0.0-setup.exe` | NSIS 安装包 | `%APPDATA%\mail-stack` |
| `MailStack-1.0.0-portable.exe` | 单文件免安装版（双击即用） | 与 exe 同级的 `MailStackData\` |

单文件免安装版说明：

- 仅需这一个 `MailStack-1.0.0-portable.exe`，不依赖任何外部目录或运行库
- 首次双击会在 exe 所在目录自动创建 `MailStackData\` 并初始化 `mailstack.db`（含 accounts / mails / settings 表），数据完全跟随该目录，拷贝整个文件夹即可迁移
- 绿色版每次启动会把自身解压到系统临时目录后再运行，启动比安装版慢几秒属正常
- 若 exe 所在目录不可写（如只读介质），会自动退回系统默认 userData 目录启动

调试模式（主进程真实网络栈实测各站点）：

```bash
MAILSTACK_SMOKE=1 npx electron .            # 全站点：域名列表+创建邮箱+拉收件箱
MAILSTACK_SMOKE=e2e npx electron .          # 端到端：注册→轮询入库→DB读取→OTP提取→导入导出→删除
MAILSTACK_SMOKE=debug:<providerId> npx electron .   # 单站点请求调试
```

## 技术要点

- **网络层**：Electron `session.fetch`（Chromium 网络栈，TLS 指纹真实）+ 完整浏览器请求头，通过 Cloudflare 等防护；不可用时自动回退 `net.request`
- **会话隔离**：每个站点独立 partition session（独立 Cookie/代理配置），linshiyouxiang 的 Cloudflare cookie 与 24h 记忆互不干扰
- **代理**：站点级 `session.setProxy`，未配置时跟随系统代理
- **数据**：better-sqlite3（userData 目录），accounts / mails / settings 三表，WAL 模式
- **安全**：contextIsolation + 预加载白名单 IPC；邮件 HTML 在无脚本沙箱 iframe 中渲染
- **架构**：`MailProvider` 统一接口 + 注册表，新增站点只需实现一个适配器（`electron/main/providers/`），UI 自动展示其特点说明

## 目录结构

```
electron/main/          主进程
  db/                   SQLite（repo.ts 全部数据操作）
  providers/            站点适配器（每站一个文件 + registry 注册表）
  poller.ts             轮询调度（增量入库/通知广播）
  otp.ts                验证码与激活链接提取
  notify.ts             系统通知 + 托盘角标
  ipc.ts                IPC 路由
electron/preload/       contextBridge 安全桥
src/                    Vue3 渲染进程（总览/收件箱/批量注册/发件/设置）
src/i18n/               四语言包（zh-CN/zh-TW/en-US/ja-JP）
src/composables/theme.ts  主题模式 + 主题色（CSS 变量注入）
shared/                 主/渲染进程共享类型
```
