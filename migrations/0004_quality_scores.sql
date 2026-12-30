-- The scores now follow the newer SCA form: aroma, flavour, aftertaste (finish), acidity, sweetness and
-- mouthfeel (body), each for how good it is. "fruit" and "clean" are from before that, and stay as they were.
ALTER TABLE coffee_ratings_v2 ADD COLUMN flavor REAL NOT NULL DEFAULT 0 CHECK (flavor >= 0 AND flavor < 6);
ALTER TABLE coffee_ratings_v2 ADD COLUMN finish REAL NOT NULL DEFAULT 0 CHECK (finish >= 0 AND finish < 6);
ALTER TABLE coffee_ratings_v2 ADD COLUMN body REAL NOT NULL DEFAULT 0 CHECK (body >= 0 AND body < 6);
-- Where I placed the coffee on the map, from -1 to 1. NULL means not placed.
ALTER TABLE coffee_ratings_v2 ADD COLUMN map_x REAL CHECK (map_x BETWEEN -1 AND 1);
ALTER TABLE coffee_ratings_v2 ADD COLUMN map_y REAL CHECK (map_y BETWEEN -1 AND 1);
