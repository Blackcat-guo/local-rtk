# local-rtk（DSH Desktop 原生插件）

在 [DeepSeek Harness](https://github.com/deepseek-ai/DeepSeek-Harness) Desktop 中展示本机 [RTK](https://github.com/rtk-ai/rtk)（Rust Token Killer）的状态与 token 节省统计，并提供 rtk 行为开关。数据全部来自本机 `rtk` 可执行文件，插件不伪造、不快照、不硬编码任何数字。

- 适用宿主：DSH Desktop `0.3.0-rc.4` 至 `0.4.x`（`engines.dsh: ">=0.3.0-rc.4 <0.5.0-0"`，已在 `0.4.0-rc.2` 上验证加载，未申请版本豁免）
- 适用 rtk：`1.4.0`（面板按 `rtk gain --all --format json` 的 `summary` 读取）

## 界面入口

| 入口 | 位置 | 说明 |
|---|---|---|
| 侧栏图标 | `sidebar.panellist`，id `local-rtk`，order 32 | 闪电图标，点击后打开主面板 |
| 主面板 | `main`，key `local-rtk` | 状态卡、节省统计、行为开关、配置文件信息 |

面板为原生 React 渲染（`lib/client.js` 通过 `window.__ModuleLoader__.load` 注册，`require("react")` 取宿主提供的 React），不使用 iframe，不引用 `@deepseek-ai/dsh-client-ui-primitives`，样式只用宿主主题 token（`--dsw-alias-*`），跟随明暗主题。

## 数据通道

Host 半（`lib/index.js`）在 `webServer` 上注册两个精确 POST 路由，Client 半用 `fetch(new URL("api/local-rtk/…", document.baseURI))` 调用：

| 路由 | 作用 |
|---|---|
| `POST /api/local-rtk/describe` | 读取 rtk 版本/路径、配置文件位置与开关值、`rtk gain` 统计 |
| `POST /api/local-rtk/setting` | 修改一个开关（`{ id, value }`） |

守卫（`lib/bridge.js`）：仅 POST、仅回环地址同源（校验 `Host`、`Origin`、`sec-fetch-site`、socket 远端地址）；宿主提供 `connection` 服务时同时遵守其 `admit()` / `requestRejection()` 裁决。

### RTK 调用路径（`lib/rtk.js`）

1. `resolveRtkCommand()`：先在 PATH 中查找 `rtk`（Windows 为 `rtk.exe`/`rtk.com`），找不到时回退到 `~/.cargo/bin/rtk`。
2. `runExecutable(file, args, timeoutMs)`：一律 `execFile(file, args, { timeout, shell: false, windowsHide: true })`，参数为数组、不拼接 shell、带超时；失败归类为 `missing` / `timeout` / `permission` / `exit`。
3. `rtk --version`（超时 3s）→ 状态卡。
4. `rtk gain --all --format json`（超时 8s）→ `parseGainJson()` 取 `summary` → `gainMetrics()` / `gainView()`。
   面板展示：已节省 tokens、平均节省率（`avg_savings_pct`，保留 1 位小数）、命令数（`total_commands`），以及输入/输出 tokens 与平均耗时；数值只做千分位与百分号格式化，原始 `summary` 同时随响应返回以便核对。
5. 缺少 rtk、超时、权限不足、输出无法解析时，`describe` 仍返回 200 与结构化 `rtk.error` / `statsError`，面板显示可读的中文/英文降级提示，不展示任何替代数字。

## 行为开关

开关清单（`lib/toml.js` 的 `TOGGLES`）与 rtk 配置键一一对应，面板只展示与改写这五项：

| 开关 | 配置键 | 默认 |
|---|---|---|
| Token 统计 | `[tracking] enabled` | `true` |
| 表情符号 | `[display] emoji` | `true` |
| 彩色输出 | `[display] colors` | `true` |
| 匿名遥测 | `[telemetry] enabled` | `false` |
| Agent 提示级别 | `[awareness] level`（`default`/`high`/`full`） | `default` |

约束：

- 配置文件路径按本机 rtk 实际使用的规则解析：Windows 上观测到 rtk 1.4.0 使用 `%APPDATA%\rtk\config.toml`（本插件在取不到 `APPDATA` 时回退到 `~\AppData\Roaming\rtk\config.toml`）；macOS `~/Library/Application Support/rtk/config.toml`；Linux `$XDG_CONFIG_HOME/rtk/config.toml`（默认 `~/.config/rtk/config.toml`）。
- 只改写目标小节里的目标键，其余行（含注释、数组、行尾注释、CRLF）原样保留。
- 写入前把原文件复制为 `config.toml.bak`；值未变化时不写盘、不产生备份。
- 读取状态（打开面板、插件加载）从不写配置、不创建配置；只有用户显式切换开关且配置尚不存在时，才调用 `rtk config --create` 让 rtk 自己生成默认配置。`config --create` 失败（返回非成功结果）时插件不写盘，返回 `config-create-failed` 与底层 `failure`，面板显示错误；若文件刚刚被 rtk 创建而请求值本就等于默认值，则返回 `created: true, changed: false`（文件已创建、值未改写）。
- 遥测默认关闭，插件不会自动开启。

## 安装

在 DSH Desktop 的插件管理里安装本目录或 GitHub 来源：官方 `plugin_manager` 的 `install_bundle` 支持本地目录，或以 `github:Blackcat-guo/local-rtk#<40 位 commit>` 作为安装规格（推荐固定 commit，见下方“更新渠道”）。

## 更新渠道（GitHub）与已知限制

- `package.json` 的 `repository` 指向 <https://github.com/Blackcat-guo/local-rtk>，仓库 `origin` 保持为同一地址；本插件不实现、也不声称任何上游自动检查更新能力。
- 插件的更新能力由 DSH 插件管理器决定：只有以 `github:Blackcat-guo/local-rtk#<40 位完整 commit>` 安装的依赖会被归类为 `git` 更新来源（即 DSH 的 git 更新渠道），之后需由用户手动触发更新；`branch`/`tag`/版本范围/本地链接安装不会被自动更新。
- 发布与升级：v0.3.1 已提交并推送到 <https://github.com/Blackcat-guo/local-rtk> 的 `main`（适配 DSH 0.4：`connection:authentication` 服务键与放宽的 `engines.dsh`）。当前交付实例已由 DSH 官方插件管理器按固定到 GitHub 完整 commit 的依赖安装并加载，不是 `link:` 本地符号链接。安装或升级时，把 `github:Blackcat-guo/local-rtk#<目标提交的 40 位完整 commit>` 交给 DSH 插件管理；更新由用户手动触发并指向新的目标提交。仅推送新 commit 到 `main` 不会让已安装的旧 pin 自动升级，`branch`/`tag`/版本范围/本地链接安装也不会进入自动更新渠道。
- 插件不会自行改 DSH 安装目录、不会申请版本豁免、不依赖 `dshGo`。

## 测试

```sh
node --test test/       # 47 个用例：TOML、rtk 调用与降级、桥接守卫、打包与客户端注册
npm run check           # 逐个检查 Host/Client 入口的语法
```

其中 `live:` 用例会调用本机真实 `rtk gain --all --format json`，未安装 rtk 时自动跳过。

## 文件结构

- `package.json` — DSH bundle 清单（`dsh.bundle.patch`、`dsh.client`、`engines.dsh`、`exports`、`repository`）
- `cordis.patch.yml` — Cordis 装配（行 id/name 均为 `local-rtk`）
- `lib/index.js` — Host 入口：在 `webServer` 注册桥接路由
- `lib/bridge.js` — 本机同源守卫与两个 POST 路由
- `lib/rtk.js` — 定位并执行 rtk、解析 `gain`、读写 config.toml 开关
- `lib/toml.js` — 纯函数：TOML 解析/定点改写、开关 schema、数字格式化
- `lib/client.js` — 浏览器入口：侧栏图标 + 主面板（Apple 风格、主题 token）
- `locale/en.json`、`locale/zh.json` — 插件元信息
- `icon.svg` — 插件图标
- `test/*.test.js` — `node --test` 测试
