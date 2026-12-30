import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { onRequest as gate } from "../functions/api/coffee/_middleware.js";
import * as state from "../functions/api/coffee/index.js";
import * as login from "../functions/api/coffee/login.js";
import * as logout from "../functions/api/coffee/logout.js";
import * as exporter from "../functions/api/coffee/export.js";
import * as ratings from "../functions/api/coffee/ratings/index.js";
import * as rating from "../functions/api/coffee/ratings/[id].js";
import * as settings from "../functions/api/coffee/settings/[key].js";
import * as beanRoute from "../functions/api/coffee/beans/[id].js";
import { createSessionCookie } from "../server/coffee/auth.js";
import { ASPECTS, confidenceOf, favouriteNotes, flavoursOf, guess, learn, notesAlike, quality, score } from "../src/scripts/coffee/match.ts";
import { place, spread } from "../src/scripts/coffee/map.ts";

const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const beans = readdirSync(new URL("../src/data/coffee/beans/", import.meta.url))
  .filter((name) => name.endsWith(".json"))
  .flatMap((name) => JSON.parse(file(`src/data/coffee/beans/${name}`)));
const seedRatings = JSON.parse(file("src/data/coffee/seed/ratings.json"));
const seedSettings = JSON.parse(file("src/data/coffee/seed/settings.json"));

// Just enough of the D1 API, on top of the real migration.
function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync(new URL("../migrations/", import.meta.url)).sort()) sqlite.exec(file(`migrations/${name}`));
  const prepare = (sql, values = []) => ({
    bind: (...next) => prepare(sql, next),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
  });
  return { prepare, batch: (statements) => Promise.all(statements.map((statement) => statement.all())) };
}

const makeEnv = () => ({
  COFFEE_DB: database(),
  COFFEE_PASSPHRASE: "a long test passphrase, not a real one",
  COFFEE_SESSION_KEY: "a test signing key, not a real one either",
});

