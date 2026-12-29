CREATE TABLE IF NOT EXISTS coffee_ratings (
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
  sweet   INTEGER NOT NULL DEFAULT 0 CHECK (sweet BETWEEN 0 AND 5),
  fruit   INTEGER NOT NULL DEFAULT 0 CHECK (fruit BETWEEN 0 AND 5),
  aroma   INTEGER NOT NULL DEFAULT 0 CHECK (aroma BETWEEN 0 AND 5),
  acid    INTEGER NOT NULL DEFAULT 0 CHECK (acid BETWEEN 0 AND 5),
  clean   INTEGER NOT NULL DEFAULT 0 CHECK (clean BETWEEN 0 AND 5),
  at      INTEGER NOT NULL
);

-- One row per settings document ("weights", "match"), stored as JSON.
CREATE TABLE IF NOT EXISTS coffee_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coffee_removed_beans (
  id         TEXT PRIMARY KEY,
  removed_at INTEGER NOT NULL
);

-- Failed-login counter. "client" is a keyed hash of the address, never the address.
CREATE TABLE IF NOT EXISTS coffee_login_attempts (
  client   TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- Holds the "seeded" marker so the seed can only ever load once.
CREATE TABLE IF NOT EXISTS coffee_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
