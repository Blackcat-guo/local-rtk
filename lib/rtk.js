// Host-side RTK integration: locate and run the local rtk CLI, read real
// `rtk gain` statistics, and read/write rtk's config.toml toggles.
//
// Every rtk invocation goes through execFile with an argument array, no shell,
// and an explicit timeout. Nothing here fakes data: when rtk is missing or
// fails, the result carries a structured failure the panel renders as text.
import { execFile } from 'node:child_process';
import { accessSync, constants as fsConstants, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  TOGGLES,
  formatInt,
  formatPct,
  nextValue,
  normalizeValue,
  readSettings,
  setTomlValue,
  toFiniteNumber,
} from './toml.js';

export const TIMEOUTS = { version: 3000, gain: 8000, configCreate: 8000 };

/** rtk follows dirs::config_dir(): %APPDATA% on Windows, Application Support on macOS, XDG on Linux. */
export function defaultConfigPath({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  let base;
  if (platform === 'win32') base = env.APPDATA || join(home, 'AppData', 'Roaming');
  else if (platform === 'darwin') base = join(home, 'Library', 'Application Support');
  else base = env.XDG_CONFIG_HOME || join(home, '.config');
  return join(base, 'rtk', 'config.toml');
}

/** PATH entries for the target platform (Windows env keys are case-insensitive in practice). */
export function pathEntries(env = process.env, platform = process.platform) {
  let raw = '';
  if (platform === 'win32') {
    const key = Object.keys(env).find((name) => name.toLowerCase() === 'path');
    raw = key ? env[key] : '';
  } else {
    raw = env.PATH || env.Path || '';
  }
  const separator = platform === 'win32' ? ';' : ':';
  return String(raw || '')
    .split(separator)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
}

function isExecutableFile(file) {
  try {
    if (!existsSync(file) || !statSync(file).isFile()) return false;
    accessSync(file, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Prefer `rtk` on PATH; fall back to the cargo install directory. Returns
 * `{ path, source }` or null. The returned path is passed to execFile directly.
 */
export function resolveRtkCommand({ env = process.env, platform = process.platform, home = homedir() } = {}) {
  const names = platform === 'win32' ? ['rtk.exe', 'rtk.com'] : ['rtk'];
  for (const dir of pathEntries(env, platform)) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (isExecutableFile(candidate)) return { path: candidate, source: 'path' };
    }
  }
  const cargo = join(home, '.cargo', 'bin', platform === 'win32' ? 'rtk.exe' : 'rtk');
  if (isExecutableFile(cargo)) return { path: cargo, source: 'cargo-bin' };
  return null;
}

/** Collapse whitespace and bound a detail string for display. */
export function excerpt(value, max = 240) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + '…';
}

export function classifyFailure(error, timeoutMs) {
  if (!error) return null;
  const code = error.code;
  if (error.killed === true) return { kind: 'timeout', detail: `rtk did not finish within ${timeoutMs} ms` };
  if (code === 'ENOENT') return { kind: 'missing', detail: 'rtk executable was not found' };
  if (code === 'EACCES' || code === 'EPERM') return { kind: 'permission', detail: 'rtk is not executable' };
  const detail = excerpt(error.stderr) || excerpt(error.message) || 'rtk exited unexpectedly';
  return { kind: 'exit', detail };
}

/**
 * Run one executable with an argument array (never a shell) and a hard timeout.
 * Resolves to `{ ok, code, stdout, stderr, failure }`; never rejects.
 */
export function runExecutable(file, args, timeoutMs, { exec = execFile, env = process.env } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      exec(
        file,
        args,
        { timeout: timeoutMs, windowsHide: true, shell: false, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', env },
        (error, stdout, stderr) => {
          const out = typeof stdout === 'string' ? stdout : String(stdout ?? '');
          const errOut = typeof stderr === 'string' ? stderr : String(stderr ?? '');
          if (!error) {
            finish({ ok: true, code: 0, stdout: out, stderr: errOut, failure: null });
            return;
          }
          finish({
            ok: false,
            code: typeof error.code === 'number' || typeof error.code === 'string' ? error.code : null,
            stdout: out,
            stderr: errOut,
            failure: classifyFailure(error, timeoutMs),
          });
        },
      );
    } catch (error) {
      finish({ ok: false, code: null, stdout: '', stderr: '', failure: classifyFailure(error, timeoutMs) });
    }
  });
}

