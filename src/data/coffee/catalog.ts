// Build-time checks for the bean files. A bad file stops the build with a message that names it.
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Bean } from "../../scripts/coffee/types";
import { SHOW_ROASTER_PHOTOS } from "./config";

export const PHOTO_FOLDER = resolve("src/assets/coffee");

const files = import.meta.glob<Bean[]>("./beans/*.json", { eager: true, import: "default" });
const seen = new Set<string>();

for (const [file, beans] of Object.entries(files)) {
  if (!Array.isArray(beans)) throw new Error(`${file} must hold a list of beans.`);
  for (const bean of beans) {
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(bean.id ?? "")) throw new Error(`${file}: invalid bean id "${bean.id}".`);
    if (!bean.name || !bean.roaster) throw new Error(`${file}: "${bean.id}" needs a name and a roaster.`);
    if (seen.has(bean.id)) throw new Error(`${file}: the id "${bean.id}" is used twice.`);
    seen.add(bean.id);
  }
}

export const beans = Object.values(files).flat();

/** File names of the photos that may be published. Always empty while the flag is off. */
export const publishedPhotos = SHOW_ROASTER_PHOTOS
  ? readdirSync(PHOTO_FOLDER).filter((name) => /^[\w-]+\.webp$/.test(name))
  : [];
