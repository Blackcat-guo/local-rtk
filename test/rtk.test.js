import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  classifyFailure,
  defaultConfigPath,
  describeState,
  excerpt,
  gainMetrics,
  gainView,
  parseGainJson,
  resolveRtkCommand,
  runExecutable,
  setSetting,
  settingsView,
} from '../lib/rtk.js';

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'local-rtk-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Shape captured from `rtk gain --all --format json` on rtk 1.4.0.
const GAIN_JSON = JSON.stringify({
  summary: {
    total_commands: 86,
    total_input: 22469,
    total_output: 19388,
    total_saved: 3081,
    avg_savings_pct: 13.712569448796253,
    total_time_ms: 10216,
    avg_time_ms: 179,
    oversized_excluded: 7,
  },
  daily: [],
  weekly: [],
  monthly: [],
});

const OK_RUN = (expected) => async (file, args) => {
  if (expected && !expected.includes(args.join(' '))) return { ok: false, code: 1, stdout: '', stderr: 'unexpected', failure: { kind: 'exit', detail: 'unexpected call' } };
  if (args[0] === '--version') return { ok: true, code: 0, stdout: 'rtk 1.4.0\n', stderr: '', failure: null };
  if (args[0] === 'gain') return { ok: true, code: 0, stdout: GAIN_JSON, stderr: '', failure: null };
  return { ok: true, code: 0, stdout: '', stderr: '', failure: null };
};

test('defaultConfigPath follows each platform config directory', () => {
  assert.equal(
    defaultConfigPath({ platform: 'win32', env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, home: 'C:\\Users\\me' }),
    join('C:\\Users\\me\\AppData\\Roaming', 'rtk', 'config.toml')
  );
  assert.equal(defaultConfigPath({ platform: 'win32', env: {}, home: 'C:\\Users\\me' }), join('C:\\Users\\me', 'AppData', 'Roaming', 'rtk', 'config.toml'));
  assert.equal(
    defaultConfigPath({ platform: 'darwin', env: {}, home: '/Users/me' }),
    join('/Users/me', 'Library', 'Application Support', 'rtk', 'config.toml')
  );
  assert.equal(defaultConfigPath({ platform: 'linux', env: { XDG_CONFIG_HOME: '/x/cfg' }, home: '/home/me' }), join('/x/cfg', 'rtk', 'config.toml'));
  assert.equal(defaultConfigPath({ platform: 'linux', env: {}, home: '/home/me' }), join('/home/me', '.config', 'rtk', 'config.toml'));
});

test('resolveRtkCommand prefers PATH, then falls back to ~/.cargo/bin', (t) => {
  const dir = tempDir(t);
  const binDir = join(dir, 'bin');
  mkdirSync(binDir);
  const exeName = process.platform === 'win32' ? 'rtk.exe' : 'rtk';
  writeFileSync(join(binDir, exeName), 'fake');

  const viaPath = resolveRtkCommand({ platform: process.platform, env: { PATH: binDir, Path: binDir }, home: dir });
  assert.deepEqual(viaPath, { path: join(binDir, exeName), source: 'path' });

  const cargo = join(dir, '.cargo', 'bin');
  mkdirSync(cargo, { recursive: true });
  writeFileSync(join(cargo, exeName), 'fake');
  const viaCargo = resolveRtkCommand({ platform: process.platform, env: {}, home: dir });
  assert.deepEqual(viaCargo, { path: join(cargo, exeName), source: 'cargo-bin' });

  const empty = tempDir(t);
  assert.equal(resolveRtkCommand({ platform: process.platform, env: {}, home: empty }), null);
});

