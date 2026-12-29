// Best match: every rated coffee votes with its score, and votes count more the more alike two
// coffees are. TAGS, proc, alike, learn and guess are ported unchanged from the original page.
import type { Aspect, Bean, Feature, MatchSettings, Rating, Weights } from "./types";

type Vector = Record<string, number>;
type Features = { id: string; name: string; t: Vector; p: number[] | null; m: number | null; c: string | null };
type Learned = Features & { s: number };
export type Guess = { v: number; top: Learned; why: string[] };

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
export const flipBitter = (aspect: Aspect, value: number) => (aspect === "clean" && value ? 6 - value : value);
export const FEATURES: [Feature, string][] = [
  ["notes", "Bag notes"],
  ["process", "Process"],
  ["masl", "Altitude"],
  ["origin", "Country"],
];
export const DEFAULT_WEIGHTS: Weights = { sweet: 2, fruit: 1, aroma: 1, acid: 1, clean: 2 };
export const DEFAULT_MATCH: MatchSettings = { notes: 3, process: 3, masl: 1, origin: 1, dislikes: {} };

export const TAGS: Record<string, RegExp> = {
  tea: /\btea|earl grey|herb|botanical|peppermint/,
  floral: /floral|blossom|jasmine|lavender|rose|hibiscus/,
  chocolate: /choco|cocoa|cacao|tiramisu|nutty|almond/,
  citrus: /orange(?! blossom)|tangerine|mandarin|lemon|lime|grapefruit|pomelo|sunkist|yuzu|citrus|tamarind/,
  orchard: /apple|pear|peach|apricot|nectarine|stone ?fruit|plum|prune|cherry/,
  berry: /berr|currant|grape(?!fruit)|raisin|dried fruit|pomegranate/,
  tropical: /mango|papaya|passion|guava|banana|lychee|melon|kiwi|pineapple|star ?fruit/,
  sweet: /sugar|honey|caramel|molasses|candy|vanilla|stevia|nectar\b|delight/,
  ferment: /ferment|yogurt|liquor|wine|whiskey/,
};

export const tags = (text?: string) => {
  const o: Vector = {};
  let n = 0;
  for (const p of String(text || "").toLowerCase().split(",")) {
    if (!p.trim()) continue;
    n++;
    const h = Object.keys(TAGS).filter((k) => TAGS[k].test(p));
    h.forEach((k) => (o[k] = (o[k] || 0) + 1 / h.length));
  }
  for (const k in o) o[k] /= n;
  return o;
};

const cos = (a: Vector, b: Vector) => {
  let d = 0, x = 0, y = 0;
  for (const k in a) {
    d += a[k] * (b[k] || 0);
    x += a[k] ** 2;
  }
  for (const k in b) y += b[k] ** 2;
  return x && y ? d / Math.sqrt(x * y) : null;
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
  t: tags(b.notes),
  p: proc(b.process),
  m: mid(b.masl),
  c: land(b.region),
});

const alike = (a: Features, b: Features, M: MatchSettings) => {
  const S: Record<Feature, number | null> = {
    notes: cos(a.t, b.t),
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

export const score = (d: Rating, W: Weights) => {
  let s = 0, w = 0;
  for (const a of ASPECTS) {
    s += d.r[a[0]] * W[a[0]];
    w += W[a[0]];
  }
  return w ? s / w : ASPECTS.reduce((t, a) => t + d.r[a[0]], 0) / ASPECTS.length;
};

export const learn = (rows: Rating[], beans: Bean[], W: Weights): Learned[] => {
  const g: Record<string, { f: Features; s: number[] }> = {};
  for (const d of rows.filter(isFull)) {
    const b = beans.find((x) => x.id === d.bean);
    const k = b ? b.id : "log-" + d.name.toLowerCase();
    (g[k] ??= { f: feat(b || { name: d.name, notes: d.bag, process: d.process }, k), s: [] }).s.push(score(d, W));
  }
  return Object.values(g).map((x) => ({ ...x.f, s: x.s.reduce((a, b) => a + b) / x.s.length }));
};

export const guess = (b: Bean, model: Learned[], M: MatchSettings): Guess | null => {
  if (model.length < 2) return null;
  const me = feat(b, b.id);
  const avg = model.reduce((t, x) => t + x.s, 0) / model.length;
  let n = 0.15 * avg, w = 0.15, top = model[0], tv = -1;
  for (const x of model) {
    const v = alike(me, x, M) ** 4;
    n += v * x.s;
    w += v;
    if (v > tv) {
      tv = v;
      top = x;
    }
  }
  // Stated dislikes are a head start that fades as coffees with that note get rated.
  let cut = 0;
  const why: string[] = [];
  for (const k in M.dislikes) {
    const c = ((+M.dislikes[k] || 0) * (me.t[k] || 0)) / (1 + model.filter((x) => x.t[k]).length);
    cut += c;
    if (c >= 0.1) why.push(k);
  }
  return { v: Math.min(5, Math.max(1, n / w - cut)), top, why };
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
