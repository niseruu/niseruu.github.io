import { json, readJsonObject } from "../../../../server/coffee/http.js";
import { saveSetting } from "../../../../server/coffee/store.js";
import { check, settingParsers } from "../../../../server/coffee/validate.js";

export async function onRequestPut({ request, env, params }) {
  if (!Object.hasOwn(settingParsers, params.key)) return json({ error: "Unknown setting." }, 404);
  const body = await readJsonObject(request);
  if (!body) return json({ error: "Invalid request body." }, 400);
  const { value, error } = check(settingParsers[params.key], body);
  if (error) return json({ error }, 400);
  await saveSetting(env.COFFEE_DB, params.key, value);
  return json({ value });
}