const routes = { "": state, "/login": login, "/logout": logout, "/export": exporter, "/ratings": ratings };
async function call(env, method, path, { body, cookie, headers = {} } = {}) {
  const [, group, param] = path.match(/^\/(ratings|settings|beans)\/(.+)$/) ?? [];
  const handlers = group ? { ratings: rating, settings, beans: beanRoute }[group] : routes[path];
  const request = new Request(`https://example.test/api/coffee${path}`, {
    method,
    headers: { ...(cookie && { Cookie: cookie }), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const context = { request, env, data: {}, params: { id: param, key: param } };
  const name = `onRequest${method[0]}${method.slice(1).toLowerCase()}`;
  context.next = async () => handlers?.[name]?.(context) ?? new Response(null, { status: 405 });
  return gate(context);
}
const session = async (env, now) => (await createSessionCookie(env, now)).split(";")[0];
const cup = { name: "Test", r: { aroma: 4, flavor: 4, finish: 4, acid: 4, sweet: 4, body: 4, fruit: 0, clean: 0 } };

const WRITES = [
  ["POST", "/ratings"], ["PUT", "/ratings/x"], ["DELETE", "/ratings/x"],
  ["PUT", "/settings/match"], ["PUT", "/settings/recipes"],
  ["PUT", "/beans/x"], ["DELETE", "/beans/x"],
  ["POST", "/logout"], ["PATCH", "/ratings/x"], ["POST", "/anything-new"],
];

test("every write without a valid owner session returns 401", async () => {
  const env = makeEnv();
  const good = await session(env);
  const cookies = {
    none: undefined,
    garbage: "__Host-coffee_session=garbage",
    tampered: good.replace(/=\d/, "=9"),
    expired: await session(env, Date.now() - 8 * 24 * 60 * 60 * 1000),
    "other key": await session({ ...env, COFFEE_SESSION_KEY: "a completely different signing key" }),
    "old passphrase": await session({ ...env, COFFEE_PASSPHRASE: "the passphrase before it was changed" }),
  };
  for (const [label, cookie] of Object.entries(cookies)) {
    for (const [method, path] of WRITES) {
      const response = await call(env, method, path, { body: cup, cookie });
      assert.equal(response.status, 401, `${method} ${path} with cookie: ${label}`);
    }
    assert.equal((await call(env, "GET", "/export", { cookie })).status, 401);
  }
  const current = await (await call(env, "GET", "")).json();
  assert.deepEqual(current, { ratings: [], settings: {}, removed: {}, owner: false });
});

test("without secrets nobody is the owner and login is off", async () => {
  const env = makeEnv();
  const cookie = await session(env);
  const bare = { COFFEE_DB: env.COFFEE_DB };
  assert.equal((await call(bare, "POST", "/ratings", { body: cup, cookie })).status, 401);
  assert.equal((await call(bare, "POST", "/login", { body: { passphrase: "undefined" } })).status, 503);
});

test("login needs a passphrase of 12 characters and a session key of 20", async () => {
  const status = async (passphrase, key) => {
    const env = { ...makeEnv(), COFFEE_PASSPHRASE: passphrase, COFFEE_SESSION_KEY: key };
    return (await call(env, "POST", "/login", { body: { passphrase } })).status;
  };
  assert.equal(await status("p".repeat(12), "k".repeat(20)), 200);
  assert.equal(await status("p".repeat(11), "k".repeat(20)), 503);
  assert.equal(await status("p".repeat(12), "k".repeat(19)), 503);
});

test("login sets a locked-down cookie and limits failed attempts per client", async () => {
  const env = makeEnv();
  const from = (address) => ({ "CF-Connecting-IP": address });
  const ok = await call(env, "POST", "/login", { body: { passphrase: env.COFFEE_PASSPHRASE }, headers: from("1.1.1.1") });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get("Set-Cookie");
  for (const flag of ["HttpOnly", "Secure", "SameSite=Strict", "Max-Age=604800"]) assert.match(cookie, new RegExp(flag));
  assert.equal((await call(env, "POST", "/ratings", { body: cup, cookie: cookie.split(";")[0] })).status, 201);

  for (let i = 0; i < 5; i++) {
    const address = `2001:db8:1:2::${i + 1}`;
    assert.equal((await call(env, "POST", "/login", { body: { passphrase: "no" }, headers: from(address) })).status, 401);
  }
  const right = { passphrase: env.COFFEE_PASSPHRASE };
  const blocked = await call(env, "POST", "/login", { body: right, headers: from("2001:db8:1:2:ffff::9") });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("Retry-After")) > 0);
  assert.equal((await call(env, "POST", "/login", { body: right, headers: from("2001:db8:1:3::1") })).status, 200);
});

test("the owner can add, edit, delete and restore; the server works out the price", async () => {
  const env = makeEnv();
  const cookie = await session(env);
  const added = await (await call(env, "POST", "/ratings", { cookie, body: { ...cup, paid: "159.000", grams: "200", price: "1" } })).json();
  assert.equal(added.rating.price, "79500");
  const path = `/ratings/${added.rating.id}`;
  const edited = await (await call(env, "PUT", path, { cookie, body: { ...cup, name: "Renamed", at: 5 } })).json();
  assert.equal(edited.rating.name, "Renamed");
  assert.equal(edited.rating.at, added.rating.at);
  assert.equal((await call(env, "DELETE", path, { cookie })).status, 200);
  assert.equal((await call(env, "DELETE", path, { cookie })).status, 404);
  const restored = await (await call(env, "PUT", path, { cookie, body: added.rating })).json();
  assert.deepEqual(restored.rating, added.rating);

  await call(env, "DELETE", "/beans/nir-lunamova", { cookie });
  assert.deepEqual((await (await call(env, "GET", "")).json()).removed, { "nir-lunamova": 1 });
  await call(env, "PUT", "/beans/nir-lunamova", { cookie });
  assert.deepEqual((await (await call(env, "GET", "")).json()).removed, {});
});

test("scores keep 2 decimals, and only my score can go past 5", async () => {
  const env = makeEnv();
  const cookie = await session(env);
  const save = (r, mine) => call(env, "POST", "/ratings", { cookie, body: { ...cup, mine, r: { ...cup.r, ...r } } });
  const r = { aroma: 1, flavor: 4.25, finish: 3.2, acid: 2, sweet: 5, body: 3.99, fruit: 2, clean: 1 };
  const { rating: saved } = await (await save(r, 5.99)).json();
  assert.deepEqual([saved.r, saved.mine], [r, 5.99]);
  const [stored] = (await (await call(env, "GET", "")).json()).ratings;
  assert.deepEqual([stored.r, stored.mine], [r, 5.99]);
  assert.equal((await (await save({})).json()).rating.mine, 0, "my score can be added later");
  assert.equal((await (await save(Object.fromEntries(ASPECTS.map(([id]) => [id, 0])), 4.2)).json()).rating.mine, 4.2, "the aspects can be skipped");
  for (const bad of [6, 0.5, 4.255, "4", -1, true]) assert.equal((await save({}, bad)).status, 400, `my score ${bad}`);
  for (const bad of [{ sweet: 5.01 }, { sweet: 0.5 }, { sweet: 4.255 }, { body: 5.5 }, { clean: 6 }, { sweet: "4" }, { sweet: -1 }, { sweet: null, fruit: true }]) {
    assert.equal((await save(bad)).status, 400, JSON.stringify(bad));
  }
});

test("the decimals migration copies every rating and leaves the old table alone", () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(file("migrations/0001_coffee_bank.sql"));
  sqlite.exec("INSERT INTO coffee_ratings (id, name, sweet, clean, at) VALUES ('a', 'A', 4, 5, 1), ('b', 'B', 0, 1, 2)");
  const before = sqlite.prepare("SELECT * FROM coffee_ratings").all();
  sqlite.exec(file("migrations/0002_decimal_ratings.sql"));
  assert.deepEqual(sqlite.prepare("SELECT * FROM coffee_ratings_v2").all(), before);
  assert.deepEqual(sqlite.prepare("SELECT * FROM coffee_ratings").all(), before);
});

