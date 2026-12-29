// Best match: every rated coffee votes with its scores, and votes count more the more alike two
// coffees are. It learns only from the ratings: no likes or dislikes are set by hand.
import flavours from "../../data/coffee/note-similarity.json" with { type: "json" };
import type { Aspect, Bean, Feature, MatchSettings, Rating, Weights } from "./types";

type Features = { id: string; name: string; t: number[]; p: number[] | null; m: number | null; c: string | null };
type Learned = Features & { r: Record<Aspect, number>; s: number };
export type Confidence = "Low" | "Medium" | "High";
export type Guess = { v: number; r: Record<Aspect, number>; top: Learned; confidence: Confidence };

// id, label, low end, high end
export const ASPECTS: [Aspect, string, string, string][] = [
  ["sweet", "Sweetness", "None", "Very sweet"],
  ["fruit", "Fruitiness", "None", "Very fruity"],
  ["aroma", "Aroma", "Faint", "Fills the nose"],
  ["acid", "Nice acidity", "Sharp or flat", "Bright and pleasant"],
  ["clean", "Bitterness", "Not bitter", "Very bitter"],
];
/**
 * Bitterness reads 5 = very bitter, but is stored as "clean" (5 = not bitter) so that a higher number
 * always raises the score. This converts either way; 0 means not scored and stays 0.
 */
export const flipBitter = (aspect: Aspect, value: number) => (aspect === "clean" && value ? Math.round((6 - value) * 100) / 100 : value);
export const FEATURES: [Feature, string][] = [
  ["notes", "Bag notes"],
  ["process", "Process"],
  ["masl", "Altitude"],
  ["origin", "Country"],
];
export const DEFAULT_WEIGHTS: Weights = { sweet: 2, fruit: 1, aroma: 1, acid: 1, clean: 2 };
export const DEFAULT_MATCH: MatchSettings = { notes: 3, process: 3, masl: 1, origin: 1 };

const index: Record<string, number> = flavours.index;
const names = Object.keys(index).sort((a, b) => b.length - a.length);
/** The flavours in a list of notes. An unknown note ("strawberry jam") counts as the longest known one inside it. */
export const flavoursOf = (text?: string) => {
  const found = String(text || "").toLowerCase().split(",").map((part) => {
    const note = part.trim().replace(/\s+/g, " ");
    return index[note] ?? index[names.find((name) => ` ${note} `.includes(` ${name} `)) ?? ""];
  });
  return [...new Set(found.filter((flavour) => flavour !== undefined))];
};
/** 0 to 1: how well each note is matched by the closest note of the other coffee, averaged both ways. */
export const notesAlike = (a: number[], b: number[]) => {
  if (!a.length || !b.length) return null;
  const best = (from: number[], to: number[]) =>
    from.reduce((sum, x) => sum + Math.max(...to.map((y) => flavours.rows[x][y])), 0);
  return (best(a, b) + best(b, a)) / (a.length + b.length) / 100;
};

export const proc = (text?: string) => {
  const t = String(text || "").toLowerCase();
  if (!t || /not disclosed/.test(t)) return null;
  const w = /wash|wet-hull/.test(t), h = /honey/.test(t);
  return [
    h ? (w ? 0.25 : 0.5) : /blend/.test(t) && w ? 0.5 : w ? 0 : /natural|macerat|wine/.test(t) ? 1 : 0.5,
    /anaerob|anoxia|hypoxia|nitro|macerat|ferment|yeast|inoculat|lactic|thermal|extended|dark room|wine|mossto|vacuum|submerged|koji|\basd\b/.test(t) ? 1 : 0,
    /infus/.test(t) ? 1 : 0,
  ];
};

const altitudes = (masl?: string) => (String(masl || "").match(/\d{3,4}/g) || []).map(Number);
const mid = (masl?: string) => {
  const n = altitudes(masl);
  return n.length ? n.reduce((x, y) => x + y) / n.length : null;
};
const land = (t?: string) =>
  t
    ? (/ethiopia|panama|colombia|rwanda|kenya|burundi|brazil|guatemala|yemen|costa rica|honduras|peru|uganda|china|papua/i.exec(t) || ["indonesia"])[0].toLowerCase()
    : null;

