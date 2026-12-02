// RTK (Rust Token Killer) · dsh-go 设置页
// 状态检测、安装/接入命令、config.toml 开关、rtk gain 节省统计
import { execFile } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'local-rtk'

const PANEL = 'rtk-settings'
const SITE = 'https://www.rtk-ai.app/zh/'
const DOCS = 'https://www.rtk-ai.app/docs/getting-started/configuration/'
const GITHUB = 'https://github.com/rtk-ai/rtk'
const INSTALL = 'curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh | sh'
const INIT = 'rtk init -g'

// 只改这些已知键，其余配置原样保留
const TOGGLES = [
  {
    id: 'tracking',
    section: 'tracking',
    key: 'enabled',
    title: 'Token 统计',
    on: '记录每条命令的节省',
    off: '不记录节省数据',
    def: true,
  },
  {
    id: 'emoji',
    section: 'display',
    key: 'emoji',
    title: '表情符号',
    on: '输出里带 emoji',
    off: '纯文本输出',
    def: true,
  },
  {
    id: 'colors',
    section: 'display',
    key: 'colors',
    title: '彩色输出',
    on: '终端彩色显示',
    off: '无色输出',
    def: true,
  },
  {
    id: 'telemetry',
    section: 'telemetry',
    key: 'enabled',
    title: '匿名遥测',
    on: '已开启，每天匿名上报一次',
    off: '已关闭（默认）',
    def: false,
  },
  {
    id: 'awareness',
    section: 'awareness',
    key: 'level',
    title: 'Agent 提示级别',
    type: 'enum',
    levels: ['default', 'high', 'full'],
    desc: {
      default: 'default · 只教读压缩输出',
      high: 'high · 告知 RTK 与 rtk gain',
      full: 'full · 让 Agent 主动加 rtk 前缀',
    },
    def: 'default',
  },
]

function configPath() {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(base, 'rtk', 'config.toml')
}

function run(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err && err.code ? err.code : 0,
          stdout: stdout || '',
          stderr: stderr || '',
        })
      },
    )
  })
}

function parseConfig(text) {
  const out = {}
  let section = ''
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const sec = line.match(/^\[([^\]]+)\]$/)
    if (sec) {
      section = sec[1].trim()
      continue
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.*)$/)
    if (!kv) continue
    let value = kv[2]
    const hash = value.search(/\s#/)
    if (hash >= 0) value = value.slice(0, hash)
    value = value.trim()
    if (value === 'true') value = true
    else if (value === 'false') value = false
    else if (/^".*"$/.test(value)) value = value.slice(1, -1)
    out[section + '.' + kv[1]] = value
  }
  return out
}

function readSettings(text) {
  const parsed = parseConfig(text || '')
  const values = {}
  for (const t of TOGGLES) {
    const k = t.section + '.' + t.key
    values[t.id] = parsed[k] === undefined ? t.def : parsed[k]
  }
  return values
}

