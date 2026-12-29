-- Scores can now have 2 decimals and go up to 5.99, which the checks on coffee_ratings refuse.
-- The ratings are copied to a new table. The old one stays as it was, as a backup.
CREATE TABLE IF NOT EXISTS coffee_ratings_v2 (
  id      TEXT PRIMARY KEY,
  bean    TEXT NOT NULL DEFAULT '',
  name    TEXT NOT NULL,
  roaster TEXT NOT NULL DEFAULT '',
  process TEXT NOT NULL DEFAULT '',
  notes   TEXT NOT NULL DEFAULT '',
  bag     TEXT NOT NULL DEFAULT '',
  recipe  TEXT NOT NULL DEFAULT '',
  price   TEXT NOT NULL DEFAULT '',
  paid    TEXT NOT NULL DEFAULT '',
  grams   TEXT NOT NULL DEFAULT '',
  date    TEXT NOT NULL DEFAULT '',
  how     TEXT NOT NULL DEFAULT '',
  served  TEXT NOT NULL DEFAULT '',
  again   TEXT NOT NULL DEFAULT '',
  sweet   REAL NOT NULL DEFAULT 0 CHECK (sweet >= 0 AND sweet < 6),
  fruit   REAL NOT NULL DEFAULT 0 CHECK (fruit >= 0 AND fruit < 6),
  aroma   REAL NOT NULL DEFAULT 0 CHECK (aroma >= 0 AND aroma < 6),
  acid    REAL NOT NULL DEFAULT 0 CHECK (acid >= 0 AND acid < 6),
  clean   REAL NOT NULL DEFAULT 0 CHECK (clean >= 0 AND clean < 6),
  at      INTEGER NOT NULL
);

INSERT OR IGNORE INTO coffee_ratings_v2
  (id, bean, name, roaster, process, notes, bag, recipe, price, paid, grams, date, how, served, again, sweet, fruit, aroma, acid, clean, at)
SELECT id, bean, name, roaster, process, notes, bag, recipe, price, paid, grams, date, how, served, again, sweet, fruit, aroma, acid, clean, at
FROM coffee_ratings;
