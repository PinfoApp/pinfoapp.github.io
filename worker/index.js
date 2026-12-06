// The same link previews as functions/*, as one Worker with static assets, for
// a Cloudflare Workers project connected to this repository (wrangler.jsonc).
// Only /event/<id>, /e/<code> and /i/<token> run this code (run_worker_first);
// every other path, and /event/ itself, is a static file served as it is.
// See functions/_lib/eventPage.js for what the preview shows.

import { handleEventPath } from "../functions/_lib/eventPage.js";

const ROUTES = [
  ["event", /^\/event\/([^/]+)\/?$/],
  ["code", /^\/e\/([^/]+)\/?$/],
  ["invite", /^\/i\/([^/]+)\/?$/],
];

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    for (const [kind, re] of ROUTES) {
      const m = path.match(re);
      if (m && m[1] !== "index.html") {
        let param = m[1];
        try {
          param = decodeURIComponent(param);
        } catch (e) {
          /* keep the raw text: it simply will not match */
        }
        const context = { request, env, waitUntil: (p) => ctx.waitUntil(p) };
        return handleEventPath(context, kind, param);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
