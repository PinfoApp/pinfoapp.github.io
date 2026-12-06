// Short links: /e/<code>. <code> is 8 characters from the alphabet
// 23456789abcdefghjkmnpqrstuvwxyz. Resolved to an event id via the Supabase
// RPC resolve_event_code, then handled exactly like /event/<uuid>. The one
// pre-rendered page under /e/ (the example event) is used as it is. See
// functions/_lib/eventPage.js for what the preview shows.

import { cardForCode, genericCard, handleEventRequest } from "../_lib/eventPage.js";

const CODE_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/;

export async function onRequest(context) {
  const { env, params } = context;
  const resolve = () => (CODE_RE.test(params.code) ? cardForCode(env, params.code) : genericCard());
  return handleEventRequest(context, resolve, true);
}