const feat = (b: Partial<Bean>, id: string): Features => ({
  id,
  name: b.name ?? "",
  t: flavoursOf(b.notes),
  p: proc(b.process),
  m: mid(b.masl),
  c: land(b.region),
});

const alike = (a: Features, b: Features, M: MatchSettings) => {
  const S: Record<Feature, number | null> = {
    notes: notesAlike(a.t, b.t),
    process: a.p && b.p ? Math.exp(-1.5 * a.p.reduce((t, v, i) => t + (v - b.p![i]) ** 2, 0)) : null,
    masl: a.m && b.m ? Math.exp(-(((a.m - b.m) / 350) ** 2)) : null,
    origin: a.c && b.c ? +(a.c === b.c) : null,
  };
  let n = 0, w = 0;
  for (const k in S) {
    const s = S[k as Feature];
    if (s !== null) {
      n += s * M[k as Feature];
      w += M[k as Feature];
    }
  }
  return w ? n / w : 0;
};

export const isFull = (d: Rating) => ASPECTS.every((a) => d.r?.[a[0]] > 0);

export const score = (d: Pick<Rating, "r">, W: Weights) => {
  let s = 0, w = 0;
  for (const a of ASPECTS) {
    s += d.r[a[0]] * W[a[0]];
    w += W[a[0]];
  }
  return w ? s / w : ASPECTS.reduce((t, a) => t + d.r[a[0]], 0) / ASPECTS.length;
};

const average = (rows: Record<Aspect, number>[]) =>
  Object.fromEntries(ASPECTS.map(([id]) => [id, rows.reduce((sum, row) => sum + row[id], 0) / rows.length])) as Record<Aspect, number>;

export const learn = (rows: Rating[], beans: Bean[], W: Weights): Learned[] => {
  const g: Record<string, { f: Features; r: Record<Aspect, number>[] }> = {};
  for (const d of rows.filter(isFull)) {
    const b = beans.find((x) => x.id === d.bean);
    const k = b ? b.id : "log-" + d.name.toLowerCase();
    (g[k] ??= { f: feat(b || { name: d.name, notes: d.bag, process: d.process }, k), r: [] }).r.push(d.r);
  }
  return Object.values(g).map((x) => {
    const r = average(x.r);
    return { ...x.f, r, s: score({ r }, W) };
  });
};

// My average counts as this much of a vote, so a bean unlike anything I rated stays close to it.
const PRIOR = 0.25;

export const guess = (b: Bean, model: Learned[], M: MatchSettings, W: Weights): Guess | null => {
  if (model.length < 2) return null;
  const me = feat(b, b.id);
  // The 4th power lets close matches outvote many vague ones.
  const votes = model.map((x) => alike(me, x, M) ** 4);
  const evidence = votes.reduce((a, v) => a + v, 0);
  const usual = average(model.map((x) => x.r));
  const r = Object.fromEntries(
    ASPECTS.map(([id]) => [id, (PRIOR * usual[id] + model.reduce((sum, x, i) => sum + votes[i] * x.r[id], 0)) / (PRIOR + evidence)])
  ) as Record<Aspect, number>;
  return {
    v: score({ r }, W),
    r,
    top: model[votes.indexOf(Math.max(...votes))],
    confidence: evidence >= 1.5 ? "High" : evidence >= 0.6 ? "Medium" : "Low",
  };
};

// Prices: the headline is the most expensive pack, priced per 100 g.
export const packs = (b: Bean) => (Array.isArray(b.packs) ? b.packs : []).filter((p) => +p.g > 0 && +p.p > 0);
export const biggestPack = (b: Bean) => packs(b).sort((x, y) => y.p - x.p)[0];
export const unitPrice = (b: Bean) => {
  const p = biggestPack(b);
  return p ? (p.p / p.g) * 100 : null;
};
export const topAltitude = (b: Bean) => Math.max(0, ...altitudes(b.masl));

const num = (v: unknown) => +String(v ?? "").replace(/\D/g, "");
export const per100 = (paid: unknown, grams: unknown) =>
  num(paid) && num(grams) ? String(Math.round((num(paid) / num(grams)) * 100)) : "";
