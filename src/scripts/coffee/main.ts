import { CoffeeView } from "./view";
import { DEFAULT_MATCH, DEFAULT_WEIGHTS } from "./match";
import type { Bean } from "./types";

const files = import.meta.glob<Bean[]>("../../data/coffee/beans/*.json", { eager: true, import: "default" });
const catalog = Object.values(files).flat();

async function start() {
  const root = document.querySelector<HTMLElement>("[data-coffee]");
  if (!root || root.dataset.ready) return;
  root.dataset.ready = "true";

  const view = new CoffeeView(root, catalog, JSON.parse(root.dataset.photos ?? "[]"));
  let owner = false;
  try {
    const response = await fetch("/api/coffee", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    view.state = {
      ratings: data.ratings,
      weights: { ...DEFAULT_WEIGHTS, ...data.settings.weights },
      match: { ...DEFAULT_MATCH, ...data.settings.match },
      removed: data.removed,
    };
    view.online = true;
    owner = data.owner === true;
  } catch {
    // The beans are part of the page, so they still show without the API.
  }
  if (owner) (await import("./owner")).enableOwner(view);
  view.draw();
}

document.addEventListener("astro:page-load", start);