test('classifyFailure names timeout, missing, permission and exit', () => {
  assert.equal(classifyFailure(null, 1000), null);
  assert.equal(classifyFailure({ killed: true }, 1000).kind, 'timeout');
  assert.equal(classifyFailure({ code: 'ENOENT' }, 1000).kind, 'missing');
  assert.equal(classifyFailure({ code: 'EACCES' }, 1000).kind, 'permission');
  const exit = classifyFailure({ code: 2, stderr: 'boom happened\nsecond line' }, 1000);
  assert.equal(exit.kind, 'exit');
  assert.equal(exit.detail, 'boom happened second line');
  assert.equal(excerpt('a'.repeat(50), 10).length, 10);
});

test('runExecutable passes an argument array without a shell and enforces a timeout', async () => {
  const calls = [];
  const fakeExec = (file, args, options, callback) => {
    calls.push({ file, args, options });
    callback(null, 'ok', '');
  };
  const ok = await runExecutable('rtk', ['gain', '--all', '--format', 'json'], 5000, { exec: fakeExec });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].file, 'rtk');
  assert.deepEqual(calls[0].args, ['gain', '--all', '--format', 'json']);
  assert.equal(calls[0].options.shell, false);
  assert.equal(calls[0].options.timeout, 5000);

  const timeoutExec = (file, args, options, callback) => {
    const error = new Error('killed');
    error.killed = true;
    callback(error, '', '');
  };
  const timedOut = await runExecutable('rtk', ['gain'], 50, { exec: timeoutExec });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.failure.kind, 'timeout');

  const syncThrow = () => {
    throw Object.assign(new Error('nope'), { code: 'ENOENT' });
  };
  const missing = await runExecutable('rtk', ['gain'], 50, { exec: syncThrow });
  assert.equal(missing.failure.kind, 'missing');
});

test('parseGainJson tolerates leading warnings and rejects malformed output', () => {
  const plain = parseGainJson(GAIN_JSON);
  assert.equal(plain.ok, true);
  const warned = parseGainJson('warning: nothing here\n' + GAIN_JSON + '\n');
  assert.equal(warned.ok, true);
  assert.equal(warned.summary.total_saved, 3081);
  assert.deepEqual(parseGainJson(''), { ok: false, reason: 'empty' });
  assert.deepEqual(parseGainJson('not json'), { ok: false, reason: 'invalid' });
  assert.deepEqual(parseGainJson('{"daily":[]}'), { ok: false, reason: 'invalid' });
});

test('gainMetrics / gainView keep exact rtk numbers', () => {
  const parsed = parseGainJson(GAIN_JSON);
  const metrics = gainMetrics(parsed.summary);
  assert.equal(metrics.totalSaved, 3081);
  assert.equal(metrics.totalCommands, 86);
  assert.equal(metrics.totalInput, 22469);
  assert.equal(metrics.totalOutput, 19388);
  assert.equal(metrics.avgSavingsPct, 13.712569448796253);
  assert.equal(metrics.avgTimeMs, 179);
  assert.deepEqual(gainView(metrics), {
    saved: '3,081',
    pct: '13.7%',
    commands: '86',
    input: '22,469',
    output: '19,388',
    avgTimeMs: '179',
  });
  const empty = gainView(gainMetrics(null));
  assert.equal(empty.saved, '—');
  assert.equal(empty.commands, '—');
});

test('settingsView exposes localized labels and current values', () => {
  const view = settingsView({ tracking: true, emoji: false, colors: true, telemetry: false, awareness: 'high' });
  assert.equal(view.length, 5);
  const telemetry = view.find((entry) => entry.id === 'telemetry');
  assert.equal(telemetry.value, false);
  assert.equal(telemetry.description.en, 'Off (default)');
  assert.equal(telemetry.description.zh, '已关闭（默认）');
  const awareness = view.find((entry) => entry.id === 'awareness');
  assert.deepEqual(awareness.options.map((option) => option.value), ['default', 'high', 'full']);
  assert.equal(awareness.value, 'high');
  const emoji = view.find((entry) => entry.id === 'emoji');
  assert.equal(emoji.description.zh, '纯文本输出');
});

