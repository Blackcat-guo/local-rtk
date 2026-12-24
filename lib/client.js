window.__ModuleLoader__.load({
  id: "local-rtk",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");
    var h = React.createElement;
    "use strict";

    // ---------------------------------------------------------------------
    // Constants
    // ---------------------------------------------------------------------
    var BRIDGE_PATH = "api/local-rtk";

    var TEXT = {
      zh: {
        name: "RTK",
        subtitle: "本机 rtk 状态与 token 节省统计",
        refresh: "刷新",
        refreshing: "读取中…",
        loading: "正在读取本机 rtk 数据…",
        statusTitle: "RTK 状态",
        installed: "已安装",
        missing: "未检测到 rtk",
        versionLabel: "版本",
        sourceLabel: "来源",
        sourcePath: "PATH 中的 rtk",
        sourceCargo: "Cargo 安装目录（~/.cargo/bin）",
        pathLabel: "可执行文件",
        statsTitle: "节省统计",
        saved: "已节省 tokens",
        rate: "平均节省率",
        commands: "命令数",
        input: "输入 tokens",
        output: "输出 tokens",
        avgTime: "平均耗时",
        ms: "ms",
        statsSource: "数据来自本机执行 rtk gain --all --format json 的 summary，未做换算。",
        statsUnavailable: "统计暂不可用",
        settingsTitle: "行为开关",
        settingsNote: "只改写对应的小节与键，写入前自动留一份 config.toml.bak 备份；不会改动其它配置。",
        configTitle: "配置文件",
        configPathLabel: "路径",
        configStateLabel: "状态",
        configExists: "已存在",
        configMissing: "尚未创建（切换开关时会由 rtk 创建）",
        updatedAt: "读取时间",
        footer: "面板只读展示状态与统计；遥测默认关闭，只有你手动拨动开关才会改写 rtk 配置。",
        savedOk: "已写入",
        unchanged: "值未变化",
        settingFail: "写入失败",
        err: {
          missing: "未找到 rtk 可执行文件：请确认已安装 rtk 1.4.0，且 rtk 位于 PATH 或 ~/.cargo/bin 中。",
          timeout: "rtk 响应超时，请稍后重试。",
          permission: "rtk 没有执行权限，请检查该文件的权限。",
          exit: "rtk 运行失败。",
          empty: "rtk gain 暂无数据。",
          parse: "rtk gain 的输出无法解析为 JSON。",
          "config-unreadable": "配置文件无法读取。",
          bridge: "无法连接本机 RTK 桥接接口，请确认插件宿主端已启用。",
          "admission-rejected": "宿主拒绝了本地桥接请求。",
          forbidden: "只接受本机同源请求。",
        },
        codes: {
          "unknown-setting": "未知的开关",
          "invalid-value": "取值无效",
          "rtk-missing": "未找到 rtk",
          "rtk-unavailable": "rtk 没有响应",
          "write-failed": "无法写入配置文件",
          "config-create-failed": "rtk 无法创建默认配置（rtk config --create 失败）",
        },
      },
      en: {
        name: "RTK",
        subtitle: "Local rtk status and token savings",
        refresh: "Refresh",
        refreshing: "Reading…",
        loading: "Reading local rtk data…",
        statusTitle: "RTK status",
        installed: "Installed",
        missing: "rtk not found",
        versionLabel: "Version",
        sourceLabel: "Source",
        sourcePath: "rtk on PATH",
        sourceCargo: "Cargo bin directory (~/.cargo/bin)",
        pathLabel: "Executable",
        statsTitle: "Savings",
        saved: "Tokens saved",
        rate: "Avg. savings",
        commands: "Commands",
        input: "Input tokens",
        output: "Output tokens",
        avgTime: "Avg. time",
        ms: "ms",
        statsSource: "Values come straight from the summary of `rtk gain --all --format json` run locally; nothing is converted.",
        statsUnavailable: "Statistics unavailable",
        settingsTitle: "Behavior switches",
        settingsNote: "Only the matching section and key are rewritten, after a config.toml.bak backup; nothing else in the file is touched.",
        configTitle: "Config file",
        configPathLabel: "Path",
        configStateLabel: "State",
        configExists: "Present",
        configMissing: "Not created yet (rtk creates it when you flip a switch)",
        updatedAt: "Read at",
        footer: "The panel is read-only for status and savings. Telemetry is off by default; rtk config is rewritten only when you flip a switch yourself.",
        savedOk: "Written",
        unchanged: "No change",
        settingFail: "Could not write",
        err: {
          missing: "rtk executable not found: install rtk 1.4.0 and make sure the binary is on PATH or in ~/.cargo/bin.",
          timeout: "rtk did not answer in time, please try again.",
          permission: "rtk is not executable; check the file permissions.",
          exit: "rtk failed to run.",
          empty: "rtk gain returned no data yet.",
          parse: "rtk gain output could not be parsed as JSON.",
          "config-unreadable": "The config file could not be read.",
          bridge: "Could not reach the local RTK bridge; make sure the host half of the plugin is active.",
          "admission-rejected": "The host rejected the local bridge request.",
          forbidden: "Only same-origin requests from this machine are accepted.",
        },
        codes: {
          "unknown-setting": "Unknown switch",
          "invalid-value": "Invalid value",
          "rtk-missing": "rtk not found",
          "rtk-unavailable": "rtk did not respond",
          "write-failed": "Could not write the config file",
          "config-create-failed": "rtk could not create its default config (rtk config --create failed)",
        },
      },
    };

    // ---------------------------------------------------------------------
    // Host locale (optional service): follow the app language, otherwise the
    // browser language, otherwise English.
    // ---------------------------------------------------------------------
    var localeFace = null;
    var localeListeners = new Set();
    function subscribeLocale(listener) {
      localeListeners.add(listener);
      return function () {
        localeListeners.delete(listener);
      };
    }
    function notifyLocale() {
      localeListeners.forEach(function (listener) {
        try {
          listener();
        } catch {}
      });
    }
    function langId(value) {
      return String(value == null ? "" : value)
        .trim()
        .toLowerCase()
        .split(/[-_]/)[0];
    }
    function currentLang() {
      var snapshot = null;
      try {
        snapshot = localeFace && typeof localeFace.getSnapshot === "function" ? localeFace.getSnapshot() : null;
      } catch {
        snapshot = null;
      }
      var active = langId(snapshot && snapshot.active);
      if (active === "zh") return "zh";
      if (active === "en") return "en";
      var nav = typeof navigator === "undefined" ? "" : (navigator.languages && navigator.languages[0]) || navigator.language;
      return langId(nav) === "zh" ? "zh" : "en";
    }
    function useLang() {
      return React.useSyncExternalStore(subscribeLocale, currentLang, currentLang);
    }
    /** Pick a localized string from `{zh, en}` or return a plain string. */
    function loc(value, lang) {
      if (value == null) return "";
      if (typeof value === "string") return value;
      return value[lang] || value.zh || value.en || "";
    }

    // ---------------------------------------------------------------------
    // Bridge client
    // ---------------------------------------------------------------------
    function bridgeUrl(endpoint) {
      return new URL(BRIDGE_PATH + "/" + endpoint, document.baseURI).toString();
    }
    function bridgeError(code, message) {
      var error = new Error(message || code);
      error.rtkCode = code;
      return error;
    }
    async function bridgePost(endpoint, body, timeoutMs) {
      var response;
      try {
        response = await fetch(bridgeUrl(endpoint), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body || {}),
          signal: AbortSignal.timeout(timeoutMs || 15000),
        });
      } catch (error) {
        if (error && (error.name === "TimeoutError" || error.name === "AbortError")) throw bridgeError("timeout", "timeout");
        throw bridgeError("bridge", error && error.message ? error.message : "network error");
      }
      var payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!response.ok) {
        var code = (payload && (payload.code || payload.error)) || "http-" + response.status;
        throw bridgeError(code, (payload && (payload.message || payload.error)) || "HTTP " + response.status);
      }
      if (!payload || typeof payload !== "object") throw bridgeError("bridge", "empty bridge response");
      return payload;
    }
    function describeError(error) {
      if (!error) return { code: "bridge" };
      if (error.rtkCode === "timeout") return { code: "timeout" };
      if (error.rtkCode) return { code: error.rtkCode, detail: error.message || "" };
      return { code: "bridge", detail: error.message || "" };
    }

    function useRtk() {
      var stateTuple = React.useState({ phase: "loading", data: null, error: null });
      var state = stateTuple[0];
      var setState = stateTuple[1];
      var seq = React.useRef(0);
      var load = React.useCallback(function () {
        var mine = ++seq.current;
        setState(function (prev) {
          // Keep the previous error visible while a retry is in flight; it is
          // cleared only when a describe call actually succeeds.
          return { phase: prev.data ? "refreshing" : "loading", data: prev.data, error: prev.error || null };
        });
        bridgePost("describe", {}, 20000).then(
          function (data) {
            if (mine !== seq.current) return;
            setState({ phase: "ready", data: data, error: null });
          },
          function (error) {
            if (mine !== seq.current) return;
            var info = describeError(error);
            setState(function (prev) {
              // Keep the last good data on screen, but leave the busy state so
              // the error is visible and Refresh can be pressed again.
              return { phase: "error", data: prev.data, error: info };
            });
          }
        );
      }, []);
      React.useEffect(function () {
        load();
        return function () {
          seq.current++;
        };
      }, [load]);
      return { state: state, refresh: load };
    }

    // ---------------------------------------------------------------------
    // Icons
    // ---------------------------------------------------------------------
    function RtkPanelIcon(props) {
      var size = typeof props === "number" ? props : (props && typeof props.size === "number" ? props.size : 18);
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
        h("path", {
          d: "M13 2 4.2 13.4h5.6L8.8 22l8.9-11.6h-5.6L13 2Z",
          stroke: "currentColor",
          strokeWidth: "1.7",
          strokeLinejoin: "round",
          strokeLinecap: "round",
        })
      );
    }

    // ---------------------------------------------------------------------
    // Styles (component-local <style>, theme tokens only)
    // ---------------------------------------------------------------------
    var CSS = [
      ".lrtk-page{height:100%;min-height:0;overflow-y:auto;box-sizing:border-box;padding:24px 28px 40px;color:var(--dsw-alias-label-primary);font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI',system-ui,sans-serif;-webkit-font-smoothing:antialiased}",
      ".lrtk-wrap{max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:14px}",
      ".lrtk-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding:2px 4px 6px}",
      ".lrtk-eyebrow{font-size:11px;font-weight:600;letter-spacing:.08em;color:var(--dsw-alias-label-secondary);text-transform:uppercase}",
      ".lrtk-title{margin:2px 0 0;font-size:28px;line-height:1.15;font-weight:700;letter-spacing:-.02em}",
      ".lrtk-sub{margin:4px 0 0;font-size:13px;color:var(--dsw-alias-label-secondary)}",
      ".lrtk-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;font-weight:500;padding:7px 14px;border-radius:999px;cursor:pointer;transition:background .16s ease,transform .16s ease;white-space:nowrap}",
      ".lrtk-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}",
      ".lrtk-btn:active:not(:disabled){transform:scale(.97)}",
      ".lrtk-btn:disabled{opacity:.55;cursor:default}",
      ".lrtk-btn:focus-visible,.lrtk-switch:focus-visible,.lrtk-segBtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}",
      ".lrtk-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:16px;padding:18px 20px;display:flex;flex-direction:column;gap:12px;min-width:0}",
      ".lrtk-cardHead{display:flex;align-items:center;justify-content:space-between;gap:12px}",
      ".lrtk-h2{margin:0;font-size:15px;font-weight:600;letter-spacing:-.01em}",
      ".lrtk-badge{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:500;padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);white-space:nowrap}",
      ".lrtk-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary);display:inline-block;flex:none}",
      ".lrtk-badge.is-ok .lrtk-dot{background:var(--dsw-alias-state-success-primary)}",
      ".lrtk-badge.is-ok{color:var(--dsw-alias-state-success-primary)}",
      ".lrtk-badge.is-bad .lrtk-dot{background:var(--dsw-alias-state-error-primary)}",
      ".lrtk-badge.is-bad{color:var(--dsw-alias-state-error-primary)}",
      ".lrtk-kv{display:flex;flex-direction:column;gap:8px;margin:0}",
      ".lrtk-kvRow{display:flex;justify-content:space-between;align-items:baseline;gap:16px;font-size:13px}",
      ".lrtk-kvLabel{color:var(--dsw-alias-label-secondary);flex:none}",
      ".lrtk-kvValue{color:var(--dsw-alias-label-primary);font-weight:500;text-align:right;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".lrtk-kvValue.is-mono{font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-size:12px;font-weight:400}",
      ".lrtk-kvValue.is-wrap{white-space:normal;overflow-wrap:anywhere}",
      ".lrtk-msg{margin:0;font-size:12.5px;line-height:1.5;padding:9px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".lrtk-msg.is-error{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}",
      ".lrtk-msg.is-ok{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}",
      ".lrtk-detail{margin:4px 0 0;font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-size:11.5px;opacity:.85;overflow-wrap:anywhere}",
      ".lrtk-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}",
      ".lrtk-metric{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:14px 14px 12px;display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".lrtk-metricValue{font-size:26px;line-height:1.15;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".lrtk-metricValue.is-accent{color:var(--dsw-alias-brand-primary)}",
      ".lrtk-metricLabel{font-size:12px;color:var(--dsw-alias-label-secondary)}",
      ".lrtk-substats{display:flex;flex-wrap:wrap;gap:8px}",
      ".lrtk-chip{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:4px 10px}",
      ".lrtk-chip b{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums}",
      ".lrtk-srcNote{margin:0;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary)}",
      ".lrtk-row{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:11px 0;border-top:1px solid var(--dsw-alias-border-l1)}",
      ".lrtk-row:first-of-type{border-top:0;padding-top:2px}",
      ".lrtk-rowText{min-width:0;display:flex;flex-direction:column;gap:3px;align-items:flex-start}",
      ".lrtk-rowTitle{font-size:13.5px;font-weight:550}",
      ".lrtk-rowDesc{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.45}",
      ".lrtk-key{font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-size:11px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;padding:1px 6px;margin-top:2px}",
      ".lrtk-switch{position:relative;flex:none;width:42px;height:25px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);cursor:pointer;padding:0;transition:background .18s ease,border-color .18s ease}",
      ".lrtk-switch.is-on{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}",
      ".lrtk-switch:disabled{opacity:.55;cursor:default}",
      ".lrtk-knob{position:absolute;top:2px;left:2px;width:19px;height:19px;border-radius:50%;background:var(--dsw-alias-bg-base);transition:transform .18s cubic-bezier(.3,.7,.4,1);display:block}",
      ".lrtk-switch.is-on .lrtk-knob{transform:translateX(17px)}",
      ".lrtk-seg{display:inline-flex;flex:none;padding:2px;gap:2px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}",
      ".lrtk-segBtn{appearance:none;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;font-weight:500;padding:4px 10px;border-radius:8px;cursor:pointer;text-transform:capitalize}",
      ".lrtk-segBtn.is-on{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1)}",
      ".lrtk-segBtn:disabled{opacity:.55;cursor:default}",
      ".lrtk-foot{margin:0;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary)}",
      ".lrtk-loading{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--dsw-alias-label-secondary);padding:6px 4px}",
      ".lrtk-spinner{width:14px;height:14px;border-radius:50%;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);animation:lrtk-spin .8s linear infinite;display:inline-block;flex:none}",
      "@keyframes lrtk-spin{to{transform:rotate(360deg)}}",
      "@media (max-width:560px){.lrtk-metrics{grid-template-columns:1fr}.lrtk-page{padding:18px 16px 32px}.lrtk-head{flex-direction:column;align-items:flex-start}}",
      "@media (prefers-reduced-motion:reduce){.lrtk-spinner{animation:none}.lrtk-switch,.lrtk-knob,.lrtk-btn{transition:none}}",
    ].join("\n");

    // ---------------------------------------------------------------------
    // Small view helpers
    // ---------------------------------------------------------------------
    function failureText(failure, t) {
      var kind = failure && failure.kind ? failure.kind : "exit";
      return t.err[kind] || t.err.exit;
    }
    function formatWhen(iso, lang) {
      try {
        return new Date(iso).toLocaleString(lang === "zh" ? "zh-CN" : "en-US", { hour12: false });
      } catch {
        return String(iso || "");
      }
    }
    function kvRow(label, value, opts) {
      var o = opts || {};
      return h(
        "div",
        { className: "lrtk-kvRow", key: o.key || label },
        h("span", { className: "lrtk-kvLabel" }, label),
        h("span", { className: "lrtk-kvValue" + (o.mono ? " is-mono" : "") + (o.wrap ? " is-wrap" : ""), title: typeof value === "string" ? value : undefined }, value)
      );
    }
    function metricCell(label, value, accent) {
      return h(
        "div",
        { className: "lrtk-metric", key: label },
        h("span", { className: "lrtk-metricValue" + (accent ? " is-accent" : "") }, value == null ? "—" : value),
        h("span", { className: "lrtk-metricLabel" }, label)
      );
    }
    function chip(label, value) {
      return h("span", { className: "lrtk-chip", key: label }, label, " ", h("b", null, value == null ? "—" : value));
    }

    // ---------------------------------------------------------------------
    // Cards
    // ---------------------------------------------------------------------
    function StatusCard(props) {
      var data = props.data;
      var t = props.t;
      var rtk = data.rtk || {};
      return h(
        "section",
        { className: "lrtk-card" },
        h(
          "div",
          { className: "lrtk-cardHead" },
          h("h2", { className: "lrtk-h2" }, t.statusTitle),
          h("span", { className: "lrtk-badge " + (rtk.installed ? "is-ok" : "is-bad") }, h("span", { className: "lrtk-dot" }), rtk.installed ? t.installed : t.missing)
        ),
        h(
          "div",
          { className: "lrtk-kv" },
          kvRow(t.versionLabel, rtk.version || "—"),
          rtk.installed || rtk.path ? kvRow(t.sourceLabel, rtk.source === "cargo-bin" ? t.sourceCargo : t.sourcePath) : null,
          rtk.path ? kvRow(t.pathLabel, rtk.path, { mono: true, wrap: true, key: "path" }) : null
        ),
        rtk.error
          ? h(
              "p",
              { className: "lrtk-msg is-error" },
              failureText(rtk.error, t),
              rtk.error.detail ? h("span", { className: "lrtk-detail", style: { display: "block" } }, rtk.error.detail) : null
            )
          : null
      );
    }

    function StatsCard(props) {
      var data = props.data;
      var t = props.t;
      var stats = data.stats;
      var statsError = data.statsError;
      return h(
        "section",
        { className: "lrtk-card" },
        h("div", { className: "lrtk-cardHead" }, h("h2", { className: "lrtk-h2" }, t.statsTitle)),
        stats && stats.view
          ? h(
              React.Fragment,
              null,
              h(
                "div",
                { className: "lrtk-metrics" },
                metricCell(t.saved, stats.view.saved, true),
                metricCell(t.rate, stats.view.pct, false),
                metricCell(t.commands, stats.view.commands, false)
              ),
              h(
                "div",
                { className: "lrtk-substats" },
                chip(t.input, stats.view.input),
                chip(t.output, stats.view.output),
                chip(t.avgTime, stats.view.avgTimeMs == null ? null : stats.view.avgTimeMs + " " + t.ms)
              ),
              h("p", { className: "lrtk-srcNote" }, t.statsSource)
            )
          : h(
              React.Fragment,
              null,
              h("p", { className: "lrtk-srcNote" }, t.statsUnavailable),
              statsError
                ? h(
                    "p",
                    { className: "lrtk-msg is-error" },
                    failureText(statsError, t),
                    statsError.detail ? h("span", { className: "lrtk-detail", style: { display: "block" } }, statsError.detail) : null
                  )
                : null
            )
      );
    }

    function Switch(props) {
      var busy = props.busy;
      return h(
        "button",
        {
          type: "button",
          role: "switch",
          "aria-checked": props.on ? "true" : "false",
          "aria-label": props.label,
          className: "lrtk-switch" + (props.on ? " is-on" : ""),
          disabled: busy,
          onClick: props.onToggle,
        },
        h("span", { className: "lrtk-knob" })
      );
    }

    function Segmented(props) {
      var options = props.options || [];
      var current = props.value;
      return h(
        "div",
        { className: "lrtk-seg", role: "group", "aria-label": props.label },
        options.map(function (option) {
          var on = option.value === current;
          return h(
            "button",
            {
              key: option.value,
              type: "button",
              className: "lrtk-segBtn" + (on ? " is-on" : ""),
              "aria-pressed": on ? "true" : "false",
              disabled: props.busy,
              onClick: function () {
                if (!on) props.onPick(option.value);
              },
            },
            option.value
          );
        })
      );
    }

    function SettingsCard(props) {
      var data = props.data;
      var t = props.t;
      var lang = props.lang;
      var settings = Array.isArray(data.settings) ? data.settings : [];
      return h(
        "section",
        { className: "lrtk-card" },
        h("div", { className: "lrtk-cardHead" }, h("h2", { className: "lrtk-h2" }, t.settingsTitle)),
        settings.map(function (setting) {
          var value = props.valueOf(setting);
          var busy = props.pending === setting.id;
          var notice = props.notice && props.notice.id === setting.id ? props.notice : null;
          var control =
            setting.type === "bool"
              ? h(Switch, {
                  on: value === true,
                  busy: busy,
                  label: loc(setting.title, lang),
                  onToggle: function () {
                    props.onChange(setting, !(value === true));
                  },
                })
              : h(Segmented, {
                  options: setting.options,
                  value: value,
                  busy: busy,
                  label: loc(setting.title, lang),
                  onPick: function (next) {
                    props.onChange(setting, next);
                  },
                });
          return h(
            "div",
            { key: setting.id, className: "lrtk-row" },
            h(
              "div",
              { className: "lrtk-rowText" },
              h("div", { className: "lrtk-rowTitle" }, loc(setting.title, lang)),
              h("div", { className: "lrtk-rowDesc" }, loc(setting.description, lang)),
              h("code", { className: "lrtk-key" }, "[" + setting.section + "] " + setting.key),
              notice
                ? h(
                    "p",
                    { className: "lrtk-msg " + (notice.kind === "error" ? "is-error" : "is-ok"), style: { marginTop: "4px" } },
                    notice.text
                  )
                : null
            ),
            control
          );
        }),
        h("p", { className: "lrtk-srcNote" }, t.settingsNote)
      );
    }

    function ConfigCard(props) {
      var data = props.data;
      var t = props.t;
      var lang = props.lang;
      var config = data.config || {};
      return h(
        "section",
        { className: "lrtk-card" },
        h("div", { className: "lrtk-cardHead" }, h("h2", { className: "lrtk-h2" }, t.configTitle)),
        h(
          "div",
          { className: "lrtk-kv" },
          kvRow(t.configPathLabel, config.path || "—", { mono: true, wrap: true }),
          kvRow(t.configStateLabel, config.exists ? t.configExists : t.configMissing, { key: "state" })
        ),
        config.error
          ? h(
              "p",
              { className: "lrtk-msg is-error" },
              t.err["config-unreadable"],
              config.error.detail ? h("span", { className: "lrtk-detail", style: { display: "block" } }, config.error.detail) : null
            )
          : null,
        data.generatedAt ? h("p", { className: "lrtk-foot" }, t.updatedAt + " " + formatWhen(data.generatedAt, lang)) : null
      );
    }

    // ---------------------------------------------------------------------
    // Page
    // ---------------------------------------------------------------------
    function RtkPage() {
      var lang = useLang();
      var t = TEXT[lang] || TEXT.en;
      var rtk = useRtk();
      var state = rtk.state;
      var data = state.data;

      var pendingTuple = React.useState(null);
      var pending = pendingTuple[0];
      var setPending = pendingTuple[1];
      var noticeTuple = React.useState(null);
      var notice = noticeTuple[0];
      var setNotice = noticeTuple[1];
      var overrideTuple = React.useState({});
      var overrides = overrideTuple[0];
      var setOverrides = overrideTuple[1];

      var onChange = React.useCallback(
        function (setting, next) {
          if (pending !== null) return;
          setPending(setting.id);
          setNotice(null);
          bridgePost("setting", { id: setting.id, value: next }, 15000).then(
            function (result) {
              setPending(null);
              if (result && result.ok) {
                setOverrides(function (prev) {
                  var copy = Object.assign({}, prev);
                  copy[setting.id] = result.value;
                  return copy;
                });
                if (result.changed) setNotice({ id: setting.id, kind: "ok", text: t.savedOk + (result.backup ? " · config.toml.bak" : "") });
                rtk.refresh();
                return;
              }
              var code = result && result.code ? result.code : "write-failed";
              var label = t.codes[code] || t.settingFail;
              var detail = result && result.message ? " · " + result.message : "";
              setNotice({ id: setting.id, kind: "error", text: label + detail });
            },
            function (error) {
              setPending(null);
              var info = describeError(error);
              var base = t.err[info.code] || t.codes[info.code] || t.settingFail;
              setNotice({ id: setting.id, kind: "error", text: base + (info.detail ? " · " + info.detail : "") });
            }
          );
        },
        [pending, rtk.refresh, t]
      );
      function valueOf(setting) {
        if (Object.prototype.hasOwnProperty.call(overrides, setting.id)) return overrides[setting.id];
        return setting.value;
      }

      var busy = state.phase === "loading" || state.phase === "refreshing";
      var errorText = state.error ? t.err[state.error.code] || t.err.bridge : null;

      return h(
        "div",
        { className: "lrtk-page" },
        h("style", null, CSS),
        h(
          "div",
          { className: "lrtk-wrap" },
          h(
            "header",
            { className: "lrtk-head" },
            h(
              "div",
              { className: "lrtk-headText" },
              h("div", { className: "lrtk-eyebrow" }, "LOCAL RTK"),
              h("h1", { className: "lrtk-title" }, t.name),
              h("p", { className: "lrtk-sub" }, t.subtitle)
            ),
            h(
              "button",
              { type: "button", className: "lrtk-btn", onClick: rtk.refresh, disabled: busy, "aria-busy": busy ? "true" : "false" },
              busy ? t.refreshing : t.refresh
            )
          ),
          state.phase === "loading" && !data
            ? h("div", { className: "lrtk-loading" }, h("span", { className: "lrtk-spinner" }), t.loading)
            : null,
          state.error
            ? h(
                "p",
                { className: "lrtk-msg is-error" },
                errorText,
                state.error.detail ? h("span", { className: "lrtk-detail", style: { display: "block" } }, state.error.detail) : null
              )
            : null,
          data
            ? h(
                React.Fragment,
                null,
                h(StatusCard, { data: data, t: t }),
                h(StatsCard, { data: data, t: t }),
                h(SettingsCard, {
                  data: data,
                  t: t,
                  lang: lang,
                  pending: pending,
                  notice: notice,
                  valueOf: valueOf,
                  onChange: onChange,
                }),
                h(ConfigCard, { data: data, t: t, lang: lang }),
                h("p", { className: "lrtk-srcNote", style: { padding: "0 4px" } }, t.footer)
              )
            : null
        )
      );
    }

    // ---------------------------------------------------------------------
    // Host wiring
    // ---------------------------------------------------------------------
    var inject = ["slots"];

    function apply(ctx) {
      ctx.inject(["locale"], function (sctx) {
        sctx.effect(function () {
          var face = sctx.get("locale");
          localeFace = face;
          var unsubscribe = face && typeof face.subscribe === "function" ? face.subscribe(notifyLocale) : sctx.on("locale/change", notifyLocale);
          notifyLocale();
          return function () {
            if (typeof unsubscribe === "function") unsubscribe();
            if (localeFace === face) {
              localeFace = null;
              notifyLocale();
            }
          };
        }, "local-rtk: UI locale");
      });
      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: "local-rtk",
            order: 32,
            label: function () {
              return TEXT[currentLang()].name;
            },
          },
          RtkPanelIcon
        );
      });
      ctx.slots.inject("main", function () {
        return ctx.slots.register({ name: "main", key: "local-rtk" }, RtkPage);
      });
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