test("a place on the map is saved, changed and cleared", async () => {
  const env = makeEnv();
  const cookie = await session(env);
  const { rating: saved } = await (await call(env, "POST", "/ratings", { cookie, body: { ...cup, spot: [0.455, -1] } })).json();
  assert.deepEqual(saved.spot, [0.46, -1]);
  const put = async (spot) => (await (await call(env, "PUT", `/ratings/${saved.id}`, { cookie, body: { ...cup, spot } })).json()).rating.spot;
  assert.deepEqual(await put([0, 0]), [0, 0], "the middle is a place too");
  assert.equal(await put(null), null);
  for (const spot of [[2, 0], [0], "0,0", [0, "1"], [0, null], [NaN, 0]]) {
    assert.equal((await call(env, "POST", "/ratings", { cookie, body: { ...cup, spot } })).status, 400, JSON.stringify(spot));
  }
});

test("saved recipes are cleaned, limited and read back", async () => {
  const env = makeEnv();
  const cookie = await session(env);
  const save = (list) => call(env, "PUT", "/settings/recipes", { cookie, body: { list } });
  assert.deepEqual((await (await save([" 20 g, 93°C ", "20 g, 93°C", "", "V60 <b>"])).json()).value.list, ["20 g, 93°C", "V60 <b>"]);
  assert.deepEqual((await (await call(env, "GET", "")).json()).settings.recipes.list, ["20 g, 93°C", "V60 <b>"]);
  for (const bad of [undefined, "x", [5], ["x".repeat(201)], Array.from({ length: 31 }, (_, i) => `r${i}`)]) {
    assert.equal((await save(bad)).status, 400);
  }
  assert.equal((await save([])).status, 200);
});

test("the quality migration keeps every rating as it was", () => {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of ["0001_coffee_bank", "0002_decimal_ratings", "0003_my_score"]) sqlite.exec(file(`migrations/${name}.sql`));
  sqlite.exec("INSERT INTO coffee_ratings_v2 (id, name, sweet, clean, mine, at) VALUES ('a', 'A', 4, 5, 5.5, 1), ('b', 'B', 0, 1.25, 0, 2)");
  const before = sqlite.prepare("SELECT * FROM coffee_ratings_v2").all();
  sqlite.exec(file("migrations/0004_quality_scores.sql"));
  const added = { flavor: 0, finish: 0, body: 0, map_x: null, map_y: null };
  assert.deepEqual(sqlite.prepare("SELECT * FROM coffee_ratings_v2").all().map((row) => ({ ...row })), before.map((row) => ({ ...row, ...added })));
});

