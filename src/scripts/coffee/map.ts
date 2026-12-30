// The coffee map: acidic to sweet, and simple to complex. A coffee sits where I placed it. Until I do,
// its place is a guess from the bag: what its notes taste like, how many and how different they are, and
// the process.
import descriptions from "../../data/coffee/notes.json" with { type: "json" };
import { flavoursOf, notesAlike, proc, knownNotes } from "./match.ts";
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
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
/** Squeezes any number into -0.9 to 0.9, so nothing sits on the edge. */
const squeeze = (value: number) => Math.round(Math.tanh(value) * 90) / 100;

export const place = (bean: Pick<Partial<Bean>, "notes" | "process">): Spot => {
  const flavours = flavoursOf(bean.notes);
  const [natural, fermented] = proc(bean.process) ?? [0.5, 0];
  const pairs = flavours.flatMap((a, i) => flavours.slice(i + 1).map((b) => 1 - notesAlike([a], [b])!));
  return [
    squeeze((mean(knownNotes(bean.notes).map(lean)) - 0.2) * 1.8 + (natural - 0.5) * 0.4),
    squeeze((flavours.length - 4) * 0.45 + (mean(pairs) - 0.65) * 1.5 + (fermented - 0.5) * 0.7),
  ];
};

/**
 * Gives every coffee a place where it covers no other: its own, or else the nearest free one. The first in
 * the list choose first. Sizes and places are in percent of the map, and nothing leaves it.
 */
export const spread = (wishes: Spot[], width: number, height: number): Spot[] => {
  const steps = (size: number) => Array.from({ length: 51 }, (_, i) => size / 2 + (i / 50) * (100 - size));
  const grid = steps(width).flatMap((x) => steps(height).map((y): Spot => [x, y]));
  const inside = (value: number, size: number) => Math.min(100 - size / 2, Math.max(size / 2, value));
  const taken: Spot[] = [];
  for (const [x, y] of wishes) {
    const wish: Spot = [inside(x, width), inside(y, height)];
    const isFree = ([a, b]: Spot) => taken.every(([c, d]) => Math.abs(a - c) >= width || Math.abs(b - d) >= height);
    const distance = ([a, b]: Spot) => Math.hypot(a - wish[0], b - wish[1]);
    taken.push(isFree(wish) ? wish : grid.filter(isFree).sort((a, b) => distance(a) - distance(b))[0] ?? wish);
  }
  return taken;
};
