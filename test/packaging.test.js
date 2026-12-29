import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

const PUBLISHED_ENTRIES = ['lib/index.js', 'lib/client.js', 'lib/bridge.js', 'lib/rtk.js', 'lib/toml.js'];

test('package.json is a native DSH bundle manifest without dshGo', () => {
  assert.equal(pkg.name, 'local-rtk');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.main, './lib/index.js');
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.4 <0.5.0-0');
  assert.equal('dshGo' in pkg, false);
  assert.equal('dependencies' in pkg, false);
  assert.equal('devDependencies' in pkg, false);
  assert.deepEqual(pkg.dsh, { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web', immediately: true } });
  assert.equal(pkg.exports['.'], './lib/index.js');
  assert.equal(pkg.exports['./client'], './lib/client.js');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.equal(pkg.exports['./icon'], './icon.svg');
  for (const required of ['lib', 'locale', 'icon.svg', 'cordis.patch.yml']) {
    assert.ok(pkg.files.includes(required), `files covers ${required}`);
  }
  assert.equal(pkg.repository.url, 'https://github.com/Blackcat-guo/local-rtk.git');
});

test('every published file exists and the patch row keeps id/name local-rtk', () => {
  for (const rel of [...PUBLISHED_ENTRIES, 'cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg', 'README.md']) {
    assert.ok(existsSync(join(ROOT, rel)), `${rel} exists`);
  }
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /-\s*insert:/);
  assert.match(patch, /id:\s*local-rtk/);
  assert.match(patch, /name:\s*local-rtk/);
});

test('locale files are valid JSON with meta title and description', () => {
  for (const lang of ['en', 'zh']) {
    const meta = JSON.parse(readFileSync(join(ROOT, 'locale', `${lang}.json`), 'utf8'));
    assert.equal(meta.meta.title, 'RTK');
    assert.equal(typeof meta.meta.description, 'string');
    assert.ok(meta.meta.description.length > 10);
  }
});

test('icon is a self-contained SVG artwork', () => {
  const svg = readFileSync(join(ROOT, 'icon.svg'), 'utf8');
  assert.match(svg, /^<svg [^>]*viewBox="0 0 36 36"/);
  assert.match(svg, /<\/svg>\s*$/);
  assert.equal(/<script|<style|foreignObject|onload=/i.test(svg), false);
});

