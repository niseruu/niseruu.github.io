// Tagged template that escapes every value unless it is itself the result of html``.
class Markup {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}

const escape = (value: unknown) =>
  String(value ?? "").replace(/[&<>"'`]/g, (character) => `&#${character.charCodeAt(0)};`);

const render = (value: unknown): string => {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(render).join("");
  return escape(value);
};

export const html = (strings: TemplateStringsArray, ...values: unknown[]) =>
  new Markup(strings.reduce((out, part, index) => out + render(values[index - 1]) + part));

export const paint = (element: Element, content: Markup | Markup[]) => {
  element.innerHTML = render(content);
};

export type { Markup };