test('describeState reports real rtk output and config values', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'config.toml');
  writeFileSync(configFile, '[display]\nemoji = false\n[telemetry]\nenabled = false\n');
  const calls = [];
  const run = async (file, args, timeout) => {
    calls.push({ file, args, timeout });
    return OK_RUN()(file, args, timeout);
  };
  const state = await describeState({
    platform: 'win32',
    configFile,
    resolve: () => ({ path: 'C:\\fake\\rtk.exe', source: 'path' }),
    run,
    now: () => new Date('2026-12-23T07:00:00.000Z'),
  });
  assert.equal(state.ok, true);
  assert.equal(state.generatedAt, '2026-12-23T07:00:00.000Z');
  assert.equal(state.rtk.installed, true);
  assert.equal(state.rtk.version, 'rtk 1.4.0');
  assert.equal(state.rtk.path, 'C:\\fake\\rtk.exe');
  assert.equal(state.rtk.error, null);
  assert.equal(state.config.path, configFile);
  assert.equal(state.config.exists, true);
  assert.equal(state.stats.summary.total_saved, 3081);
  assert.equal(state.stats.view.saved, '3,081');
  assert.equal(state.stats.view.pct, '13.7%');
  assert.equal(state.stats.view.commands, '86');
  assert.equal(state.statsError, null);
  assert.equal(state.settings.find((entry) => entry.id === 'emoji').value, false);
  assert.equal(state.settings.find((entry) => entry.id === 'telemetry').value, false);
  assert.deepEqual(calls[0].args, ['--version']);
  assert.deepEqual(calls[1].args, ['gain', '--all', '--format', 'json']);
  assert.equal(calls[0].timeout, 3000);
  assert.equal(calls[1].timeout, 8000);
});

test('describeState degrades readably when rtk is missing', async () => {
  const state = await describeState({ platform: 'win32', configFile: 'Z:\\none\\config.toml', resolve: () => null, run: OK_RUN() });
  assert.equal(state.rtk.installed, false);
  assert.equal(state.rtk.error.kind, 'missing');
  assert.equal(state.stats, null);
  assert.equal(state.statsError.kind, 'missing');
  assert.equal(state.config.exists, false);
  assert.equal(state.settings.length, 5);
});

test('describeState surfaces timeout and unparseable gain output separately', async () => {
  const timeoutRun = async (file, args) => {
    if (args[0] === '--version') return { ok: true, code: 0, stdout: 'rtk 1.4.0\n', stderr: '', failure: null };
    return { ok: false, code: null, stdout: '', stderr: '', failure: { kind: 'timeout', detail: 'rtk did not finish within 8000 ms' } };
  };
  const timedOut = await describeState({ configFile: 'Z:\\none\\config.toml', resolve: () => ({ path: 'rtk', source: 'path' }), run: timeoutRun });
  assert.equal(timedOut.rtk.installed, true);
  assert.equal(timedOut.stats, null);
  assert.equal(timedOut.statsError.kind, 'timeout');

  const garbledRun = async (file, args) => {
    if (args[0] === '--version') return { ok: true, code: 0, stdout: 'rtk 1.4.0\n', stderr: '', failure: null };
    return { ok: true, code: 0, stdout: 'hello', stderr: '', failure: null };
  };
  const garbled = await describeState({ configFile: 'Z:\\none\\config.toml', resolve: () => ({ path: 'rtk', source: 'path' }), run: garbledRun });
  assert.equal(garbled.stats, null);
  assert.equal(garbled.statsError.kind, 'parse');

  const failedVersion = async () => ({ ok: false, code: 'EACCES', stdout: '', stderr: '', failure: { kind: 'permission', detail: 'rtk is not executable' } });
  const denied = await describeState({ configFile: 'Z:\\none\\config.toml', resolve: () => ({ path: 'rtk', source: 'path' }), run: failedVersion });
  assert.equal(denied.rtk.installed, false);
  assert.equal(denied.rtk.error.kind, 'permission');
  assert.equal(denied.stats, null);
});