/**
 * Parse `rtk gain --all --format json`. rtk may print a warning line before the
 * JSON object, so a plain parse is tried first and then the outermost braces.
 */
export function parseGainJson(stdout) {
  const text = typeof stdout === 'string' ? stdout.trim() : '';
  if (!text) return { ok: false, reason: 'empty' };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(text.slice(start, end + 1));
      } catch {
        parsed = undefined;
      }
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, reason: 'invalid' };
  const summary = parsed.summary;
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return { ok: false, reason: 'invalid' };
  return { ok: true, summary };
}

/** Exact numeric summary values from rtk's JSON, or null when a field is absent. */
export function gainMetrics(summary) {
  const pick = (key) => toFiniteNumber(summary ? summary[key] : undefined);
  return {
    totalSaved: pick('total_saved'),
    avgSavingsPct: pick('avg_savings_pct'),
    totalCommands: pick('total_commands'),
    totalInput: pick('total_input'),
    totalOutput: pick('total_output'),
    avgTimeMs: pick('avg_time_ms'),
  };
}

/** Display strings derived from the same numbers; missing values render as an em dash. */
export function gainView(metrics) {
  return {
    saved: formatInt(metrics.totalSaved),
    pct: formatPct(metrics.avgSavingsPct),
    commands: formatInt(metrics.totalCommands),
    input: formatInt(metrics.totalInput),
    output: formatInt(metrics.totalOutput),
    avgTimeMs: formatInt(metrics.avgTimeMs),
  };
}

/** Response-friendly toggle list: localized title/description plus the current value. */
export function settingsView(values) {
  return TOGGLES.map((toggle) => {
    const value = values[toggle.id];
    const base = {
      id: toggle.id,
      section: toggle.section,
      key: toggle.key,
      type: toggle.type,
      title: toggle.title,
      value,
    };
    if (toggle.type === 'bool') {
      return {
        ...base,
        description: {
          zh: toggle.description.zh[value ? 'on' : 'off'],
          en: toggle.description.en[value ? 'on' : 'off'],
        },
      };
    }
    const level = toggle.levels.includes(value) ? value : toggle.default;
    return {
      ...base,
      value: level,
      description: toggle.levelLabels[level],
      options: toggle.levels.map((option) => ({ value: option, label: toggle.levelLabels[option] })),
    };
  });
}

