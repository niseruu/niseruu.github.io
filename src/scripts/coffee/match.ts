// Best match: a Gaussian process. A coffee is predicted from the rated coffees it resembles, and the
// ratings themselves decide how much each kind of resemblance counts (see learn). Built for about 50 to
// 150 rated coffees. It learns only from the ratings: no likes or dislikes are set by hand.
import flavours from "../../data/coffee/note-similarity.json" with { type: "json" };
import type { Aspect, Bean, Feature, MatchSettings, OldAspect, Rating } from "./types";

type Features = { t: number[]; p: number[] | null; m: number | null; c: string | null; x: string | null };
type Learned = { id: string; name: string; notes: string; f: Features; s: number };
type Candidate = { mix: number[]; signal: number; chol: number[][]; total: number[]; spread: number; weight: number };
export type Model = { rated: Learned[]; candidates: Candidate[]; share: Record<Feature, number> };
export type Confidence = "Low" | "Medium" | "High";
/** v: predicted score. miss: how far off it usually is. */
export type Guess = { v: number; top: Learned; miss: number; confidence: Confidence };

// id, label, low end, high end
export const ASPECTS: [Aspect, string, string, string][] = [
  ["aroma", "Aroma", "Dull or off", "Inviting"],
  ["flavor", "Flavour", "Flat or muddy", "Clear and delicious"],
  ["finish", "Aftertaste", "Harsh or gone", "Pleasant and long"],
  ["acid", "Acidity", "Sharp or flat", "Bright and pleasant"],
  ["sweet", "Sweetness", "None or cloying", "Natural and full"],
  ["body", "Mouthfeel", "Thin or rough", "Smooth and full"],
];
/** The first form had these five. Their average stays as the Quality of a coffee scored on it. */
const FIRST_FORM: (Aspect | OldAspect)[] = ["sweet", "fruit", "aroma", "acid", "clean"];
export const FEATURES: [Feature, string][] = [
  ["notes", "Bag notes"],
  ["process", "Process"],
  ["masl", "Altitude"],
  ["origin", "Country"],
  ["roaster", "Roaster"],
];
export const DEFAULT_MATCH: MatchSettings = { notes: 3, process: 3, masl: 1, origin: 1, roaster: 1 };

const index: Record<string, number> = flavours.index;
const names = Object.keys(index).sort((a, b) => b.length - a.length);
/** The notes in a list that notes.json knows. An unknown one ("strawberry jam") counts as the longest known one inside it. */
export const knownNotes = (text?: string) =>
  String(text || "").toLowerCase().split(",").flatMap((part) => {
    const note = part.trim().replace(/\s+/g, " ");
    return Object.hasOwn(index, note) ? note : names.find((name) => ` ${note} `.includes(` ${name} `)) ?? [];
  });
