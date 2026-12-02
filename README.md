# RTK 省 Token（DSH 原生插件）

给 dsh-go 手机 App 用的 RTK 面板插件。RTK（Rust Token Killer）是一个单二进制 CLI 代理，通过压缩常见开发命令的输出减少 LLM Token 消耗。

> 这是**原生界面版**：出现在 dsh-go App 的会话标签页 / 功能入口；Web 设置页版本见 [`rtk-settings`](https://github.com/Blackcat-guo/rtk-settings)。两者互不影响。

## 功能

- 探测本机是否安装 RTK（`rtk --version`）
- 在面板中读取 `rtk gain` 的节省数据，显示节省的 Token
- 提供 RTK 官网与安装命令入口

## 安装

```sh
dsh plugin --profile web add /path/to/local-rtk
```

安装后重启引擎，在 App 的功能入口或会话页标签中打开「RTK 设置」。

## 前置条件

- DSH `>=0.2.1-rc.2 <0.3.0-0`
- RTK CLI（[rtk-ai/rtk](https://github.com/rtk-ai/rtk)），安装命令：

```sh
curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh | sh
```

## 文件结构

- `package.json` — 插件清单与 dshGo 面板声明（`session.tab` / `features`）
- `lib/index.js` — 原生面板逻辑
- `cordis.patch.yml` — Cordis 装配
