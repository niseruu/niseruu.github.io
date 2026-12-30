// The coffee map says what a coffee is like, not how good it is. Left to right is what leads, acidity or
// sweetness, with balanced in the middle. Bottom to top is delicate to intense. A coffee sits where I
// placed it. Until I do, its place is a guess from its notes and process.
import descriptions from "../../data/coffee/notes.json" with { type: "json" };
import { knownNotes, proc } from "./match.ts";
import type { Bean, Spot } from "./types";

/** Only coffees I scored this high are on the map, so it stays readable. */
export const MAP_FROM = 3.5;

/** Above 0 leans sweet, below 0 leans acidic. Reads the descriptions in notes.json. */
const lean = (note: string) => {
  const text = (descriptions as Record<string, string>)[note];
  const sweet = /candy|sugar|syrup/.test(text) ? 1 : /creamy|ripe|sticky|dried|chocolate/.test(text) ? 0.7 : /sweet/.test(text) ? 0.4 : 0;
  const acidic = /sour|acidic/.test(text) ? 1 : /tart|tangy|sharp/.test(text) ? 0.8 : /citrus/.test(text) ? 0.4 : 0;
  return sweet - acidic;
};
/** Above 0 is a loud flavour, like wine or dark chocolate. Below 0 is a quiet one, like flowers or tea. */
const strength = (note: string) => {
  const text = (descriptions as Record<string, string>)[note];
  if (/wine|alcohol|fermented|bitter|rich|roasted|smoke|spice|smoky/.test(text)) return 1;
  if (/flower|floral|tea|light|mild|delicate|herb/.test(text)) return -1;
  return /ripe|sour|sharp|syrup|dried|tropical/.test(text) ? 0.4 : 0;
};
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
/** Squeezes any number into -0.9 to 0.9, so nothing sits on the edge. */
const squeeze = (value: number) => Math.round(Math.tanh(value) * 90) / 100;

export const place = (bean: Pick<Partial<Bean>, "notes" | "process">): Spot => {
  const notes = knownNotes(bean.notes);
  const [natural, fermented, infused] = proc(bean.process) ?? [0.5, 0, 0];
  return [
    squeeze((mean(notes.map(lean)) - 0.2) * 1.8 + (natural - 0.5) * 0.4),
    squeeze(mean(notes.map(strength)) * 1.2 + (natural - 0.5) * 0.4 + (fermented - 0.5) * 0.6 + infused * 0.4),
  ];
};

/**
 * Gives every coffee a place where it covers no other: its own, or else the nearest free one, on the same
 * side of both lines if it can. The first in the list choose first. Sizes and places are in percent of the
 * map, and nothing leaves it.
 */
export const spread = (wishes: Spot[], width: number, height: number): Spot[] => {
  const steps = (size: number) => Array.from({ length: 51 }, (_, i) => size / 2 + (i / 50) * (100 - size));
  const grid = steps(width).flatMap((x) => steps(height).map((y): Spot => [x, y]));
  const inside = (value: number, size: number) => Math.min(100 - size / 2, Math.max(size / 2, value));
  const taken: Spot[] = [];
  for (const [x, y] of wishes) {
    const wish: Spot = [inside(x, width), inside(y, height)];
    const isFree = ([a, b]: Spot) => taken.every(([c, d]) => Math.abs(a - c) >= width || Math.abs(b - d) >= height);
    const crosses = (from: number, to: number) => (from - 50) * (to - 50) < 0;
    // Crossing a line would say something else about the coffee, so that counts as 40% further away.
    const distance = ([a, b]: Spot) => Math.hypot(a - wish[0], b - wish[1]) + (crosses(x, a) ? 40 : 0) + (crosses(y, b) ? 40 : 0);
    taken.push(isFree(wish) ? wish : grid.filter(isFree).sort((a, b) => distance(a) - distance(b))[0] ?? wish);
  }
  return taken;
};