test("invalid writes are refused, and cross-site ones too", async () => {
  const env = makeEnv();
  const cookie = await session(env);
  const bad = [
    "not json", "[]", "null", { ...cup, name: " " }, { ...cup, name: "x".repeat(121) }, { ...cup, name: 5 },
    { ...cup, r: { sweet: 6 } }, { ...cup, r: { sweet: 2.555 } }, { ...cup, r: { sweet: "4" } },
    { ...cup, how: "Boiled" }, { ...cup, date: "2026-02-30" }, { ...cup, bean: "../x" }, { ...cup, notes: "x".repeat(20000) },
  ];
  for (const body of bad) assert.equal((await call(env, "POST", "/ratings", { cookie, body })).status, 400, JSON.stringify(body).slice(0, 60));
  assert.equal((await call(env, "PUT", "/settings/weights", { cookie, body: {} })).status, 404, "the weights are learned now");
  assert.equal((await call(env, "PUT", "/settings/match", { cookie, body: { ...seedSettings.match, notes: 9 } })).status, 400);
  assert.equal((await call(env, "PUT", "/settings/constructor", { cookie, body: {} })).status, 404);
  assert.equal((await call(env, "PUT", "/settings/match", { cookie, body: seedSettings.match })).status, 200);
  assert.equal((await call(env, "POST", "/ratings", { cookie, body: cup, headers: { Origin: "https://evil.test" } })).status, 403);
});

test("the migrated data gives the expected scores", () => {
  assert.equal(beans.length, 97);
  assert.equal(new Set(beans.map((bean) => bean.id)).size, 97);
  const scores = Object.fromEntries(seedRatings.map((entry) => [entry.bean, quality(entry).toFixed(1)]));
  assert.deepEqual(scores, { "gayo-apple-cider": "4.2", "nir-lunamova": "3.6", "koke-shalaye": "3.0", "nir-peach-infused": "2.8" });
});

const flat = (value) => Object.fromEntries(ASPECTS.map(([id]) => [id, value]));

test("predictions come only from ratings of similar coffees", () => {
  const { match } = seedSettings;
  const bean = (id, notes) => ({ id, name: id, roaster: "x", process: "Washed", masl: "1500", region: "Aceh", notes });
  const catalog = [bean("berry", "Strawberry, Raspberry"), bean("choco", "Dark Chocolate, Cocoa Nibs"), bean("new-berry", "Blackberry, Blueberries"), bean("new-choco", "Milk Chocolate, Cacao")];
  const rated = (id, value) => ({ bean: id, name: id, r: flat(value) });
  const predict = (id, berry, choco) => guess(catalog.find((item) => item.id === id), learn([rated("berry", berry), rated("choco", choco)], catalog, match));

  assert.ok(predict("new-berry", 5, 1).v > predict("new-choco", 5, 1).v + 0.3);
  assert.ok(predict("new-choco", 1, 5).v > predict("new-berry", 1, 5).v + 0.3, "liking chocolate is learned from ratings alone");
  assert.equal(predict("new-berry", 5, 1).top.id, "berry");
  const strong = (id, mine) => ({ ...rated(id, 5), mine });
  const model2 = learn([strong("berry", 1.5), strong("choco", 4.5)], catalog, match);
  assert.ok(guess(catalog[2], model2).v < guess(catalog[3], model2).v - 0.3, "my score decides, not strong aspects");
  // Settings saved before dislikes were removed must not change anything.
  const model = learn(seedRatings, beans, match);
  const old = learn(seedRatings, beans, { ...match, dislikes: { tea: 5 } });
  for (const item of beans) assert.deepEqual(guess(item, old), guess(item, model));
  assert.equal(guess(beans[0], learn([], beans, match)), null);
  const off = learn(seedRatings, beans, { notes: 0, process: 0, masl: 0, origin: 0, roaster: 0 });
  assert.ok(Math.abs(guess(beans[0], off).v - guess(beans[50], off).v) < 1e-9, "with everything at ×0 every bean gets the average");
});

test("the ratings decide what matters, and the prediction improves", () => {
  const { match } = seedSettings;
  const taste = (item) => (/anaerob|macerat|nitro/i.test(item.process ?? "") ? 4.6 : 2.8);
  const rows = beans.filter((_, i) => i % 5 < 3).map((item) => ({ bean: item.id, name: item.name, r: flat(taste(item)) }));
  const model = learn(rows, beans, match);
  assert.ok(rows.length >= 50 && model.share.process > 0.6, `process share ${model.share.process}`);
  const rest = beans.filter((_, i) => i % 5 >= 3);
  const miss = (value) => rest.reduce((sum, item) => sum + Math.abs(value(item) - taste(item)), 0) / rest.length;
  const average = rows.reduce((sum, row) => sum + row.r.sweet, 0) / rows.length;
  assert.ok(miss((item) => guess(item, model).v) < miss(() => average) * 0.75);
});

