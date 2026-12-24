// HTTP bridge for the local-rtk client panel.
//
// Routes are registered on DSH's webServer as exact POST routes under
// /api/local-rtk. The guard mirrors dsh-free-search's bridge: POST only,
// loopback same-origin only, and when the host exposes a `connection` service
// its admission decision (admit / requestRejection) is honoured as well.

export const BRIDGE_PREFIX = '/api/local-rtk';
const MAX_JSON_BODY_BYTES = 32 * 1024;

export function parseAuthority(authority) {
  try {
    return new URL('http://' + authority);
  } catch {
    return null;
  }
}

export function isLoopbackAddress(address) {
  const value = String(address ?? '');
  return value === '127.0.0.1' || value === '::1' || value === '::ffff:127.0.0.1' || /^127\./.test(value);
}

export function isLoopbackHostname(hostname) {
  const host = String(hostname ?? '').toLowerCase();
  if (host === 'localhost' || host === '[::1]' || host === '::1') return true;
  const parts = host.split('.');
  return parts.length === 4 && parts[0] === '127' && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

/**
 * True only for a same-origin request addressed to a loopback authority from a
 * loopback socket. Cross-site fetches and foreign Origin headers are rejected.
 */
export function isLocalRequestAllowed(request) {
  const headers = request?.headers ?? {};
  const host = headers.host;
  if (typeof host !== 'string' || host.trim() === '') return false;
  const hostUrl = parseAuthority(host);
  if (hostUrl === null) return false;
  if (headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = headers.origin;
  if (origin !== undefined && origin !== null && origin !== '') {
    try {
      if (new URL(origin).host !== hostUrl.host) return false;
    } catch {
      return false;
    }
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false;
  const remote = request?.socket?.remoteAddress;
  return remote === undefined || remote === null || isLoopbackAddress(remote);
}

/**
 * Ask the host's connection service whether this request is admitted.
 * Returns undefined when allowed (or when the service is absent), otherwise an
 * HTTP status code. Unrecognised answers fail closed with 503.
 */
export function admissionRejection(request, connection) {
  if (connection === undefined || connection === null) return undefined;
  try {
    if (typeof connection.admit === 'function') {
      const admission = connection.admit.call(connection, request);
      if (admission && typeof admission === 'object') {
        if ('rejection' in admission) return admission.rejection ?? undefined;
        if ('peer' in admission) return undefined;
      }
      return 503;
    }
    if (typeof connection.requestRejection === 'function') {
      return connection.requestRejection.call(connection, request) ?? undefined;
    }
  } catch {
    return 503;
  }
  return undefined;
}

export function writeJson(response, status, body) {
  const payload = JSON.stringify(body);
  if (typeof response.writeHead === 'function') {
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    });
  } else if ('statusCode' in response) {
    response.statusCode = status;
  }
  response.end(payload);
}

export async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX_JSON_BODY_BYTES) return undefined;
      chunks.push(buffer);
    }
  } catch {
    return undefined;
  }
  if (chunks.length === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}

function detailOf(error) {
  const text = String(error?.message ?? error ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 240 ? text.slice(0, 239) + '…' : text;
}

/** Build the request guard bound to a connection getter. */
export function makeGuard(connection = () => undefined) {
  return function guard(request, response) {
    let service;
    try {
      service = typeof connection === 'function' ? connection() : connection;
    } catch {
      service = undefined;
    }
    const rejection = admissionRejection(request, service);
    if (rejection !== undefined && rejection !== null && rejection !== false) {
      const status = typeof rejection === 'number' ? rejection : 503;
      writeJson(response, status, {
        ok: false,
        code: 'admission-rejected',
        error: status === 401 || status === 403 ? 'host authentication required' : 'bridge admission unavailable',
      });
      return false;
    }
    if (!isLocalRequestAllowed(request)) {
      writeJson(response, 403, { ok: false, code: 'forbidden', error: 'local same-origin request required' });
      return false;
    }
    if (request.method !== 'POST') {
      writeJson(response, 405, { ok: false, code: 'method-not-allowed', error: 'use POST' });
      return false;
    }
    return true;
  };
}

/**
 * @param {{ describe: () => Promise<object>, setSetting: (body: object) => Promise<object>, connection?: () => unknown }} handlers
 */
export function createRoutes({ describe, setSetting, connection = () => undefined }) {
  const guard = makeGuard(connection);
  return [
    {
      kind: 'exact',
      path: `${BRIDGE_PREFIX}/describe`,
      handler: async (request, response) => {
        if (!guard(request, response)) return;
        try {
          writeJson(response, 200, await describe());
        } catch (error) {
          writeJson(response, 500, { ok: false, code: 'describe-failed', error: 'could not read RTK state', message: detailOf(error) });
        }
      },
    },
    {
      kind: 'exact',
      path: `${BRIDGE_PREFIX}/setting`,
      handler: async (request, response) => {
        if (!guard(request, response)) return;
        const body = await readJsonBody(request);
        if (body === undefined || body === null || typeof body !== 'object' || Array.isArray(body)) {
          writeJson(response, 400, { ok: false, code: 'bad-request', error: 'malformed JSON body' });
          return;
        }
        try {
          writeJson(response, 200, await setSetting(body));
        } catch (error) {
          writeJson(response, 500, { ok: false, code: 'setting-failed', error: 'could not update the setting', message: detailOf(error) });
        }
      },
    },
  ];
}
