export type Aspect = "sweet" | "fruit" | "aroma" | "acid" | "clean";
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
  /** How strong each aspect is, 1 to 5. 0 = not scored. */
  r: Record<Aspect, number>;
};

export type MatchSettings = Record<Feature, number>;