export const flavoursOf = (text?: string) => [...new Set(knownNotes(text).map((note) => index[note]))];
/** Roasters tend to list the strongest note first, but not always, so later notes count only a little less. */
const byOrder = (position: number) => [1, 0.85, 0.7][position] ?? 0.6;
/** 0 to 1: how alike two lists of notes are, over every pair of notes. */
export const notesAlike = (a: number[], b: number[]) => {
  if (!a.length || !b.length) return null;
  const pairs = (from: number[], to: number[]) =>
    from.reduce((sum, x, i) => to.reduce((part, y, j) => part + byOrder(i) * byOrder(j) * flavours.rows[x][y], sum), 0);
  return pairs(a, b) / Math.sqrt(pairs(a, a) * pairs(b, b));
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

const feat = (b: Partial<Bean>): Features => ({
  t: flavoursOf(b.notes),
  p: proc(b.process),
  m: mid(b.masl),
  c: land(b.region),
  x: b.roaster?.trim().toLowerCase() || null,
});

/** One similarity per feature, in the order of FEATURES. Unknown counts as not alike. */
const alike = (a: Features, b: Features) => [
  notesAlike(a.t, b.t) ?? 0,
  a.p && b.p ? Math.exp(-1.5 * a.p.reduce((t, v, i) => t + (v - b.p![i]) ** 2, 0)) : 0,
  a.m && b.m ? Math.exp(-(((a.m - b.m) / 350) ** 2)) : 0,
  a.c && b.c ? +(a.c === b.c) : 0,
  a.x && b.x ? +(a.x === b.x) : 0,
];

export const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

type Scored = Pick<Rating, "r"> & { mine?: number };
export const hasQuality = (d: Scored) => ASPECTS.every(([id]) => d.r[id] > 0);
/** How good the coffee is, liked or not: the plain average of its aspects. Null until all are scored. */
export const quality = (d: Scored) =>
  hasQuality(d) ? mean(ASPECTS.map(([id]) => d.r[id]))
  : FIRST_FORM.every((id) => d.r[id] > 0) ? mean(FIRST_FORM.map((id) => d.r[id]))
  : null;
/** What predictions learn from: my own score. Quality stands in for it until I add one. */
export const score = (d: Scored) => d.mine || quality(d);

// Starting beliefs, which matter less with every rating: scores centre on 3.5, and differ by about 0.75.
const CENTRE = 3.5;
const CENTRE_VARIANCE = 1;
const STRENGTH = 4;
const SPREAD = STRENGTH * 0.75 ** 2;

/** Every way to split 100% over the features in steps of 25%. */
const MIXES = (function split(features: number, left: number): number[][] {
  if (features === 1) return [[left]];
  return Array.from({ length: left + 1 }, (_, i) => split(features - 1, left - i).map((rest) => [i, ...rest])).flat();
})(FEATURES.length, 4).map((mix) => mix.map((part) => part / 4));
/** How much of my taste the features can explain. The rest is what no bag tells: roast, freshness, chance. */
const SIGNALS = [0.05, 0.25, 0.5, 0.75, 0.9];

const cholesky = (A: number[][]) => {
  const L = A.map((row) => new Array<number>(row.length).fill(0));
  for (let i = 0; i < A.length; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i !== j) L[i][j] = sum / L[j][j];
      else if (sum > 1e-9) L[i][i] = Math.sqrt(sum);
      else return null;
    }
  }
  return L;
};
/** Solves L x = b. */
const solve = (L: number[][], b: number[]) => {
  const x = b.slice();
  for (let i = 0; i < x.length; i++) {
    for (let k = 0; k < i; k++) x[i] -= L[i][k] * x[k];
    x[i] /= L[i][i];
  }
  return x;
};
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);

/**
 * Tries every mix and signal, and keeps all that explain the ratings well, weighted by how well. Averaging
 * them, instead of picking the best, keeps a handful of ratings from being over-read. The ×0 to ×3 settings
 * are only the starting guess for the mix, but ×0 leaves a feature out.
 */
export const learn = (rows: Rating[], beans: Bean[], M: MatchSettings): Model => {
  const groups: Record<string, { name: string; notes: string; f: Features; scores: number[] }> = {};
  for (const d of rows) {
    const mine = score(d);
    if (mine === null) continue;
    const b = beans.find((x) => x.id === d.bean);
    const key = b ? b.id : "log-" + d.name.toLowerCase();
    (groups[key] ??= { name: b?.name ?? d.name, notes: (b ? b.notes : d.bag) ?? "", f: feat(b ?? { notes: d.bag, process: d.process, roaster: d.roaster }), scores: [] }).scores.push(mine);
  }
  const rated = Object.entries(groups).map(([id, g]) => ({ id, name: g.name, notes: g.notes, f: g.f, s: mean(g.scores) }));
  const model: Model = { rated, candidates: [], share: { notes: 0, process: 0, masl: 0, origin: 0, roaster: 0 } };
  if (rated.length < 2) return model;

  const start = FEATURES.map(([id]) => +M[id] || 0);
  const sum = start.reduce((a, b) => a + b, 0);
  const pairs = rated.map((a, i) => rated.slice(0, i + 1).map((b) => alike(a.f, b.f)));
  const centred = rated.map((x) => x.s - CENTRE);
  const found: (Candidate & { fit: number })[] = [];
  for (const mix of MIXES) {
    if (sum ? mix.some((part, i) => part && !start[i]) : mix[0] !== 1) continue;
    const blend = pairs.map((row) => row.map((pair) => dot(mix, pair)));
    const belief = sum ? mix.reduce((t, part, i) => t + (part ? 2 * part * Math.log(start[i] / sum) : 0), 0) : 0;
    for (const signal of sum ? SIGNALS : [0]) {
      const chol = cholesky(blend.map((row, i) => row.map((v, j) => (i === j ? 1 : signal * v) + CENTRE_VARIANCE)));
      if (!chol) continue;
      const total = solve(chol, centred);
      const misfit = SPREAD + dot(total, total);
      const freedom = STRENGTH + rated.length;
      const fit = belief - chol.reduce((t, row, i) => t + Math.log(row[i]), 0) - (freedom / 2) * Math.log(misfit);
      found.push({ mix, signal, chol, total, spread: misfit / freedom, weight: 0, fit });
    }
  }
  const best = Math.max(...found.map((x) => x.fit));
  // With many ratings, the long tail hardly changes a prediction but takes time on a phone.
  const kept = found.sort((a, b) => b.fit - a.fit).slice(0, Math.max(80, 6000 / rated.length)).filter((x) => x.fit > best - 5);
  const all = kept.reduce((t, x) => t + Math.exp(x.fit - best), 0);
  for (const x of kept) {
    x.weight = Math.exp(x.fit - best) / all;
    FEATURES.forEach(([id], i) => (model.share[id] += x.weight * x.mix[i]));
  }
  model.candidates = kept;
  return model;
};

