import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIDGE_PREFIX,
  admissionRejection,
  createRoutes,
  isLocalRequestAllowed,
  isLoopbackAddress,
  isLoopbackHostname,
  makeGuard,
  parseAuthority,
  readJsonBody,
  writeJson,
} from '../lib/bridge.js';

function fakeRequest({ method = 'POST', headers = {}, body, remote = '127.0.0.1' } = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  return {
    method,
    headers: { host: '127.0.0.1:2900', ...headers },
    socket: { remoteAddress: remote },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  };
}

function fakeResponse() {
  const res = {
    status: null,
    headers: null,
    body: null,
    writeHead(status, headers) {
      res.status = status;
      res.headers = headers;
    },
    end(payload) {
      res.body = payload;
    },
  };
  return res;
}

test('loopback helpers recognise local authorities only', () => {
  assert.equal(isLoopbackAddress('127.0.0.1'), true);
  assert.equal(isLoopbackAddress('127.0.0.7'), true);
  assert.equal(isLoopbackAddress('::1'), true);
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackAddress('10.0.0.2'), false);
  assert.equal(isLoopbackHostname('localhost'), true);
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('example.com'), false);
  assert.equal(isLoopbackHostname('localhost.evil.example'), false);
  assert.equal(parseAuthority('127.0.0.1:2900').hostname, '127.0.0.1');
  assert.equal(parseAuthority(''), null);
});

test('isLocalRequestAllowed accepts same-origin loopback POSTs and rejects the rest', () => {
  assert.equal(isLocalRequestAllowed(fakeRequest()), true);
  assert.equal(isLocalRequestAllowed(fakeRequest({ headers: { host: 'localhost:2900', origin: 'http://localhost:2900' } })), true);
  assert.equal(isLocalRequestAllowed(fakeRequest({ headers: { host: '192.168.1.5:2900' } })), false);
  assert.equal(isLocalRequestAllowed(fakeRequest({ headers: { 'sec-fetch-site': 'cross-site' } })), false);
  assert.equal(isLocalRequestAllowed(fakeRequest({ headers: { origin: 'http://evil.example' } })), false);
  assert.equal(isLocalRequestAllowed(fakeRequest({ headers: { origin: 'not-a-url' } })), false);
  assert.equal(isLocalRequestAllowed(fakeRequest({ remote: '192.168.1.20' })), false);
  assert.equal(isLocalRequestAllowed(fakeRequest({ headers: { host: '' } })), false);
  assert.equal(isLocalRequestAllowed({ headers: {}, socket: undefined }), false);
});

test('admissionRejection honours the host connection service and fails closed on unknown shapes', () => {
  assert.equal(admissionRejection(fakeRequest(), undefined), undefined);
  const admitPeer = { admit: () => ({ peer: { id: 'local' } }) };
  assert.equal(admissionRejection(fakeRequest(), admitPeer), undefined);
  const admitReject = { admit: () => ({ rejection: 'unauthenticated' }) };
  assert.equal(admissionRejection(fakeRequest(), admitReject), 'unauthenticated');
  const admitWeird = { admit: () => ({ unexpected: true }) };
  assert.equal(admissionRejection(fakeRequest(), admitWeird), 503);
  const admitThrows = { admit: () => { throw new Error('x'); } };
  assert.equal(admissionRejection(fakeRequest(), admitThrows), 503);
  const legacyAllow = { requestRejection: () => null };
  assert.equal(admissionRejection(fakeRequest(), legacyAllow), undefined);
  const legacyDeny = { requestRejection: () => 403 };
  assert.equal(admissionRejection(fakeRequest(), legacyDeny), 403);
  assert.equal(admissionRejection(fakeRequest(), {}), undefined);
});

