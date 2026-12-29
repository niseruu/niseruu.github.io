import { json } from "../../../../server/coffee/http.js";
import { removeBean, restoreBean } from "../../../../server/coffee/store.js";
import { isId } from "../../../../server/coffee/validate.js";

/** Beans live in the repository, so removing one only hides it. PUT brings it back. */
export async function onRequestDelete({ env, params }) {
  if (!isId(params.id)) return json({ error: "Invalid bean id." }, 400);
  await removeBean(env.COFFEE_DB, params.id);
  return json({ ok: true });
}

export async function onRequestPut({ env, params }) {
  if (!isId(params.id)) return json({ error: "Invalid bean id." }, 400);
  await restoreBean(env.COFFEE_DB, params.id);
  return json({ ok: true });
}
