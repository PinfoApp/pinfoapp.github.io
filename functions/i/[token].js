// Invite links: /i/<token>. New tokens are 10 characters from the alphabet
// 23456789abcdefghjkmnpqrstuvwxyz; older invite links use a 24-character
// URL-safe token. See functions/_lib/eventPage.js for how a token is resolved
// and what the preview shows.

import { handleEventPath } from "../_lib/eventPage.js";

export async function onRequest(context) {
  return handleEventPath(context, "invite", context.params.token);
}
