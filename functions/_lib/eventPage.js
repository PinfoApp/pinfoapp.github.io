// Shared logic for the three Cloudflare Pages Functions that serve the event
// pages with server-rendered link-preview tags:
//   functions/event/[id].js  - direct event links, optionally with ?t=<token>
//   functions/e/[code].js    - short links, resolved via resolve_event_code
//   functions/i/[token].js   - invite links, resolved via get_invite_preview
//
// Why this exists: link-preview crawlers (WhatsApp, iMessage, Facebook,
// Slack) do not run JavaScript and need an HTTP 200. The static pages fill
// their og:/twitter: tags in the browser, and on GitHub Pages these paths
// are served from 404.html with an HTTP 404, so no card is built at all.
// Here the tags are correct in the first response, with a 200.
//
// What a person sees in a browser does not change: the page that serves the
// path is fetched as it is and only its <title> and og:/twitter: tags are
// rewritten. Its scripts and markup are never touched. A page that has its
// own file at the requested path (the /e/srbqd2rd example) is served as it is.
//
// What the card shows:
//   - a PUBLIC event: its cover picture (the Pinfo icon when it has none),
//     its title, and a short line with the day (and the time, only when the
//     venue's time zone is known), the venue and the area.
//   - anything else (a private event, a bad or expired link, a deleted or
//     cancelled event, Supabase unreachable): the same generic Pinfo card,
//     with the Pinfo icon and no event details at all. A private event and
//     a link that does not exist look identical on purpose.
//
// Security: only the publishable (anon) key the page already ships is used,
// never a service-role key, so a private event's details can never be read
// here. Private is decided by the server: event_link_status for /e/ and
// /event/, and is_private from get_invite_preview for /i/. Anything that is
// not clearly public falls back to the generic card.

export const DEFAULT_SUPABASE_URL = "https://ftmwhexhxdskasskzglp.supabase.co";
// Publishable (client-safe) key - the same one shipped in event/index.html
// and the app; row-level security still applies server-side in Supabase.
export const DEFAULT_SUPABASE_KEY = "sb_publishable_ESy4TzFh9kWTef57Bfoufg_D3ZSvKEv";

const ICON_URL = "https://pinfoapp.com/assets/pinfo-bb.png";
const ICON_SIZE = 512;

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

