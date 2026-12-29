import { json } from "../../../server/coffee/http.js";
import { readState } from "../../../server/coffee/store.js";

export async function onRequestGet({ env, data }) {
  if (!data.owner) return json({ error: "Owner login required." }, 401);
  const exportedAt = new Date().toISOString();
  return json({ exportedAt, ...(await readState(env.COFFEE_DB)) }, 200, {
    "Content-Disposition": `attachment; filename="coffee-bank-${exportedAt.slice(0, 10)}.json"`,
  });
}