/**
 * How sure a prediction is, from its expected miss. That estimate is too hopeful with few ratings (tested
 * on simulated tastes), so Medium takes 20 rated coffees and High takes 40.
 */
export const FROM_MEDIUM = 20;
export const FROM_HIGH = 40;
export const confidenceOf = (miss: number, rated: number): Confidence =>
  rated >= FROM_HIGH && miss <= 0.42 ? "High" : rated >= FROM_MEDIUM && miss <= 0.5 ? "Medium" : "Low";

/**
 * The bag notes that go with my best scores. Each note gets the average of how far above or below my usual
 * score its coffees landed, counting similar notes a little, and notes listed first a bit more. The 1 keeps
 * a note I met only once from winning easily. Near-twins count as one, and notes below my average never show.
 */
export const favouriteNotes = ({ rated }: Model, count = 4) => {
  const usual = mean(rated.map((x) => x.s));
  const seen = new Map<number, { name: string; flavour: number[]; lift: number }>();
  for (const note of rated.flatMap((x) => x.notes.split(","))) {
    const flavour = flavoursOf(note);
    if (!flavour.length || seen.has(flavour[0])) continue;
    let sum = 0, weight = 1;
    for (const x of rated) {
      const near = Math.max(0, ...x.f.t.map((other, i) => (notesAlike(flavour, [other]) ?? 0) ** 4 * byOrder(i)));
      sum += near * (x.s - usual);
      weight += near;
    }
    seen.set(flavour[0], { name: note.trim(), flavour, lift: sum / weight });
  }
  const picked: { name: string; flavour: number[] }[] = [];
  for (const note of [...seen.values()].filter((x) => x.lift > 0.01).sort((a, b) => b.lift - a.lift)) {
    if (picked.length < count && picked.every((x) => (notesAlike(x.flavour, note.flavour) ?? 0) < 0.8)) picked.push(note);
  }
  return picked.map((x) => x.name);
};

export const guess = (b: Bean, { rated, candidates, share }: Model): Guess | null => {
  if (!candidates.length) return null;
  const me = feat(b);
  const pairs = rated.map((x) => alike(me, x.f));
  let v = CENTRE, square = 0;
  for (const x of candidates) {
    const link = solve(x.chol, pairs.map((pair) => x.signal * dot(x.mix, pair) + CENTRE_VARIANCE));
    const lift = dot(link, x.total);
    v += x.weight * lift;
    square += x.weight * (lift ** 2 + x.spread * Math.max(0.02, 1 + CENTRE_VARIANCE - dot(link, link)));
  }
  // The average miss of a bell curve is 0.8 times its width.
  const miss = 0.8 * Math.sqrt(square - (v - CENTRE) ** 2);
  const mix = FEATURES.map(([id]) => share[id]);
  const close = pairs.map((pair) => dot(mix, pair));
  return { v: Math.min(5.99, Math.max(1, v)), top: rated[close.indexOf(Math.max(...close))], miss, confidence: confidenceOf(miss, rated.length) };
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