test("confidence drops when similar coffees disagree, and needs enough ratings", () => {
  const { match } = seedSettings;
  const rows = (spread) => beans.slice(0, 60).map((item, i) => ({ bean: item.id, name: item.name, r: flat(i % 2 ? 3.6 + spread : 3.6 - spread) }));
  const sure = guess(beans[80], learn(rows(0.1), beans, match));
  const mixed = guess(beans[80], learn(rows(1.2), beans, match));
  assert.equal(sure.confidence, "High");
  assert.equal(mixed.confidence, "Low");
  assert.ok(mixed.miss > sure.miss);
  assert.deepEqual([[0.3, 19], [0.3, 20], [0.3, 40], [0.45, 40], [0.6, 90]].map(([miss, rated]) => confidenceOf(miss, rated)), ["Low", "Medium", "High", "Medium", "Low"]);
});

test("favourite notes come from the coffees I scored high", () => {
  const { match } = seedSettings;
  const cups = [["Strawberry, Sugarcane", 4.5], ["STRAWBERRY, Apple", 4.4], ["Nectarine, Peach", 4.2], ["Jasmine, Sugarcane", 2.5], ["Cocoa Nibs", 2.8]];
  const rows = cups.map(([bag, value], i) => ({ bean: "", name: `cup ${i}`, bag, r: flat(value) }));
  const notes = (list) => favouriteNotes(learn(list, [], match));
  const picked = notes(rows);
  assert.equal(picked[0], "Strawberry");
  assert.ok(picked.includes("Apple") && picked.length <= 4);
  assert.ok(!picked.some((note) => ["Jasmine", "Cocoa Nibs", "Sugarcane"].includes(note)), String(picked));
  const pair = (bag) => notes([["x", bag, 4.5], ["y", "Cocoa Nibs", 2.5]].map(([name, text, value]) => ({ bean: "", name, bag: text, r: flat(value) })));
  assert.deepEqual([pair("Apple, Jasmine")[0], pair("Jasmine, Apple")[0]], ["Apple", "Jasmine"], "the first note wins a tie");
  assert.deepEqual(notes([]), []);
  assert.deepEqual(notes(rows.slice(0, 1)), [], "one coffee is no preference yet");
  const flipped = notes(rows.map((row, i) => ({ ...row, r: flat(i > 2 ? 4.5 : 2.5) })));
  assert.ok(flipped.includes("Jasmine") && !flipped.includes("Strawberry"), "changes with the ratings");
});

test("every bean note has a flavour, and similar flavours score higher", () => {
  const { index, rows } = JSON.parse(file("src/data/coffee/note-similarity.json"));
  assert.deepEqual(Object.keys(index), Object.keys(JSON.parse(file("src/data/coffee/notes.json"))), "run npm run coffee:notes");
  const unknown = beans.flatMap((item) => (item.notes ?? "").split(",")).map((note) => note.trim().toLowerCase()).filter((note) => note && !(note in index));
  assert.deepEqual([...new Set(unknown)], [], "add these to notes.json, then run npm run coffee:notes");
  rows.forEach((row, i) => (assert.equal(row.length, rows.length), assert.equal(row[i], 100)));

  const alike = (a, b) => notesAlike(flavoursOf(a), flavoursOf(b));
  for (const [note, near, far] of [
    ["raspberry", "cherry", "cocoa nibs"], ["dark chocolate", "caramel", "jasmine"], ["orange", "tangerine", "orange blossom"],
    ["black tea", "earl grey", "blackcurrant"], ["pineapple", "mango", "apple"], ["prune", "raisin", "green apple"],
  ]) assert.ok(alike(note, near) > alike(note, far), `${note} is closer to ${near} than to ${far}`);
  assert.equal(alike("Passionfruit", "Passion Fruit"), 1);
  assert.ok(alike("Apple, Jasmine, Cocoa Nibs", "Apple") > alike("Cocoa Nibs, Jasmine, Apple", "Apple"), "the first note counts most");
  assert.ok(alike("Cocoa Nibs, Jasmine, Apple", "Apple") > alike("Cocoa Nibs, Jasmine", "Apple"), "the last note still counts");
  assert.deepEqual(flavoursOf("Strawberry  Jam, qwerty"), flavoursOf("strawberry"));
  assert.equal(alike("qwerty", "strawberry"), null);
});