test('setSetting writes only the target key after a backup', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'rtk', 'config.toml');
  mkdirSync(dirname(configFile), { recursive: true });
  const original = [
    '# user comment stays',
    '[tracking]',
    'enabled = true',
    '',
    '[display]',
    'emoji = true',
    'colors = true',
    '',
    '[telemetry]',
    'enabled = false',
    'consent_given = false',
    '',
  ].join('\r\n');
  writeFileSync(configFile, original);
  const calls = [];
  const run = async (file, args) => {
    calls.push(args.join(' '));
    return OK_RUN()(file, args);
  };
  const result = await setSetting(
    { id: 'telemetry', value: true },
    { platform: 'win32', configFile, resolve: () => ({ path: 'rtk.exe', source: 'path' }), run }
  );
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(result.value, true);
  assert.equal(result.backup, configFile + '.bak');
  assert.equal(existsSync(configFile + '.bak'), true);
  assert.equal(readFileSync(configFile + '.bak', 'utf8'), original);
  const written = readFileSync(configFile, 'utf8');
  assert.equal(written, original.replace('[telemetry]\r\nenabled = false', '[telemetry]\r\nenabled = true'));
  assert.ok(!calls.includes('config --create'), 'existing config must not be recreated');
  assert.equal(calls[0], '--version');
});

test('setSetting creates a missing config via rtk config --create only on explicit toggle', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'rtk', 'config.toml');
  const calls = [];
  const run = async (file, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'config') {
      mkdirSync(dirname(configFile), { recursive: true });
      writeFileSync(configFile, '[display]\nemoji = true\n');
      return { ok: true, code: 0, stdout: '', stderr: '', failure: null };
    }
    return OK_RUN()(file, args);
  };
  const result = await setSetting(
    { id: 'emoji', value: false },
    { platform: 'win32', configFile, resolve: () => ({ path: 'rtk.exe', source: 'path' }), run }
  );
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(result.created, true);
  assert.equal(result.backup, null);
  assert.deepEqual(calls, ['--version', 'config --create']);
  assert.equal(readFileSync(configFile, 'utf8'), '[display]\nemoji = false\n');
});

test('setSetting rejects unknown ids and invalid values without touching disk', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'config.toml');
  let ran = 0;
  const run = async () => {
    ran++;
    return OK_RUN()();
  };
  const unknown = await setSetting({ id: 'nope', value: true }, { configFile, resolve: () => ({ path: 'rtk', source: 'path' }), run });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, 'unknown-setting');
  const invalid = await setSetting({ id: 'telemetry', value: 'yes' }, { configFile, resolve: () => ({ path: 'rtk', source: 'path' }), run });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'invalid-value');
  assert.equal(ran, 0);
  assert.equal(existsSync(configFile), false);

  const missing = await setSetting({ id: 'telemetry', value: true }, { configFile, resolve: () => null, run });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'rtk-missing');
});

test('setSetting reports no change when the value already matches', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'config.toml');
  writeFileSync(configFile, '[telemetry]\nenabled = false\n');
  const result = await setSetting(
    { id: 'telemetry', value: false },
    { configFile, resolve: () => ({ path: 'rtk', source: 'path' }), run: OK_RUN() }
  );
  assert.equal(result.ok, true);
  assert.equal(result.changed, false);
  assert.equal(result.backup, null);
  assert.equal(existsSync(configFile + '.bak'), false);
  assert.equal(readFileSync(configFile, 'utf8'), '[telemetry]\nenabled = false\n');
});

