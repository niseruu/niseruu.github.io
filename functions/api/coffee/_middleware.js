import { isOwner } from "../../../server/coffee/auth.js";
import { json } from "../../../server/coffee/http.js";

const READ_METHODS = ["GET", "HEAD", "OPTIONS"];

/**
 * The single gate for /api/coffee/*. Anything that is not a read needs a valid owner
 * session, so a new write route is protected without having to remember to do it.
 */
export async function onRequest(context) {
  const { request, env, data } = context;
  const { origin, pathname } = new URL(request.url);
  const isLogin = pathname.replace(/\/$/, "") === "/api/coffee/login";

  data.owner = await isOwner(request, env);

  if (!READ_METHODS.includes(request.method)) {
    if (!data.owner && !isLogin) return json({ error: "Owner login required." }, 401);
    const from = request.headers.get("Origin");
    if (from && from !== origin) return json({ error: "Cross-site request refused." }, 403);
  }

  if (!env.COFFEE_DB) return json({ error: "The coffee database isn't configured." }, 503);

  try {
    return await context.next();
  } catch (error) {
    console.error("Coffee API error", error);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}