// SUPABASE_URL / SUPABASE_KEY can be overridden via Pages environment
// variables (for local `wrangler pages dev` tests); production uses the
// defaults above.
function supabaseConfig(env) {
  return {
    url: (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL,
    key: (env && env.SUPABASE_KEY) || DEFAULT_SUPABASE_KEY,
  };
}

export async function fetchEventById(env, id) {
  if (!id || !UUID_RE.test(id)) return null;
  const { url, key } = supabaseConfig(env);
  const reqUrl =
    url +
    "/rest/v1/events?id=eq." +
    encodeURIComponent(id) +
    "&select=title,image_url,cover_url_app,cover_url_original,date_start," +
    "locations(title,latitude,longitude)&limit=1";
  try {
    const res = await fetch(reqUrl, {
      headers: { apikey: key, Authorization: "Bearer " + key },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return (rows && rows[0]) || null;
  } catch (e) {
    return null;
  }
}

// Calls a Supabase RPC with a JSON body, e.g.
// supabaseRpc(env, "resolve_event_code", { _code: code }). Returns the
// parsed JSON result, or null on any failure (bad code/token, network
// error, non-2xx response) - callers treat null exactly like "not found".
export async function supabaseRpc(env, name, body) {
  const { url, key } = supabaseConfig(env);
  try {
    const res = await fetch(url + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

// ---- The day and time on the card -------------------------------------------
// The data has no time zone. A UTC time must never be shown, and the day can
// differ from the UTC day near midnight, so:
//   - inside the Central European time zone (one rule for all of it, so
//     Europe/Berlin stands for it) the day and the time are shown in local time;
//   - elsewhere only the day is shown, from an approximate local clock
//     (longitude / 15 hours), and left out when that clock is within three
//     hours of midnight, where the day could be wrong;
//   - with no position at all the day is shown only around midday UTC.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function num(v) {
  const n = typeof v === "string" ? parseFloat(v) : v;
  return typeof n === "number" && isFinite(n) ? n : null;
}

function inCentralEurope(lat, lon) {
  return lat !== null && lon !== null && lat >= 37 && lat <= 56 && lon >= 2 && lon <= 20;
}

function dayOf(d) {
  return WEEKDAYS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()];
}

export function describeWhen(iso, latitude, longitude) {
  if (!iso) return "";
  const t = new Date(iso);
  if (isNaN(t.getTime())) return "";
  const lat = num(latitude);
  const lon = num(longitude);

  if (inCentralEurope(lat, lon)) {
    try {
      const parts = {};
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Berlin",
        weekday: "short",
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(t)
        .forEach((p) => {
          parts[p.type] = p.value;
        });
      const month = MONTHS[parseInt(parts.month, 10) - 1];
      if (!month || !parts.weekday) return "";
      return parts.weekday + " " + parseInt(parts.day, 10) + " " + month + ", " + parts.hour + ":" + parts.minute;
    } catch (e) {
      return "";
    }
  }

  if (lon !== null && lon >= -180 && lon <= 180) {
    const local = new Date(t.getTime() + Math.round(lon / 15) * 3600000);
    const h = local.getUTCHours();
    return h < 3 || h >= 21 ? "" : dayOf(local);
  }

  const h = t.getUTCHours();
  return h < 8 || h >= 16 ? "" : dayOf(t);
}

// ---- Smaller copies of covers -----------------------------------------------
// WhatsApp often leaves out pictures over about 300 KB, so the preview uses
// the smaller copy Pinfo already stores when there is one:
//   - a host's own cover in Pinfo's storage, <id>.jpg, has a 640 px copy
//     <id>_s.jpg beside it (covers from before app 2.0.95 have none: the
//     copy is checked with a short HEAD request and the original is used when
//     it is missing). A ?v= query stays on the copy's address.
//   - a picture from Pinfo's cover library (on CloudFront) has a 640 px
//     thumb_url in get_cover_assets, matched by its image_url.
//   - covers from other sites (RA, Eventbrite, Luma, DICE) stay as they are.
// Answers are remembered for ten minutes in this instance.
const COPY_TTL = 600000;
const COPY_WAIT = 1500;
const copyAnswers = new Map();
let libraryAnswer = { at: 0, rows: [] };

function remembered(key, ttl) {
  const hit = copyAnswers.get(key);
  return hit && Date.now() - hit.at < ttl ? hit : null;
}

async function jpegExists(url) {
  // Whether a copy exists does not depend on the ?v= cache-buster after it.
  const key = url.split("?")[0];
  const hit = remembered(key, COPY_TTL);
  if (hit) return hit.value;
  let ok = false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COPY_WAIT);
  try {
    const res = await fetch(url, { method: "HEAD", signal: controller.signal });
    ok = res.status === 200 && /^image\/jpeg/i.test(res.headers.get("content-type") || "");
  } catch (e) {
    ok = false;
  } finally {
    clearTimeout(timer);
  }
  copyAnswers.set(key, { at: Date.now(), value: ok });
  return ok;
}

function storageCopyUrl(env, cover) {
  const base = supabaseConfig(env).url + "/storage/v1/object/public/events/";
  if (cover.indexOf(base) !== 0) return null;
  try {
    const u = new URL(cover);
    if (!/\.jpg$/i.test(u.pathname) || /_s\.jpg$/i.test(u.pathname)) return null;
    u.pathname = u.pathname.replace(/\.jpg$/i, "_s.jpg");
    return u.toString();
  } catch (e) {
    return null;
  }
}

async function libraryRows(env) {
  const age = Date.now() - libraryAnswer.at;
  if (libraryAnswer.at && age < (libraryAnswer.rows.length ? COPY_TTL : 30000)) return libraryAnswer.rows;
  const rows = await supabaseRpc(env, "get_cover_assets", { p_category: null });
  libraryAnswer = { at: Date.now(), rows: Array.isArray(rows) ? rows : [] };
  return libraryAnswer.rows;
}

async function libraryThumb(env, cover) {
  let host = "";
  try {
    host = new URL(cover).hostname;
  } catch (e) {
    return null;
  }
  if (!/\.cloudfront\.net$/i.test(host)) return null;
  const rows = await libraryRows(env);
  const row = rows.find((r) => r && r.image_url === cover);
  return row ? httpsUrl(row.thumb_url) : null;
}

export async function smallerCover(env, cover) {
  const url = httpsUrl(cover);
  if (!url) return cover;
  try {
    const copy = storageCopyUrl(env, url);
    if (copy) return (await jpegExists(copy)) ? copy : url;
    const thumb = await libraryThumb(env, url);
    if (thumb) return thumb;
  } catch (e) {
    /* any trouble: the original picture */
  }
  return url;
}

// ---- The cards -------------------------------------------------------------
function clip(text, max) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

export function genericCard() {
  return {
    generic: true,
    title: "You're invited on Pinfo",
    description: "Open the invite to see the details.",
    image: ICON_URL,
    imageWidth: ICON_SIZE,
    imageHeight: ICON_SIZE,
    twitterCard: "summary",
    pageTitle: null,
  };
}

function httpsUrl(u) {
  if (typeof u !== "string") return null;
  try {
    const parsed = new URL(u.trim());
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch (e) {
    return null;
  }
}

// ev: { title, cover, date_start, latitude, longitude, venue, area }
export function publicCard(ev) {
  const title = clip(ev && ev.title, 100);
  if (!title) return genericCard();

  const cover = httpsUrl(ev.cover);
  const when = describeWhen(ev.date_start, ev.latitude, ev.longitude);
  const place = [clip(ev.venue, 60), clip(ev.area, 60)].filter(Boolean).join(", ");
  const line = when && place ? when + " at " + place : when || place;

  return {
    generic: false,
    title,
    description: line ? clip(line, 180) + ". On Pinfo." : "See the details on Pinfo.",
    image: cover || ICON_URL,
    imageWidth: cover ? null : ICON_SIZE,
    imageHeight: cover ? null : ICON_SIZE,
    twitterCard: cover ? "summary_large_image" : "summary",
    pageTitle: title + " - Pinfo",
  };
}

async function cardFromRow(env, row) {
  const loc = (row && row.locations) || {};
  return publicCard({
    title: row.title,
    cover: await smallerCover(env, row.cover_url_app || row.image_url || row.cover_url_original),
    date_start: row.date_start,
    latitude: loc.latitude,
    longitude: loc.longitude,
    venue: loc.title,
    area: null,
  });
}

// /event/<uuid> and /e/<code>: public only when the server says the link is
// "ok" for an anonymous visitor (the page asks the same question).
export async function cardForEventId(env, id) {
  if (!id || !UUID_RE.test(id)) return genericCard();
  const [status, row] = await Promise.all([
    supabaseRpc(env, "event_link_status", { p_event_id: id }),
    fetchEventById(env, id),
  ]);
  if (status !== "ok" || !row) return genericCard();
  return cardFromRow(env, row);
}

export async function cardForCode(env, code) {
  const id = await supabaseRpc(env, "resolve_event_code", { _code: code });
  return typeof id === "string" && id ? cardForEventId(env, id) : genericCard();
}

// /i/<token>: public only when get_invite_preview says is_private is false.
// A missing or null flag counts as private.
export async function cardForInvite(env, token) {
  const res = await supabaseRpc(env, "get_invite_preview", { _token: token });
  const p = Array.isArray(res) ? res[0] : res;
  if (!p || p.is_private !== false || p.status === "cancelled" || !p.title) return genericCard();

  // The event itself (public here) adds the venue and its position, which
  // the preview does not carry. Without it the preview's own fields are used.
  const row = p.event_id ? await fetchEventById(env, p.event_id) : null;
  const loc = (row && row.locations) || {};
  return publicCard({
    title: p.title,
    cover: await smallerCover(
      env,
      p.cover_url || p.image_url || (row && (row.cover_url_app || row.image_url || row.cover_url_original))
    ),
    date_start: p.date_start || (row && row.date_start),
    latitude: loc.latitude,
    longitude: loc.longitude,
    venue: loc.title,
    area: p.area,
  });
}

// ---- Rewriting the page -----------------------------------------------------
class SetContent {
  constructor(content) {
    this.content = content;
  }
  element(el) {
    el.setAttribute("content", this.content);
  }
}

class SetText {
  // Note: the field is NOT called "text" - HTMLRewriter treats an
  // ElementContentHandlers object's own "text" key as a text-node handler
  // slot, and throws if it exists but isn't a function.
  constructor(newText) {
    this.newText = newText;
  }
  element(el) {
    el.setInnerContent(this.newText);
  }
}

class SetSmartBanner {
  constructor(appArgumentUrl) {
    this.appArgumentUrl = appArgumentUrl;
  }
  element(el) {
    const base = (el.getAttribute("content") || "app-id=6463236759").split(",")[0];
    el.setAttribute("content", base + ", app-argument=" + this.appArgumentUrl);
  }
}

class AddImageSize {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }
  element(el) {
    el.after(
      '\n  <meta property="og:image:width" content="' + this.width + '" />' +
        '\n  <meta property="og:image:height" content="' + this.height + '" />',
      { html: true }
    );
  }
}

function rewriteTags(response, card, pageUrl) {
  let rewriter = new HTMLRewriter();
  if (card.pageTitle) rewriter = rewriter.on("title", new SetText(card.pageTitle));
  rewriter = rewriter
    .on("#og-url", new SetContent(pageUrl))
    .on("#og-title", new SetContent(card.title))
    .on("#og-description", new SetContent(card.description))
    .on("#og-image", new SetContent(card.image))
    .on('meta[name="twitter:card"]', new SetContent(card.twitterCard))
    .on("#twitter-title", new SetContent(card.title))
    .on("#twitter-description", new SetContent(card.description))
    .on("#twitter-image", new SetContent(card.image))
    .on("#smart-banner", new SetSmartBanner(pageUrl));
  if (card.imageWidth && card.imageHeight) {
    rewriter = rewriter.on("#og-image", new AddImageSize(card.imageWidth, card.imageHeight));
  }
  return rewriter.transform(response);
}

// The page that serves this path today. /e/<code> has one pre-rendered page
// of its own (the example event, e/srbqd2rd/index.html) with a card written
// by hand: when a file exists at the very path it is served exactly as it is.
// Every other path is served by the shared event page. The shared page is
// fetched at the clean URL "/event/", not "/event/index.html": Pages
// redirects .html-suffixed requests, and that redirect is not the page.
async function ownPage(env, requestUrl) {
  const own = await env.ASSETS.fetch(new Request(requestUrl.toString(), { method: "GET" }));
  return own.ok || [301, 302, 303, 307, 308].indexOf(own.status) !== -1 ? own : null;
}

function sharedPage(env, requestUrl) {
  return env.ASSETS.fetch(new Request(new URL("/event/", requestUrl.origin).toString(), { method: "GET" }));
}

// Entry point for the three functions. `resolve` returns the card for this
// request. `hasOwnPages` is true for /e/<code>. Any failure ends in the
// generic card with a 200, never an error page.
export async function handleEventRequest(context, resolve, hasOwnPages) {
  const { request, env, waitUntil } = context;

  // Crawlers and browsers only use GET/HEAD; anything else is passed straight
  // through to static asset handling.
  if (request.method !== "GET" && request.method !== "HEAD") {
    return env.ASSETS.fetch(request);
  }

  const requestUrl = new URL(request.url);

  if (hasOwnPages) {
    try {
      const own = await ownPage(env, requestUrl);
      if (own) return own;
    } catch (e) {
      /* fall through to the shared page */
    }
  }

  const cache = caches.default;
  const cacheKey = new Request(requestUrl.toString(), { method: "GET" });
  try {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  } catch (e) {
    /* no cache available: carry on */
  }

  let card;
  try {
    card = await resolve();
  } catch (e) {
    card = genericCard();
  }

  let page;
  try {
    page = await sharedPage(env, requestUrl);
  } catch (e) {
    return env.ASSETS.fetch(request);
  }
  if (!page.ok) return page;

  const body = rewriteTags(page, card, requestUrl.toString()).body;
  const response = new Response(body, { status: 200, headers: page.headers });
  response.headers.set("Content-Type", "text/html; charset=utf-8");
  response.headers.delete("Content-Length");
  response.headers.delete("ETag");
  // A resolved public card can be kept a little; the generic card is
  // re-checked sooner so an outage or a change is not remembered for long.
  response.headers.set("Cache-Control", card.generic ? "public, max-age=60" : "public, max-age=300");

  if (request.method === "GET") waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

// ---- One entry for every host --------------------------------------------------
// The same handlers run as Cloudflare Pages Functions (functions/*) and as one
// Worker with static assets (worker/index.js): both call this with the kind of
// link and the part of the path after /event/, /e/ or /i/.
const CODE_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/;
const NEW_TOKEN_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{10}$/;
const LEGACY_TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;

export function handleEventPath(context, kind, param) {
  const { env } = context;
  if (kind === "event") {
    return handleEventRequest(context, () => cardForEventId(env, param), false);
  }
  if (kind === "code") {
    return handleEventRequest(
      context,
      () => (CODE_RE.test(param) ? cardForCode(env, param) : genericCard()),
      true
    );
  }
  const valid = NEW_TOKEN_RE.test(param) || LEGACY_TOKEN_RE.test(param);
  return handleEventRequest(context, () => (valid ? cardForInvite(env, param) : genericCard()), false);
}
