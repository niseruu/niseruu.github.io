-- My score: how much I liked the coffee, given apart from the five aspects. 0 means not given yet.
ALTER TABLE coffee_ratings_v2 ADD COLUMN mine REAL NOT NULL DEFAULT 0 CHECK (mine >= 0 AND mine < 6);
