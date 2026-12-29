// Owner session for the Coffee Bank. Web Crypto only, so it runs in Workers and Node.
const COOKIE = "__Host-coffee_session";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const MIN_PASSPHRASE_LENGTH = 12;
const MIN_SESSION_KEY_LENGTH = 20;
const MAX_PASSPHRASE_LENGTH = 1024;

export const MAX_ATTEMPTS = 5;
export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

const encoder = new TextEncoder();
const HMAC = { name: "HMAC", hash: "SHA-256" };

const importKey = (raw) => crypto.subtle.importKey("raw", raw, HMAC, false, ["sign", "verify"]);

const toBase64Url = (buffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function fromBase64Url(text) {
  try {
    return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}

export function isConfigured(env) {
  const longEnough = (secret, min) => typeof secret === "string" && secret.length >= min;
  return (
    longEnough(env.COFFEE_PASSPHRASE, MIN_PASSPHRASE_LENGTH) &&
    longEnough(env.COFFEE_SESSION_KEY, MIN_SESSION_KEY_LENGTH)
  );
}

const baseKey = (env) => importKey(encoder.encode(env.COFFEE_SESSION_KEY));

// Mixing the passphrase into the signing key means changing either secret ends every session.
async function sessionKey(env) {
  const mixed = await crypto.subtle.sign("HMAC", await baseKey(env), encoder.encode(`session:${env.COFFEE_PASSPHRASE}`));
  return importKey(mixed);
}

/** crypto.subtle.verify compares the digests in constant time, whatever the input length. */
export async function passphraseMatches(env, candidate) {
  if (typeof candidate !== "string" || candidate.length > MAX_PASSPHRASE_LENGTH) return false;
  const key = await baseKey(env);
  const expected = await crypto.subtle.sign("HMAC", key, encoder.encode(`login:${env.COFFEE_PASSPHRASE}`));
  return crypto.subtle.verify("HMAC", key, expected, encoder.encode(`login:${candidate}`));
}

const cookie = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

export async function createSessionCookie(env, now = Date.now()) {
  const expires = String(Math.floor(now / 1000) + SESSION_SECONDS);
  const signature = await crypto.subtle.sign("HMAC", await sessionKey(env), encoder.encode(expires));
  return cookie(`${expires}.${toBase64Url(signature)}`, SESSION_SECONDS);
}

export const clearSessionCookie = () => cookie("", 0);

export async function isOwner(request, env, now = Date.now()) {
  if (!isConfigured(env)) return false;
  const entry = (request.headers.get("Cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE}=`));
  const match = entry?.slice(COOKIE.length + 1).match(/^(\d{1,12})\.([\w-]{43})$/);
  if (!match) return false;
  const valid = await crypto.subtle.verify(
    "HMAC",
    await sessionKey(env),
    fromBase64Url(match[2]),
    encoder.encode(match[1])
  );
  return valid && Number(match[1]) * 1000 > now;
}

// One IPv6 customer usually controls a whole /64, so count that as one client.
function addressBucket(address) {
  if (!address.includes(":") || address.includes(".")) return address;
  const [head, tail] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

export async function clientId(request, env) {
  const address = addressBucket(request.headers.get("CF-Connecting-IP") ?? "unknown");
  return toBase64Url(await crypto.subtle.sign("HMAC", await baseKey(env), encoder.encode(`client:${address}`)));
}

/** Counts the attempt before the passphrase is checked, so parallel guesses can't slip past the limit. */
export async function takeAttempt(db, client, now = Date.now()) {
  await db.prepare("DELETE FROM coffee_login_attempts WHERE reset_at <= ?").bind(now).run();
  const row = await db
    .prepare(
      `INSERT INTO coffee_login_attempts (client, attempts, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (client) DO UPDATE SET attempts = attempts + 1
       RETURNING attempts, reset_at`
    )
    .bind(client, now + ATTEMPT_WINDOW_MS)
    .first();
  return { allowed: row.attempts <= MAX_ATTEMPTS, retryAfter: Math.max(1, Math.ceil((row.reset_at - now) / 1000)) };
}

export const clearAttempts = (db, client) =>
  db.prepare("DELETE FROM coffee_login_attempts WHERE client = ?").bind(client).run();