test('makeGuard rejects foreign, non-POST and admission-rejected requests', () => {
  const guard = makeGuard(() => undefined);
  const foreign = fakeResponse();
  assert.equal(guard(fakeRequest({ headers: { host: 'evil.example' } }), foreign), false);
  assert.equal(foreign.status, 403);
  assert.equal(JSON.parse(foreign.body).code, 'forbidden');
  assert.equal(foreign.headers['content-type'], 'application/json; charset=utf-8');

  const get = fakeResponse();
  assert.equal(guard(fakeRequest({ method: 'GET' }), get), false);
  assert.equal(get.status, 405);

  const admitted = makeGuard(() => ({ admit: () => ({ rejection: 'needs-auth' }) }));
  const denied = fakeResponse();
  assert.equal(admitted(fakeRequest(), denied), false);
  assert.equal(denied.status, 503);
  assert.equal(JSON.parse(denied.body).code, 'admission-rejected');

  const admitOk = makeGuard(() => ({ admit: () => ({ peer: { id: 'local' } }) }));
  const allowed = fakeResponse();
  assert.equal(admitOk(fakeRequest(), allowed), true);
  assert.equal(allowed.body, null);
});

test('readJsonBody parses JSON and refuses malformed or oversized bodies', async () => {
  assert.deepEqual(await readJsonBody(fakeRequest({ body: { id: 'emoji', value: false } })), { id: 'emoji', value: false });
  assert.equal(await readJsonBody(fakeRequest()), undefined);
  assert.equal(await readJsonBody(fakeRequest({ body: '{oops' })), undefined);
  assert.equal(await readJsonBody(fakeRequest({ body: JSON.stringify({ big: 'x'.repeat(40 * 1024) }) })), undefined);
});

test('writeJson always emits JSON with no-store', () => {
  const res = fakeResponse();
  writeJson(res, 201, { ok: true });
  assert.equal(res.status, 201);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body, '{"ok":true}');
});

test('createRoutes registers the two exact POST endpoints and returns real handler results', async () => {
  const routes = createRoutes({
    describe: async () => ({ ok: true, marker: 'described' }),
    setSetting: async (body) => ({ ok: true, echo: body }),
  });
  assert.deepEqual(routes.map((route) => [route.kind, route.path]), [
    ['exact', `${BRIDGE_PREFIX}/describe`],
    ['exact', `${BRIDGE_PREFIX}/setting`],
  ]);
  const describe = routes[0];
  const set = routes[1];

  const describeRes = fakeResponse();
  await describe.handler(fakeRequest(), describeRes);
  assert.equal(describeRes.status, 200);
  assert.deepEqual(JSON.parse(describeRes.body), { ok: true, marker: 'described' });

  const setRes = fakeResponse();
  await set.handler(fakeRequest({ body: { id: 'emoji', value: false } }), setRes);
  assert.equal(setRes.status, 200);
  assert.deepEqual(JSON.parse(setRes.body), { ok: true, echo: { id: 'emoji', value: false } });

  const badRes = fakeResponse();
  await set.handler(fakeRequest({ body: '{not json' }), badRes);
  assert.equal(badRes.status, 400);
  assert.equal(JSON.parse(badRes.body).code, 'bad-request');

  const forbidden = fakeResponse();
  await describe.handler(fakeRequest({ headers: { origin: 'http://evil.example' } }), forbidden);
  assert.equal(forbidden.status, 403);
});

test('handler failures become structured 500 responses without leaking stack traces', async () => {
  const routes = createRoutes({
    describe: async () => {
      throw new Error('disk exploded at C:\\secret\\path');
    },
    setSetting: async () => {
      throw new Error('write exploded');
    },
  });
  const describeRes = fakeResponse();
  await routes[0].handler(fakeRequest(), describeRes);
  assert.equal(describeRes.status, 500);
  const body = JSON.parse(describeRes.body);
  assert.equal(body.ok, false);
  assert.equal(body.code, 'describe-failed');
  assert.match(body.message, /disk exploded/);

  const setRes = fakeResponse();
  await routes[1].handler(fakeRequest({ body: { id: 'emoji', value: true } }), setRes);
  assert.equal(setRes.status, 500);
  assert.equal(JSON.parse(setRes.body).code, 'setting-failed');
});
