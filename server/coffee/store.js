import { ASPECTS } from "./validate.js";

const TEXT = ["bean", "name", "roaster", "process", "notes", "bag", "recipe", "price", "paid", "grams", "date", "how", "served", "again"];
const COLUMNS = ["id", ...TEXT, "mine", ...ASPECTS, "map_x", "map_y", "at"];

const toRating = (row) => ({
  id: row.id,
  ...Object.fromEntries(TEXT.map((column) => [column, row[column]])),
  at: row.at,
  mine: row.mine,
  spot: row.map_x === null || row.map_y === null ? null : [row.map_x, row.map_y],
  r: Object.fromEntries(ASPECTS.map((aspect) => [aspect, row[aspect]])),
});

/** ratings[], settings { match, recipes } and removed { id: 1 }. An older "weights" setting may still be there, unused. */
export async function readState(db) {
  const [ratings, settings, removed] = await db.batch([
    db.prepare("SELECT * FROM coffee_ratings_v2 ORDER BY id"),
    db.prepare("SELECT key, value FROM coffee_settings"),
    db.prepare("SELECT id FROM coffee_removed_beans ORDER BY id"),
  ]);
  return {
    ratings: ratings.results.map(toRating),
    settings: Object.fromEntries(settings.results.map((row) => [row.key, JSON.parse(row.value)])),
    removed: Object.fromEntries(removed.results.map((row) => [row.id, 1])),
  };
}

/** Inserts or replaces a rating. An existing entry keeps the time it was first logged. */
export async function saveRating(db, id, rating, at) {
  const values = [id, ...TEXT.map((column) => rating[column]), rating.mine, ...ASPECTS.map((aspect) => rating.r[aspect]), ...(rating.spot ?? [null, null]), at];
  const updates = [...TEXT, "mine", ...ASPECTS, "map_x", "map_y"].map((column) => `${column} = excluded.${column}`).join(", ");
  const row = await db
    .prepare(
      `INSERT INTO coffee_ratings_v2 (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map(() => "?").join(", ")})
       ON CONFLICT (id) DO UPDATE SET ${updates}
       RETURNING *`
    )
    .bind(...values)
    .first();
  return toRating(row);
}

export async function deleteRating(db, id) {
  const { meta } = await db.prepare("DELETE FROM coffee_ratings_v2 WHERE id = ?").bind(id).run();
  return meta.changes > 0;
}

export const saveSetting = (db, key, value) =>
  db
    .prepare("INSERT INTO coffee_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(key, JSON.stringify(value))
    .run();

export const removeBean = (db, id) =>
  db.prepare("INSERT OR IGNORE INTO coffee_removed_beans (id, removed_at) VALUES (?, ?)").bind(id, Date.now()).run();

export const restoreBean = (db, id) => db.prepare("DELETE FROM coffee_removed_beans WHERE id = ?").bind(id).run();