function firstLine(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/**
 * Full state for the panel: rtk status, config path, toggle values and gain stats.
 * Dependencies are injectable so tests can drive every branch deterministically.
 */
export async function describeState(options = {}) {
  const {
    platform = process.platform,
    env = process.env,
    home = homedir(),
    configFile,
    resolve = resolveRtkCommand,
    run = runExecutable,
    now = () => new Date(),
  } = options;
  const configPath = configFile || defaultConfigPath({ env, platform, home });
  const located = resolve({ env, platform, home });

  let configExists = false;
  let configText = '';
  let configError = null;
  try {
    configExists = existsSync(configPath);
    if (configExists) configText = readFileSync(configPath, 'utf8');
  } catch (error) {
    configError = { kind: 'config-unreadable', detail: excerpt(error?.message) };
  }
  const values = readSettings(configText);

  let installed = false;
  let version = null;
  let rtkError = null;
  let stats = null;
  let statsError = null;

  if (!located) {
    rtkError = { kind: 'missing', detail: 'rtk was not found on PATH or in the cargo bin directory' };
    statsError = rtkError;
  } else {
    const versionResult = await run(located.path, ['--version'], TIMEOUTS.version);
    if (versionResult.ok) {
      installed = true;
      version = firstLine(versionResult.stdout) || 'rtk';
    } else {
      rtkError = versionResult.failure || { kind: 'exit', detail: 'rtk --version failed' };
      statsError = rtkError;
    }
    if (installed) {
      const gain = await run(located.path, ['gain', '--all', '--format', 'json'], TIMEOUTS.gain);
      if (gain.ok) {
        const parsed = parseGainJson(gain.stdout);
        if (parsed.ok) {
          const metrics = gainMetrics(parsed.summary);
          stats = { summary: parsed.summary, metrics, view: gainView(metrics) };
        } else {
          statsError =
            parsed.reason === 'empty'
              ? { kind: 'empty', detail: 'rtk gain returned no data' }
              : { kind: 'parse', detail: 'rtk gain output did not contain a JSON summary' };
        }
      } else {
        statsError = gain.failure || { kind: 'exit', detail: 'rtk gain failed' };
      }
    }
  }

  return {
    ok: true,
    generatedAt: now().toISOString(),
    rtk: {
      installed,
      version,
      path: located ? located.path : null,
      source: located ? located.source : null,
      error: rtkError,
    },
    config: { path: configPath, exists: configExists, error: configError },
    settings: settingsView(values),
    stats,
    statsError,
  };
}

/**
 * Change one toggle in rtk's config.toml.
 *
 * - Only `[section] key` is written; every other line is preserved byte for byte.
 * - An existing file is copied to `<path>.bak` before it is rewritten.
 * - A missing file is left to `rtk config --create` first, only on this explicit action.
 * - `value` is optional: omitted means "next value" (flip bool, cycle enum).
 */
export async function setSetting(body, options = {}) {
  const {
    platform = process.platform,
    env = process.env,
    home = homedir(),
    configFile,
    resolve = resolveRtkCommand,
    run = runExecutable,
  } = options;

  const id = body && typeof body === 'object' ? body.id : undefined;
  const hasWanted = Boolean(body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'value') && body.value !== undefined);
  const toggle = TOGGLES.find((entry) => entry.id === id);
  if (!toggle) return { ok: false, code: 'unknown-setting', message: `unknown setting: ${String(id)}` };

  let explicit = null;
  if (hasWanted) {
    explicit = normalizeValue(toggle, body.value);
    if (explicit === undefined) {
      return { ok: false, code: 'invalid-value', message: `invalid value for ${toggle.id}` };
    }
  }

  const located = resolve({ env, platform, home });
  if (!located) return { ok: false, code: 'rtk-missing', message: 'rtk was not found; install rtk first' };
  const configPath = configFile || defaultConfigPath({ env, platform, home });

  const version = await run(located.path, ['--version'], TIMEOUTS.version);
  if (!version.ok) {
    return {
      ok: false,
      code: 'rtk-unavailable',
      message: 'rtk did not answer',
      failure: version.failure || { kind: 'exit', detail: 'rtk --version failed' },
    };
  }

  try {
    const existedBefore = existsSync(configPath);
    let created = false;
    if (!existedBefore) {
      // Creating the default config is rtk's own operation; only an explicit
      // toggle may trigger it, never a panel read or plugin activation.
      const create = await run(located.path, ['config', '--create'], TIMEOUTS.configCreate);
      if (!create.ok) {
        // rtk did not create the file: report the failure and never write a
        // substitute config ourselves.
        return {
          ok: false,
          code: 'config-create-failed',
          message: 'rtk config --create failed; config.toml was not written',
          failure: create.failure || { kind: 'exit', detail: 'rtk config --create failed' },
          created: false,
          changed: false,
          configPath,
        };
      }
      // rtk reported success. If the file is not at our resolved path for any
      // reason, fall through: the write below creates it with only the
      // requested key. `created` then reflects that the file came into being
      // during this call.
      created = existsSync(configPath);
    }
    const before = existsSync(configPath) ? readFileSync(configPath, 'utf8') : '';
    const values = readSettings(before);
    const current = values[toggle.id];
    const next = explicit === null ? nextValue(toggle, current) : explicit;
    if (next === current) {
      // `created` is kept separate from `changed`: rtk may have just created
      // the file while the requested value already equals the default.
      return { ok: true, id: toggle.id, section: toggle.section, key: toggle.key, value: next, changed: false, configPath, backup: null, created };
    }
    const after = setTomlValue(before, toggle.section, toggle.key, next);
    if (after === before) {
      return { ok: true, id: toggle.id, section: toggle.section, key: toggle.key, value: next, changed: false, configPath, backup: null, created };
    }
    mkdirSync(dirname(configPath), { recursive: true });
    let backup = null;
    if (existedBefore) {
      backup = configPath + '.bak';
      copyFileSync(configPath, backup);
    }
    writeFileSync(configPath, after, 'utf8');
    return {
      ok: true,
      id: toggle.id,
      section: toggle.section,
      key: toggle.key,
      value: next,
      changed: true,
      configPath,
      backup,
      // existedBefore === false means this call brought the file into being:
      // either rtk config --create did, or (when rtk reported success without a
      // file at the resolved path) the target-key write below did.
      created: !existedBefore,
    };
  } catch (error) {
    return { ok: false, code: 'write-failed', message: excerpt(error?.message) || 'could not write config.toml' };
  }
}
