import { json, readJsonObject } from "../../../../server/coffee/http.js";
import { deleteRating, saveRating } from "../../../../server/coffee/store.js";
import { check, isId, parseRating } from "../../../../server/coffee/validate.js";

/** Replaces a rating, or puts a just-deleted one back under its old id (the Undo button). */
export async function onRequestPut({ request, env, params }) {
  if (!isId(params.id)) return json({ error: "Invalid rating id." }, 400);
  const body = await readJsonObject(request);
  if (!body) return json({ error: "Invalid request body." }, 400);
  const { value, error } = check(parseRating, body);
  if (error) return json({ error }, 400);
  const at = Number.isSafeInteger(body.at) && body.at > 0 ? body.at : Date.now();
  return json({ rating: await saveRating(env.COFFEE_DB, params.id, value, at) });
}

export async function onRequestDelete({ env, params }) {
  if (!isId(params.id)) return json({ error: "Invalid rating id." }, 400);
  return (await deleteRating(env.COFFEE_DB, params.id))
    ? json({ ok: true })
    : json({ error: "That rating no longer exists." }, 404);
}
