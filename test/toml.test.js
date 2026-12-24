import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TOGGLES,
  formatInt,
  formatPct,
  nextValue,
  normalizeValue,
  parseConfig,
  readSettings,
  setTomlValue,
  settingValue,
  toFiniteNumber,
} from '../lib/toml.js';

const SAMPLE = [
  '[tracking]',
  'enabled = true',
  'history_days = 90',
  '',
  '[display]',
  'colors = true # keep colors',
  'emoji = false',
  'max_width = 120',
  '',
  '[telemetry]',
  'enabled = false',
  'consent_given = false',
  '',
  '[filters]',
  'ignore_dirs = ["node_modules", ".git"]',
  '',
  '[awareness]',
  'level = "high"',
  '',
].join('\n');

test('parseConfig reads flat section.key pairs and skips arrays', () => {
  const parsed = parseConfig(SAMPLE);
  assert.equal(parsed['tracking.enabled'], true);
  assert.equal(parsed['tracking.history_days'], '90');
  assert.equal(parsed['display.emoji'], false);
  assert.equal(parsed['telemetry.enabled'], false);
  assert.equal(parsed['awareness.level'], 'high');
  assert.equal(parsed['filters.ignore_dirs'], undefined);
});

test('readSettings maps the five toggles with rtk defaults', () => {
  assert.deepEqual(readSettings(''), {
    tracking: true,
    emoji: true,
    colors: true,
    telemetry: false,
    awareness: 'default',
  });
  assert.deepEqual(readSettings(SAMPLE), {
    tracking: true,
    emoji: false,
    colors: true,
    telemetry: false,
    awareness: 'high',
  });
  assert.equal(TOGGLES.length, 5);
});

test('setTomlValue changes only the target key and keeps every other line', () => {
  const before = readSettings(SAMPLE);
  const after = setTomlValue(SAMPLE, 'telemetry', 'enabled', true);
  const beforeLines = SAMPLE.split('\n');
  const afterLines = after.split('\n');
  assert.equal(afterLines.length, beforeLines.length);
  let changed = 0;
  for (let i = 0; i < beforeLines.length; i++) {
    if (beforeLines[i] !== afterLines[i]) {
      changed++;
      assert.equal(afterLines[i], 'enabled = true');
    }
  }
  assert.equal(changed, 1);
  assert.equal(readSettings(after).telemetry, true);
  assert.equal(readSettings(after).tracking, before.tracking);
  assert.equal(readSettings(after).emoji, before.emoji);
  assert.equal(readSettings(after).awareness, before.awareness);
});

test('setTomlValue keeps trailing comments and quoted enum values', () => {
  const after = setTomlValue(SAMPLE, 'display', 'colors', false);
  assert.match(after, /^colors = false # keep colors$/m);
  const level = setTomlValue(SAMPLE, 'awareness', 'level', 'full');
  assert.match(level, /^level = "full"$/m);
  assert.equal(readSettings(level).awareness, 'full');
});

test('setTomlValue appends a missing key inside the existing section and a missing section at the end', () => {
  const withKey = setTomlValue(SAMPLE, 'display', 'new_flag', true);
  assert.match(withKey, /max_width = 120\nnew_flag = true\n\n\[telemetry\]/);
  const withSection = setTomlValue(SAMPLE, 'custom', 'flag', 3);
  assert.match(withSection, /\n\[custom\]\nflag = 3$/);
  assert.equal(parseConfig(withSection)['custom.flag'], '3');
});

test('setTomlValue preserves CRLF line endings', () => {
  const crlf = '[tracking]\r\nenabled = true\r\n[display]\r\nemoji = true\r\n';
  const out = setTomlValue(crlf, 'display', 'emoji', false);
  assert.equal(out, '[tracking]\r\nenabled = true\r\n[display]\r\nemoji = false\r\n');
});

test('only the first matching section is amended', () => {
  const twice = '[display]\nemoji = true\n\n[other]\nx = 1\n\n[display]\nemoji = true\n';
  const out = setTomlValue(twice, 'display', 'emoji', false);
  assert.equal(out, '[display]\nemoji = false\n\n[other]\nx = 1\n\n[display]\nemoji = true\n');
});

test('settingValue falls back to the toggle default when absent', () => {
  const toggle = TOGGLES.find((entry) => entry.id === 'telemetry');
  assert.equal(settingValue(toggle, {}), false);
  assert.equal(settingValue(toggle, { 'telemetry.enabled': 'true' }), true);
});

test('nextValue flips booleans and cycles enum levels', () => {
  const telemetry = TOGGLES.find((entry) => entry.id === 'telemetry');
  const awareness = TOGGLES.find((entry) => entry.id === 'awareness');
  assert.equal(nextValue(telemetry, false), true);
  assert.equal(nextValue(telemetry, true), false);
  assert.equal(nextValue(awareness, 'default'), 'high');
  assert.equal(nextValue(awareness, 'high'), 'full');
  assert.equal(nextValue(awareness, 'full'), 'default');
});

test('normalizeValue accepts only schema-valid values', () => {
  const telemetry = TOGGLES.find((entry) => entry.id === 'telemetry');
  const awareness = TOGGLES.find((entry) => entry.id === 'awareness');
  assert.equal(normalizeValue(telemetry, true), true);
  assert.equal(normalizeValue(telemetry, 'yes'), undefined);
  assert.equal(normalizeValue(awareness, 'full'), 'full');
  assert.equal(normalizeValue(awareness, 'max'), undefined);
});

test('number formatting never invents a zero', () => {
  assert.equal(toFiniteNumber(null), null);
  assert.equal(toFiniteNumber(undefined), null);
  assert.equal(toFiniteNumber(true), null);
  assert.equal(toFiniteNumber('12'), 12);
  assert.equal(toFiniteNumber(Number.NaN), null);
  assert.equal(formatInt(3081), '3,081');
  assert.equal(formatInt(0), '0');
  assert.equal(formatInt(null), '—');
  assert.equal(formatInt(1234567), '1,234,567');
  assert.equal(formatPct(13.712), '13.7%');
  assert.equal(formatPct(null), '—');
});