test('published JS entries pass `node --check`', () => {
  for (const rel of PUBLISHED_ENTRIES) {
    const result = spawnSync(process.execPath, ['--check', join(ROOT, rel)], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${rel}: ${result.stderr || result.stdout}`);
  }
});

test('sources contain no dshGo, no UI-primitives import, no iframe, no shell execution', () => {
  const hostIndex = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8');
  const hostRtk = readFileSync(join(ROOT, 'lib', 'rtk.js'), 'utf8');
  const client = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8');
  for (const [name, source] of [['index.js', hostIndex], ['rtk.js', hostRtk], ['client.js', client]]) {
    assert.equal(/dshGo/.test(source), false, `${name} must not reference dshGo`);
    assert.equal(/@deepseek-ai\/dsh-client-ui-primitives/.test(source), false, `${name} must not import UI primitives`);
    assert.equal(/<iframe|createElement\(\s*["']iframe["']/.test(source), false, `${name} must not use an iframe`);
  }
  assert.match(hostRtk, /execFile/);
  assert.match(hostRtk, /shell:\s*false/);
  assert.equal(/shell:\s*true/.test(hostRtk), false);
  assert.equal(/\bexecSync\b|\bspawnSync\b/.test(hostRtk), false);
  assert.match(hostRtk, /timeout:\s*timeoutMs/);
  assert.match(client, /window\.__ModuleLoader__\.load\(/);
});

test('host entry registers both bridge routes through webServer and disposes them', async () => {
  const mod = await import(pathToFileURL(join(ROOT, 'lib', 'index.js')).href);
  assert.equal(mod.name, 'local-rtk');
  assert.equal(typeof mod.apply, 'function');

  const registered = [];
  const cleanups = [];
  const admitContextCalls = [];
  const webServer = {
    register(route) {
      registered.push(route);
      return () => {
        registered.splice(registered.indexOf(route), 1);
      };
    },
  };
  const sctx = {
    get(service) {
      if (service === 'webServer') return webServer;
      return undefined;
    },
    effect(fn) {
      const dispose = fn();
      cleanups.push(dispose);
      return dispose;
    },
    inject(names, callback) {
      admitContextCalls.push(names);
      // Simulate a host without connection.authentication: callback is not invoked.
    },
  };
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['webServer']);
      callback(sctx);
    },
  };
  mod.apply(ctx);
  assert.deepEqual(registered.map((route) => route.path), ['/api/local-rtk/describe', '/api/local-rtk/setting']);
  assert.deepEqual(registered.map((route) => route.kind), ['exact', 'exact']);
  assert.deepEqual(registered.map((route) => typeof route.handler), ['function', 'function']);
  for (const dispose of cleanups) if (typeof dispose === 'function') dispose();
  assert.equal(registered.length, 0);
  assert.deepEqual(admitContextCalls, [['connection:authentication'], ['connection.authentication']]);
});

test('host entry adopts the connection service when the host provides it', async () => {
  const mod = await import(pathToFileURL(join(ROOT, 'lib', 'index.js')).href);
  const registered = [];
  let admitted = 0;
  const connection = {
    admit() {
      admitted++;
      return { peer: { id: 'loopback' } };
    },
  };
  const actx = {
    get(service) {
      return service === 'connection' ? connection : undefined;
    },
    effect(fn) {
      return fn();
    },
  };
  const sctx = {
    get() {
      return { register: (route) => (registered.push(route), () => {}) };
    },
    effect(fn) {
      return fn();
    },
    inject(names, callback) {
      assert.ok(names[0] === 'connection:authentication' || names[0] === 'connection.authentication');
      if (names[0] === 'connection:authentication') callback(actx);
    },
  };
  mod.apply({
    inject(names, callback) {
      callback(sctx);
    },
  });
  assert.equal(registered.length, 2);
  const response = {
    status: null,
    body: null,
    writeHead(status) {
      this.status = status;
    },
    end(payload) {
      this.body = payload;
    },
  };
  const request = { method: 'POST', headers: { host: '127.0.0.1:2900' }, socket: { remoteAddress: '127.0.0.1' } };
  await registered[0].handler(request, response);
  assert.equal(admitted, 1, 'guard consulted connection.admit');
  assert.equal(response.status, 200);
  const payload = JSON.parse(response.body);
  assert.equal(payload.ok, true);
  assert.equal(typeof payload.rtk.installed, 'boolean');
  assert.equal(payload.settings.length, 5);
  assert.equal(typeof payload.config.path, 'string');
});

test('host entry refuses a request when connection.admit rejects', async () => {
  const mod = await import(pathToFileURL(join(ROOT, 'lib', 'index.js')).href);
  const registered = [];
  const actx = {
    get: () => ({ admit: () => ({ rejection: 'unauthenticated' }) }),
    effect: (fn) => fn(),
  };
  const sctx = {
    get: () => ({ register: (route) => (registered.push(route), () => {}) }),
    effect: (fn) => fn(),
    inject: (names, callback) => callback(actx),
  };
  mod.apply({ inject: (names, callback) => callback(sctx) });
  const response = {
    status: null,
    body: null,
    writeHead(status) {
      this.status = status;
    },
    end(payload) {
      this.body = payload;
    },
  };
  await registered[1].handler(
    { method: 'POST', headers: { host: '127.0.0.1:2900' }, socket: { remoteAddress: '127.0.0.1' } },
    response
  );
  assert.equal(response.status, 503);
  assert.equal(JSON.parse(response.body).code, 'admission-rejected');
});

test('client factory registers the sidebar icon and the main panel for local-rtk', async () => {
  const previousWindow = globalThis.window;
  let definition = null;
  globalThis.window = { __ModuleLoader__: { load(def) { definition = def; } } };
  try {
    await import(pathToFileURL(join(ROOT, 'lib', 'client.js')).href + '?t=' + Date.now());
  } finally {
    globalThis.window = previousWindow;
  }
  assert.ok(definition, 'client.js called window.__ModuleLoader__.load');
  assert.equal(definition.id, 'local-rtk');
  assert.equal(typeof definition.factory, 'function');

  const reactShim = {
    createElement: (...args) => args,
    useState: (init) => [init, () => {}],
    useRef: (init) => ({ current: init }),
    useCallback: (fn) => fn,
    useEffect: () => {},
    useSyncExternalStore: (_sub, get) => get(),
    Fragment: 'Fragment',
  };
  const exportsObject = definition.factory((id) => {
    assert.equal(id, 'react');
    return reactShim;
  });
  assert.deepEqual(exportsObject.inject, ['slots']);
  assert.equal(typeof exportsObject.apply, 'function');

  const registrations = [];
  const disposed = [];
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['locale']);
      callback({
        get(service) {
          assert.equal(service, 'locale');
          return { subscribe: () => () => {} };
        },
        on: () => () => {},
        effect(fn) {
          disposed.push(fn());
        },
      });
    },
    slots: {
      inject(name, callback) {
        assert.ok(name === 'sidebar.panellist' || name === 'main');
        return callback();
      },
      register(meta, component) {
        registrations.push({ meta, component });
        return () => {};
      },
    },
  };
  exportsObject.apply(ctx);
  assert.deepEqual(registrations.map((entry) => entry.meta.name), ['sidebar.panellist', 'main']);
  assert.equal(registrations[0].meta.id, 'local-rtk');
  assert.equal(registrations[0].meta.order, 32);
  assert.equal(registrations[0].meta.label(), 'RTK');
  assert.equal(typeof registrations[0].component, 'function');
  assert.equal(registrations[1].meta.key, 'local-rtk');
  assert.equal(typeof registrations[1].component, 'function');
  // The sidebar glyph renders as an SVG with the host-provided size.
  const icon = registrations[0].component({ size: 20, active: false });
  assert.equal(icon[0], 'svg');
  assert.equal(icon[1].width, 20);
  assert.equal(icon[1].height, 20);
  for (const dispose of disposed) if (typeof dispose === 'function') dispose();
});