// 在指定 section 里写一个键；找不到 section 就追加，不动其它行
function setTomlValue(text, section, key, value) {
  const lines = text ? text.split('\n') : []
  let start = -1
  let end = lines.length
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*\[([^\]]+)\]\s*$/)
    if (!m) continue
    if (m[1].trim() === section) start = i
    else if (start >= 0 && i > start) {
      end = i
      break
    }
  }
  const rendered = typeof value === 'string' ? '"' + value + '"' : String(value)
  const keyPattern = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (start >= 0) {
    const keyRe = new RegExp('^\\s*' + keyPattern + '\\s*=')
    for (let i = start + 1; i < end; i++) {
      if (keyRe.test(lines[i])) {
        const m = lines[i].match(/^(\s*[^=]+?=\s*)(.*?)(\s*#.*)?$/)
        lines[i] = m ? m[1] + rendered + (m[3] || '') : key + ' = ' + rendered
        return lines.join('\n')
      }
    }
    lines.splice(end, 0, key + ' = ' + rendered)
    return lines.join('\n')
  }
  if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('')
  lines.push('[' + section + ']', key + ' = ' + rendered)
  return lines.join('\n')
}

function formatTokens(n) {
  if (!Number.isFinite(n)) return '—'
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B'
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K'
  return String(Math.round(n))
}

function settingText(t, values) {
  const v = values[t.id]
  if (t.type === 'enum') return t.desc[v] || String(v)
  return v ? t.on : t.off
}

function nextValue(t, current) {
  if (t.type === 'enum') {
    const i = t.levels.indexOf(current)
    return t.levels[(i + 1) % t.levels.length]
  }
  return !current
}

function panelView() {
  const rows = TOGGLES.map((t) => ({
    title: t.title,
    subtitle: { $: 'data.' + t.id + 'Text' },
    trailing: { $: 'data.' + t.id + 'Value' },
    action: 'toggle-' + t.id,
  }))
  return {
    type: 'stack',
    title: 'RTK 设置',
    children: [
      { type: 'text', text: 'RTK · Rust Token Killer' },
      { type: 'text', text: { $: 'data.statusText' }, tone: 'muted' },
      { type: 'callout', text: { $: 'data.hint' } },
      { type: 'text', text: '安装与接入' },
      {
        type: 'list',
        items: [
          {
            title: '安装脚本',
            subtitle: 'Linux / macOS / WSL / Git Bash',
            trailing: '复制',
            action: 'copy-install',
          },
          {
            title: 'Homebrew',
            subtitle: 'macOS：brew install rtk',
            trailing: '复制',
            action: 'copy-brew',
          },
          {
            title: '接入 Agent',
            subtitle: '复制后运行，再重启 Agent',
            trailing: '复制',
            action: 'copy-init',
          },
        ],
      },
      { type: 'text', text: '配置 · ~/.config/rtk/config.toml', tone: 'muted' },
      { type: 'list', items: rows },
      { type: 'text', text: '节省统计' },
      {
        type: 'row',
        children: [
          { type: 'metric', label: '已节省', value: { $: 'data.saved' } },
          { type: 'metric', label: '压缩率', value: { $: 'data.pct' } },
          { type: 'metric', label: '命令数', value: { $: 'data.cmds' } },
        ],
      },
      { type: 'text', text: { $: 'data.statsHint' }, tone: 'muted' },
      {
        type: 'actions',
        items: [
          { label: '刷新统计', action: 'refresh-stats', icon: 'refresh' },
          { label: '打开官网', action: 'open-site', icon: 'globe' },
          { label: '配置文档', action: 'open-docs', icon: 'book' },
          { label: 'GitHub', action: 'open-github', icon: 'code' },
        ],
      },
    ],
  }
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.on('open-rtk-settings', () => ({ open: 'panel:' + PANEL }))

    ctx.dshGo.panel(PANEL, {
      view: panelView,

      data: (scope, emit) => {
        let alive = true
        const fire = (payload) => {
          if (alive) emit(payload)
        }

        ;(async () => {
          const path = configPath()
          const hasConfig = existsSync(path)
          const version = await run('rtk', ['--version'], 1800)
          const installed = version.ok && !/not found/i.test(version.stdout)
          const configText = hasConfig ? readFileSync(path, 'utf8') : ''
          const values = readSettings(configText)

          const payload = {
            installed,
            configExists: hasConfig,
            statusText: installed
              ? version.stdout.trim() || '已安装 rtk'
              : '未检测到 rtk，先完成下面的安装',
            hint: installed
              ? '开关直接写入 config.toml，改完即生效；升级或重装不会被覆盖。'
              : '安装后运行 rtk init -g 接入 Agent，再回来打开统计。',
            saved: '—',
            pct: '—',
            cmds: '—',
            statsHint: installed ? '正在读取 rtk gain…' : '安装后这里会显示本机节省的 Token。',
          }
          for (const t of TOGGLES) {
            payload[t.id + 'Text'] = settingText(t, values)
            const v = values[t.id]
            payload[t.id + 'Value'] = t.type === 'enum' ? String(v) : v ? '开' : '关'
          }
          fire(payload)

          if (!installed) {
            payload.statsHint = '未安装 RTK，暂无统计数据。'
            fire(payload)
            return
          }

          const gain = await run('rtk', ['gain', '--all', '--format', 'json'], 4000)
          let summary = null
          if (gain.ok) {
            const s = gain.stdout
            const start = s.indexOf('{')
            const end = s.lastIndexOf('}')
            if (start >= 0 && end > start) {
              try {
                const parsed = JSON.parse(s.slice(start, end + 1))
                summary = parsed && parsed.summary ? parsed.summary : null
              } catch {
                summary = null
              }
            }
          }
          if (summary) {
            payload.saved = formatTokens(Number(summary.total_saved))
            payload.pct = Number.isFinite(Number(summary.avg_savings_pct))
              ? Number(summary.avg_savings_pct).toFixed(0) + '%'
              : '—'
            payload.cmds = formatTokens(Number(summary.total_commands))
            payload.statsHint = '数据来自 rtk gain，仅统计本机；详情可在终端运行 rtk gain --graph。'
          } else {
            payload.statsHint = '还没有统计数据：先用 rtk 跑几条命令，再点刷新。'
          }
          fire(payload)
        })().catch(() => {
          fire({
            statusText: '读取配置失败',
            hint: '不影响 RTK 本身，可重开面板重试。',
            saved: '—',
            pct: '—',
            cmds: '—',
            statsHint: '读取失败，稍后重试。',
          })
        })

        return () => {
          alive = false
        }
      },

      actions: {
        'copy-install': () => ({ copy: INSTALL, toast: '安装命令已复制' }),
        'copy-brew': () => ({ copy: 'brew install rtk', toast: '已复制' }),
        'copy-init': () => ({ copy: INIT, toast: '接入命令已复制' }),
        'open-site': () => ({ link: SITE }),
        'open-docs': () => ({ link: DOCS }),
        'open-github': () => ({ link: GITHUB }),
        'refresh-stats': () => ({ refresh: true, toast: '已刷新' }),

        ...Object.fromEntries(
          TOGGLES.map((t) => [
            'toggle-' + t.id,
            async () => {
              const path = configPath()
              const version = await run('rtk', ['--version'], 1800)
              if (!version.ok) return { toast: '请先安装 RTK' }

              try {
                if (!existsSync(path)) {
                  await run('rtk', ['config', '--create'], 4000)
                }
                const exists = existsSync(path)
                const before = exists ? readFileSync(path, 'utf8') : ''
                const values = readSettings(before)
                const next = nextValue(t, values[t.id])
                const after = setTomlValue(before, t.section, t.key, next)
                mkdirSync(dirname(path), { recursive: true })
                if (exists) copyFileSync(path, path + '.bak')
                writeFileSync(path, after, 'utf8')
                return { toast: t.title + '：' + (typeof next === 'boolean' ? (next ? '已开启' : '已关闭') : next), refresh: true }
              } catch {
                return { toast: '写入 config.toml 失败' }
              }
            },
          ]),
        ),
      },
    })
  })
}
