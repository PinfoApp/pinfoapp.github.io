// Direct event links: /event/<uuid>, optionally with ?t=<token> (magic
// invite links). See functions/_lib/eventPage.js for what the preview shows
// and the security notes that apply to this whole family of routes.

import { handleEventPath } from "../_lib/eventPage.js";

export async function onRequest(context) {
  return handleEventPath(context, "event", context.params.id);
}