test("quality is the plain average, and old ratings keep theirs", () => {
  assert.deepEqual(ASPECTS.map(([, label]) => label), ["Aroma", "Flavour", "Aftertaste", "Acidity", "Sweetness", "Mouthfeel"]);
  const first = { aroma: 2, flavor: 0, finish: 0, acid: 5, sweet: 4, body: 0, fruit: 5, clean: 5 };
  assert.equal(quality({ r: first }), 4.2, "the first form: the average of its five");
  assert.equal(quality({ r: { ...first, flavor: 4 } }), 4.2, "until all six are scored");
  assert.equal(quality({ r: { ...first, flavor: 4, finish: 3, body: 3 } }), 3.5, "then only the six count");
  assert.equal(quality({ r: { ...flat(4), body: 0 } }), null);
});

test("predictions learn from my score, and from quality only until there is one", () => {
  const good = { r: flat(4.5) };
  assert.equal(score({ ...good, mine: 1.25 }), 1.25);
  assert.equal(score({ ...good, mine: 0 }), 4.5);
  assert.equal(score({ r: flat(0), mine: 0 }), null);
  const rows = beans.slice(0, 10).map((item, i) => ({ bean: item.id, name: item.name, mine: i % 2 ? 4.5 : 2, r: flat(i ? 3 : 0) }));
  const answers = (list) => beans.map((item) => guess(item, learn(list, beans, seedSettings.match)).v);
  assert.equal(learn(rows, beans, seedSettings.match).rated.length, 10, "a coffee with only my score counts");
  assert.deepEqual(answers(rows.map((row) => ({ ...row, r: flat(5) }))).slice(0, 5), answers(rows).slice(0, 5), "quality changes nothing");
});

test("the map guess says what leads and how intense it is", () => {
  const at = (id) => place(beans.find((item) => item.id === id));
  // Space Roastery's own map puts both of these on the sweet side.
  assert.ok(at("gayo-apple-cider")[0] > 0 && at("sp-gelcha-kindu")[0] > 0);
  assert.ok(at("sp-kintamani-orange")[0] < -0.4, "orange, pomelo and lemon: acidity leads");
  const intensity = (notes, process) => place({ notes, process })[1];
  assert.ok(intensity("Winey, Dark Chocolate", "Anaerobic natural") > 0.4);
  assert.ok(intensity("Jasmine, Black Tea", "Washed") < -0.4);
  assert.ok(intensity("Apple, Peach", "Anaerobic natural") > intensity("Apple, Peach", "Washed"), "fermented is more intense");
  assert.equal(intensity("Apple", "Natural"), intensity("Apple, Peach, Cherry, Orange", "Natural"), "more notes on the bag change nothing");
  for (const item of [...beans, {}, { notes: "qwerty" }]) assert.ok(place(item).every((value) => Math.abs(value) <= 0.9), item.id);
});

test("coffees on the map never overlap or leave it", () => {
  const crowd = Array.from({ length: 12 }, (_, i) => [60 + (i % 3), 40 + (i % 2)]);
  const [width, height] = [18, 20];
  const places = spread([...crowd, [100, 0]], width, height);
  places.forEach(([x, y], i) => {
    assert.ok(x >= width / 2 && x <= 100 - width / 2 && y >= height / 2 && y <= 100 - height / 2, `${x}, ${y}`);
    for (const [x2, y2] of places.slice(0, i)) assert.ok(Math.abs(x - x2) >= width || Math.abs(y - y2) >= height, `${i} overlaps`);
  });
  assert.deepEqual(spread([[30, 30], [70, 70]], width, height), [[30, 30], [70, 70]], "coffees with room stay put");
  const [, moved] = spread([[56, 30], [54, 30]], width, height);
  assert.ok(moved[0] > 50 && moved[1] < 50, "a nudged coffee stays on its own side");
});

test("roaster photos stay unpublished while the flag is off", { skip: !existsSync(new URL("../dist/", import.meta.url)) && "no build" }, () => {
  if (!/SHOW_ROASTER_PHOTOS: boolean = false/.test(file("src/data/coffee/config.ts"))) return;
  assert.equal(existsSync(new URL("../dist/tools/coffee/img", import.meta.url)), false);
});

test("every bean photo is published while the flag is on", { skip: !existsSync(new URL("../dist/", import.meta.url)) && "no build" }, () => {
  if (!/SHOW_ROASTER_PHOTOS: boolean = true/.test(file("src/data/coffee/config.ts"))) return;
  const missing = beans.filter(({ img }) => img && !existsSync(new URL(`../dist/tools/coffee/img/${img}`, import.meta.url)));
  assert.deepEqual(missing.map(({ id }) => id), []);
});