test('setSetting reports failure and writes nothing when rtk config --create fails', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'rtk', 'config.toml');
  const calls = [];
  const run = async (file, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'config') {
      return { ok: false, code: 1, stdout: '', stderr: 'create exploded', failure: { kind: 'exit', code: 1, detail: 'create exploded' } };
    }
    return OK_RUN()(file, args);
  };
  const result = await setSetting(
    { id: 'telemetry', value: true },
    { platform: 'win32', configFile, resolve: () => ({ path: 'rtk.exe', source: 'path' }), run }
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'config-create-failed');
  assert.equal(result.failure.kind, 'exit');
  assert.equal(result.created, false);
  assert.equal(result.changed, false);
  assert.equal(existsSync(configFile), false, 'the plugin must not write a substitute config');
  assert.equal(existsSync(dirname(configFile)), false, 'no directory should be created either');
  assert.deepEqual(calls, ['--version', 'config --create']);
});

test('setSetting writes only the target key when rtk config --create succeeds but leaves no file at the resolved path', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'rtk', 'config.toml');
  const calls = [];
  const run = async (file, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'config') return { ok: true, code: 0, stdout: '', stderr: '', failure: null };
    return OK_RUN()(file, args);
  };
  const result = await setSetting(
    { id: 'telemetry', value: true },
    { platform: 'win32', configFile, resolve: () => ({ path: 'rtk.exe', source: 'path' }), run }
  );
  // rtk reported success, so this is not a create failure: the plugin writes
  // its minimal target-only config and says so through changed/created/backup.
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(result.created, true);
  assert.equal(result.backup, null);
  assert.equal(readFileSync(configFile, 'utf8'), '[telemetry]\nenabled = true');
  assert.deepEqual(calls, ['--version', 'config --create']);
});

test('setSetting distinguishes a freshly created config from a changed value', async (t) => {
  const dir = tempDir(t);
  const configFile = join(dir, 'rtk', 'config.toml');
  const calls = [];
  const run = async (file, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'config') {
      mkdirSync(dirname(configFile), { recursive: true });
      // rtk's default telemetry is disabled, and the caller explicitly asks
      // for that same default value.
      writeFileSync(configFile, '[telemetry]\nenabled = false\n');
      return { ok: true, code: 0, stdout: '', stderr: '', failure: null };
    }
    return OK_RUN()(file, args);
  };
  const result = await setSetting(
    { id: 'telemetry', value: false },
    { platform: 'win32', configFile, resolve: () => ({ path: 'rtk.exe', source: 'path' }), run }
  );
  assert.equal(result.ok, true);
  assert.equal(result.created, true, 'rtk created the file on this explicit toggle');
  assert.equal(result.changed, false, 'the value already matched, so nothing was rewritten');
  assert.equal(result.backup, null);
  assert.equal(existsSync(configFile + '.bak'), false);
  assert.equal(readFileSync(configFile, 'utf8'), '[telemetry]\nenabled = false\n');
  assert.deepEqual(calls, ['--version', 'config --create']);
});

test('live: describeState matches `rtk gain --all --format json` from PATH', { skip: !resolveRtkCommand() && 'rtk is not installed on this machine' }, async () => {
  const located = resolveRtkCommand();
  assert.ok(located, 'resolveRtkCommand found rtk');
  for (const args of [
    ['--version'],
    ['gain', '--all', '--format', 'json'],
  ]) {
    const direct = await runExecutable(located.path, args, 8000);
    assert.equal(direct.ok, true, `direct ${args.join(' ')} failed`);
  }
  const version = await runExecutable(located.path, ['--version'], 3000);
  assert.match(version.stdout, /^rtk \d+\.\d+\.\d+/);
  const state = await describeState();
  assert.equal(state.rtk.installed, true);
  assert.equal(state.rtk.version, version.stdout.trim().split(/\r?\n/)[0]);
  assert.equal(state.statsError, null);
  const direct = await runExecutable(located.path, ['gain', '--all', '--format', 'json'], 8000);
  const parsed = parseGainJson(direct.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(state.stats.summary, parsed.summary, 'panel summary equals direct rtk gain output');
  assert.deepEqual(state.stats.view, gainView(gainMetrics(parsed.summary)));
});
