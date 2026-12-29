import { json } from "../../../server/coffee/http.js";
import { readState } from "../../../server/coffee/store.js";

export async function onRequestGet({ env, data }) {
  return json({ ...(await readState(env.COFFEE_DB)), owner: data.owner });
}
