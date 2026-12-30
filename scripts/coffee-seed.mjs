// Loads src/data/coffee/seed/*.json into D1 once: node scripts/coffee-seed.mjs --local | --remote
// A "seeded" marker makes later runs do nothing, so they can't undo edits or bring back deletions.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ASPECTS, check, isId, parseRating, settingParsers } from "../server/coffee/validate.js";

const target = process.argv[2];
if (!["--local", "--remote"].includes(target)) {
  console.error("Usage: node scripts/coffee-seed.mjs --local | --remote");
  process.exit(1);
}

const read = (name) => JSON.parse(readFileSync(new URL(`../src/data/coffee/seed/${name}.json`, import.meta.url), "utf8"));
const quote = (value) => (typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`);
const valid = (parser, input, label) => {
  const { value, error } = check(parser, input);
  if (error) throw new Error(`${label}: ${error}`);
  return value;
};

const once = "WHERE NOT EXISTS (SELECT 1 FROM coffee_meta WHERE key = 'seeded')";
const insert = (table, row) =>
  `INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(", ")}) SELECT ${Object.values(row).map(quote).join(", ")} ${once};`;

const ratings = read("ratings");
const settings = read("settings");
const statements = [];

for (const entry of ratings) {
  if (!isId(entry.id) || !Number.isSafeInteger(entry.at)) throw new Error(`Bad id or time in rating: ${entry.id}`);
  const { r, spot, ...fields } = valid(parseRating, entry, entry.id);
  const scores = Object.fromEntries(ASPECTS.map((aspect) => [aspect, r[aspect]]));
  statements.push(insert("coffee_ratings_v2", { id: entry.id, ...fields, ...scores, at: entry.at }));
}
for (const [key, parser] of Object.entries(settingParsers)) {
  statements.push(insert("coffee_settings", { key, value: JSON.stringify(valid(parser, settings[key], key)) }));
}
for (const id of Object.keys(settings.removed ?? {})) {
  if (!isId(id)) throw new Error(`Bad removed bean id: ${id}`);
  statements.push(insert("coffee_removed_beans", { id, removed_at: Date.now() }));
}
statements.push(insert("coffee_meta", { key: "seeded", value: new Date().toISOString() }));

const folder = mkdtempSync(join(tmpdir(), "coffee-seed-"));
const file = join(folder, "seed.sql");
writeFileSync(file, `${statements.join("\n")}\n`);
const result = spawnSync("npx", ["wrangler@4", "d1", "execute", "coffee-bank", target, "--yes", "--file", file], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  stdio: "inherit",
  shell: process.platform === "win32",
});
rmSync(folder, { recursive: true, force: true });
if (result.status === 0) console.log(`Seed finished (${ratings.length} ratings in the file; skipped if already seeded).`);
process.exit(result.status ?? 1);
