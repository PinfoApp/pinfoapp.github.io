// Invite links: /i/<token>. New tokens are 10 characters from the alphabet
// 23456789abcdefghjkmnpqrstuvwxyz; older invite links use a 24-character
// URL-safe token (letters, digits, "-", "_") - both are accepted. Resolved
// via the Supabase RPC get_invite_preview, which says whether the event is
// private. See functions/_lib/eventPage.js for what the preview shows.

import { cardForInvite, genericCard, handleEventRequest } from "../_lib/eventPage.js";

const NEW_TOKEN_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{10}$/;
const LEGACY_TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;

export async function onRequest(context) {
  const { env, params } = context;
  const token = params.token;
  const valid = NEW_TOKEN_RE.test(token) || LEGACY_TOKEN_RE.test(token);
  return handleEventRequest(context, () => (valid ? cardForInvite(env, token) : genericCard()), false);
}
