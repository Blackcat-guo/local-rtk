// local-rtk · DSH Desktop bundle (Host half)
//
// Registers the local HTTP bridge the client panel talks to. The UI itself is
// lib/client.js (browser half) and uses the same bundle row id: local-rtk.
import { createRoutes } from './bridge.js';
import { describeState, setSetting } from './rtk.js';

export const name = 'local-rtk';

export function apply(ctx) {
  ctx.inject(['webServer'], (sctx) => {
    // Admission is only available on a context that injected the authentication
    // service; when the host has no such service the bridge relies on its own
    // loopback same-origin guard. Mirrors dsh-free-search's wiring.
    let admissionContext = sctx;
    if (typeof sctx.inject === 'function') {
      const bindAuthContext = (actx) => {
        admissionContext = actx;
        actx.effect(() => () => {
          if (admissionContext === actx) admissionContext = sctx;
        }, 'local-rtk: admission context');
      };
      // DSH 0.4 renamed the associated service key to `connection:authentication`.
      // Inject the 0.4 key first and keep the legacy dot key as the fallback so
      // one bundle serves both lines.
      sctx.inject(['connection:authentication'], bindAuthContext);
      sctx.inject(['connection.authentication'], (actx) => {
        if (admissionContext === sctx) bindAuthContext(actx);
      });
    }
    const connection = () => {
      try {
        return admissionContext.get('connection');
      } catch {
        return undefined;
      }
    };
    const routes = createRoutes({
      describe: () => describeState(),
      setSetting: (body) => setSetting(body),
      connection,
    });
    // One effect per route: if a later registration throws (duplicate path),
    // the earlier routes are still disposed with this fiber.
    for (const route of routes) {
      sctx.effect(() => sctx.get('webServer').register(route), `local-rtk: route ${route.path}`);
    }
  });
}
