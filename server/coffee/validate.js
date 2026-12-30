/** The six picks of the form, then two from the first form, which are only kept. */
export const ASPECTS = ["aroma", "flavor", "finish", "acid", "sweet", "body", "fruit", "clean"];
export const MATCH_FEATURES = ["notes", "process", "masl", "origin", "roaster"];

const TEXT_LIMITS = { roaster: 80, process: 80, notes: 1500, bag: 200, recipe: 200 };
const CHOICES = {
  how: ["Brewed", "Tasted"],
  served: ["Iced", "Hot"],
  again: ["Yes", "Maybe", "No"],
};
const MAX_RECIPES = 30;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

export const isId = (value) => typeof value === "string" && ID_RE.test(value);

class Invalid extends Error {}
const fail = (message) => {
  throw new Invalid(message);
};

/** Runs a parser and returns { value } or { error } with a message that is safe to show. */
export function check(parser, input) {
  try {
    return { value: parser(input) };
  } catch (error) {
    if (error instanceof Invalid) return { error: error.message };
    throw error;
  }
}

function text(input, field, max) {
  const value = input[field] ?? "";
  if (typeof value !== "string") fail(`"${field}" must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) fail(`"${field}" is longer than ${max} characters.`);
  return trimmed;
}

/** Whole numbers are stored as digits; "68.000" and "Rp68000" both become "68000". */
function digits(input, field, max) {
  const value = input[field] ?? "";
  if (typeof value !== "string" && typeof value !== "number") fail(`"${field}" must be a number.`);
  const cleaned = String(value).replace(/\D/g, "").replace(/^0+/, "");
  if (cleaned.length > max) fail(`"${field}" is too large.`);
  return cleaned;
}

function date(input) {
  const value = text(input, "date", 10);
  if (!value) return "";
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail('"date" must be a real date (YYYY-MM-DD).');
  }
  return value;
}

/** A score from 1, with at most 2 decimals. 0 means not scored. Only my own score can go past 5. */
function points(value, field, high) {
  const score = value ?? 0;
  const rounded = typeof score === "number" ? Math.round(score * 100) / 100 : NaN;
  if (score !== 0 && !(Math.abs(rounded - score) < 1e-6 && rounded >= 1 && rounded <= high)) {
    fail(`"${field}" must be from 1 to ${high}, with at most 2 decimals.`);
  }
  return rounded;
}

/** Where the coffee sits on the map: two numbers from -1 to 1, or null when I haven't placed it. */
function spot(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length !== 2 || !value.every((part) => typeof part === "number" && Math.abs(part) <= 1)) {
    fail('"spot" must be two numbers from -1 to 1.');
  }
  return value.map((part) => Math.round(part * 100) / 100);
}

export function parseRating(input) {
  const name = text(input, "name", 120);
  if (!name) fail("Give the coffee a name first.");

  const bean = text(input, "bean", 80);
  if (bean && !isId(bean)) fail('"bean" is not a valid bean id.');

  const rating = { name, bean, date: date(input) };
  for (const [field, max] of Object.entries(TEXT_LIMITS)) rating[field] = text(input, field, max);
  for (const [field, options] of Object.entries(CHOICES)) {
    rating[field] = text(input, field, 10);
    if (rating[field] && !options.includes(rating[field])) fail(`"${field}" must be one of: ${options.join(", ")}.`);
  }

  rating.paid = digits(input, "paid", 9);
  rating.grams = digits(input, "grams", 6);
  // The price per 100 g is worked out here. Older entries only hold that price, so keep it for them.
  rating.price =
    rating.paid && rating.grams
      ? String(Math.round((Number(rating.paid) / Number(rating.grams)) * 100))
      : rating.paid || rating.grams
        ? ""
        : digits(input, "price", 12);

  const scores = input.r ?? {};
  if (typeof scores !== "object" || Array.isArray(scores)) fail('"r" must hold the aspect scores.');
  rating.spot = spot(input.spot);
  rating.mine = points(input.mine, "mine", 5.99);
  rating.r = Object.fromEntries(ASPECTS.map((aspect) => [aspect, points(scores[aspect], aspect, 5)]));
  return rating;
}

function strengths(input, keys) {
  return Object.fromEntries(
    keys.map((key) => {
      if (!Number.isInteger(input[key]) || input[key] < 0 || input[key] > 3) fail(`"${key}" must be 0, 1, 2 or 3.`);
      return [key, input[key]];
    })
  );
}

/** My saved recipes, in the order I saved them. */
function recipes(input) {
  if (!Array.isArray(input.list)) fail('"list" must hold the recipes.');
  const list = [...new Set(input.list.map((recipe) => text({ recipe }, "recipe", TEXT_LIMITS.recipe)))].filter(Boolean);
  if (list.length > MAX_RECIPES) fail(`You can save up to ${MAX_RECIPES} recipes. Forget one first.`);
  return { list };
}

export const settingParsers = {
  match: (input) => strengths(input, MATCH_FEATURES),
  recipes,
};
