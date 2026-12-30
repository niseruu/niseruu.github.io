/** What Quality is made of, after the newer SCA form. "finish" is the aftertaste and "body" the mouthfeel. */
export type Aspect = "aroma" | "flavor" | "finish" | "acid" | "sweet" | "body";
/** Scored on the first form only. "clean" is bitterness the other way round: 5 = not bitter. */
export type OldAspect = "fruit" | "clean";
export type Feature = "notes" | "process" | "masl" | "origin" | "roaster";

export type Bean = {
  id: string;
  name: string;
  roaster: string;
  series?: string;
  process?: string;
  family?: string;
  masl?: string;
  region?: string;
  farm?: string;
  producer?: string;
  variety?: string;
  notes?: string;
  packs?: { g: number; p: number }[];
  url?: string;
  img?: string;
  stock?: string;
  saved?: string;
};

/** A place on the coffee map, from -1 to 1: acidity leads to sweetness leads, then delicate to intense. */
export type Spot = [number, number];

export type Rating = {
  id: string;
  bean: string;
  name: string;
  roaster: string;
  process: string;
  notes: string;
  bag: string;
  recipe: string;
  price: string;
  paid: string;
  grams: string;
  date: string;
  how: string;
  served: string;
  again: string;
  at: number;
  /** My score, 1 to 5.99: how much I liked it. 0 = not given. */
  mine: number;
  spot: Spot | null;
  /** How good each aspect is, 1 to 5. 0 = not scored. */
  r: Record<Aspect | OldAspect, number>;
};

export type MatchSettings = Record<Feature, number>;
