// Pure helpers for rtk's config.toml and its toggle schema. No I/O here, so
// every rule below can be exercised by `node --test` without a DSH runtime.

// Only these known keys are ever written; everything else in the file is kept verbatim.
export const TOGGLES = [
  {
    id: 'tracking',
    section: 'tracking',
    key: 'enabled',
    type: 'bool',
    default: true,
    title: { zh: 'Token 统计', en: 'Token tracking' },
    description: {
      zh: { on: '记录每条命令的节省', off: '不记录节省数据' },
      en: { on: 'Records savings for every command', off: 'Does not record savings' },
    },
  },
  {
    id: 'emoji',
    section: 'display',
    key: 'emoji',
    type: 'bool',
    default: true,
    title: { zh: '表情符号', en: 'Emoji' },
    description: {
      zh: { on: '输出里带 emoji', off: '纯文本输出' },
      en: { on: 'Includes emoji in output', off: 'Plain text output' },
    },
  },
  {
    id: 'colors',
    section: 'display',
    key: 'colors',
    type: 'bool',
    default: true,
    title: { zh: '彩色输出', en: 'Color output' },
    description: {
      zh: { on: '终端彩色显示', off: '无色输出' },
      en: { on: 'Colored terminal output', off: 'No color' },
    },
  },
  {
    id: 'telemetry',
    section: 'telemetry',
    key: 'enabled',
    type: 'bool',
    default: false,
    title: { zh: '匿名遥测', en: 'Anonymous telemetry' },
    description: {
      zh: { on: '已开启，每天匿名上报一次', off: '已关闭（默认）' },
      en: { on: 'On: one anonymous report per day', off: 'Off (default)' },
    },
  },
  {
    id: 'awareness',
    section: 'awareness',
    key: 'level',
    type: 'enum',
    default: 'default',
    levels: ['default', 'high', 'full'],
    title: { zh: 'Agent 提示级别', en: 'Agent awareness level' },
    levelLabels: {
      default: { zh: 'default · 只教读压缩输出', en: 'default · teaches reading compressed output only' },
      high: { zh: 'high · 告知 RTK 与 rtk gain', en: 'high · mentions RTK and rtk gain' },
      full: { zh: 'full · 让 Agent 主动加 rtk 前缀', en: 'full · asks the agent to use the rtk prefix' },
    },
  },
];

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parse the flat `section.key = value` pairs rtk writes. Arrays are skipped. */
export function parseConfig(text) {
  const out = {};
  let section = '';
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const sec = line.match(/^\[([^\]]+)\]$/);
    if (sec) {
      section = sec[1].trim();
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.*)$/);
    if (!kv) continue;
    let value = kv[2];
    const hash = value.search(/\s#/);
    if (hash >= 0) value = value.slice(0, hash);
    value = value.trim();
    if (value.startsWith('[')) continue; // arrays and tables are not toggle keys
    if (value === 'true') value = true;
    else if (value === 'false') value = false;
    else if (/^".*"$/.test(value)) value = value.slice(1, -1);
    out[section + '.' + kv[1]] = value;
  }
  return out;
}

/** Current toggle value for one schema entry, falling back to rtk's default. */
export function settingValue(toggle, parsed) {
  const raw = parsed[toggle.section + '.' + toggle.key];
  if (raw === undefined || raw === null) return toggle.default;
  if (toggle.type === 'bool') return raw === true || raw === 'true';
  return String(raw);
}

/** All toggle values keyed by toggle id. */
export function readSettings(text) {
  const parsed = parseConfig(text || '');
  const values = {};
  for (const toggle of TOGGLES) values[toggle.id] = settingValue(toggle, parsed);
  return values;
}

/** Next value when the caller did not specify one (bool flips, enum cycles). */
export function nextValue(toggle, current) {
  if (toggle.type === 'enum') {
    const index = toggle.levels.indexOf(current);
    return toggle.levels[(index + 1) % toggle.levels.length];
  }
  return !current;
}

/** Validate a caller-supplied value. Returns undefined when it is not acceptable. */
export function normalizeValue(toggle, value) {
  if (toggle.type === 'bool') return typeof value === 'boolean' ? value : undefined;
  if (toggle.type === 'enum') {
    return typeof value === 'string' && toggle.levels.includes(value) ? value : undefined;
  }
  return undefined;
}

/**
 * Set one key inside one section, leaving every other line untouched.
 * A missing section is appended. Line endings of the source are preserved.
 */
export function setTomlValue(text, section, key, value) {
  const source = typeof text === 'string' ? text : '';
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source ? source.split(/\r?\n/) : [];
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*\[([^\]]+)\]\s*$/);
    if (!m) continue;
    if (start >= 0 && i > start) {
      end = i;
      break;
    }
    if (m[1].trim() === section) start = i;
  }
  const rendered =
    typeof value === 'string' ? '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"' : String(value);
  if (start >= 0) {
    const keyRe = new RegExp('^\\s*' + escapeRegExp(key) + '\\s*=');
    for (let i = start + 1; i < end; i++) {
      if (!keyRe.test(lines[i])) continue;
      const m = lines[i].match(/^(\s*[^=]+?=\s*)(.*?)(\s*#.*)?$/);
      lines[i] = m ? m[1] + rendered + (m[3] || '') : key + ' = ' + rendered;
      return lines.join(eol);
    }
    // Insert before the blank lines that trail the section, so the new key
    // sits with the other keys instead of hugging the next header.
    let insertAt = end;
    while (insertAt > start + 1 && lines[insertAt - 1].trim() === '') insertAt--;
    lines.splice(insertAt, 0, key + ' = ' + rendered);
    return lines.join(eol);
  }
  if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
  lines.push('[' + section + ']', key + ' = ' + rendered);
  return lines.join(eol);
}

/** Finite number or null; never coerces null/undefined/booleans to 0. */
export function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** 3081 -> "3,081"; non-numeric -> "—". */
export function formatInt(value) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 13.712 -> "13.7%"; non-numeric -> "—". */
export function formatPct(value) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  return n.toFixed(1) + '%';
}
