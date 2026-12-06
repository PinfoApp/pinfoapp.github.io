// Short links: /e/<code>, 8 characters from the alphabet
// 23456789abcdefghjkmnpqrstuvwxyz. See functions/_lib/eventPage.js for how a
// code is resolved and what the preview shows.

import { handleEventPath } from "../_lib/eventPage.js";

export async function onRequest(context) {
  return handleEventPath(context, "code", context.params.code);
}
