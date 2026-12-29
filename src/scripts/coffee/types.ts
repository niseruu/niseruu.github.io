export type Aspect = "sweet" | "fruit" | "aroma" | "acid" | "clean";
export type Feature = "notes" | "process" | "masl" | "origin";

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
  r: Record<Aspect, number>;
};

export type Weights = Record<Aspect, number>;
export type MatchSettings = Record<Feature, number> & { dislikes: Record<string, number> };
