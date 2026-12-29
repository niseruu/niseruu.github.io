import { json, readJsonObject } from "../../../../server/coffee/http.js";
import { saveRating } from "../../../../server/coffee/store.js";
import { check, parseRating } from "../../../../server/coffee/validate.js";

export async function onRequestPost({ request, env }) {
  const body = await readJsonObject(request);
  if (!body) return json({ error: "Invalid request body." }, 400);
  const { value, error } = check(parseRating, body);
  if (error) return json({ error }, 400);
  return json({ rating: await saveRating(env.COFFEE_DB, crypto.randomUUID(), value, Date.now()) }, 201);
}
