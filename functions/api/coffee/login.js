import {
  clearAttempts,
  clientId,
  createSessionCookie,
  isConfigured,
  passphraseMatches,
  takeAttempt,
} from "../../../server/coffee/auth.js";
import { json, readJsonObject } from "../../../server/coffee/http.js";

export async function onRequestPost({ request, env }) {
  if (!isConfigured(env)) return json({ error: "Login isn't configured yet." }, 503);

  const client = await clientId(request, env);
  const attempt = await takeAttempt(env.COFFEE_DB, client);
  if (!attempt.allowed) {
    return json({ error: "Too many attempts. Try again later." }, 429, { "Retry-After": String(attempt.retryAfter) });
  }

  const body = await readJsonObject(request);
  if (!(await passphraseMatches(env, body?.passphrase))) return json({ error: "That passphrase is not right." }, 401);

  await clearAttempts(env.COFFEE_DB, client);
  return json({ ok: true }, 200, { "Set-Cookie": await createSessionCookie(env) });
}
