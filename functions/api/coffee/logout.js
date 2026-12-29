import { clearSessionCookie } from "../../../server/coffee/auth.js";
import { json } from "../../../server/coffee/http.js";

export const onRequestPost = () => json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
