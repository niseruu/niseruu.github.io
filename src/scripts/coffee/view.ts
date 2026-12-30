import { html, paint } from "./html";
import type { Markup } from "./html";
import {
  ASPECTS, DEFAULT_MATCH, FEATURES, FROM_HIGH, FROM_MEDIUM,
  biggestPack, favouriteNotes, guess, hasQuality, learn, mean, packs, quality, score, topAltitude, unitPrice,
} from "./match";
import type { Guess, Model } from "./match";
import { MAP_FROM, place, spread } from "./map";
import { roasterLogos } from "../../data/coffee/logos";
import type { Bean, MatchSettings, Rating, Spot } from "./types";

export type State = { ratings: Rating[]; match: MatchSettings; recipes: string[]; removed: Record<string, 1> };

/** Extra controls the owner module adds. Visitors never load that module, so this stays null for them. */
export type OwnerControls = {
  beanActions: (bean: Bean, logs: Rating[]) => Markup;
  removeAction: (bean: Bean) => Markup;
  ratingActions: (rating: Rating) => Markup;
};

const rupiah = (value: number) => `Rp${Math.round(value).toLocaleString("id-ID")}`;
/** One coffee, averaged over every time I rated it. "fit" is what predictions learn from. */
type Scores = { mine: number | null; quality: number | null; fit: number | null };
const averageOf = (values: (number | null)[]) => {
  const known = values.filter((value) => value !== null && value > 0) as number[];
  return known.length ? mean(known) : null;
};
const niceDate = (value?: string) => {
  const [year, month, day] = String(value || "").split("-").map(Number);
  return year && month && day
    ? new Date(year, month - 1, day).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
};

export class CoffeeView {
  state: State = { ratings: [], match: { ...DEFAULT_MATCH }, recipes: [], removed: {} };
  owner: OwnerControls | null = null;
  /** False when the API could not be reached: beans still show, without scores. */
  online = false;
  private showMap = false;
  private onMap: Bean[] = [];
  /** Which score the map goes by. Until I choose: my score, or Quality while no coffee has a high enough one. */
  private mapBy: "mine" | "quality" | null = null;
  /** The bean last shown in the big pop-up. */
  private opened: Bean | null = null;

  readonly root: HTMLElement;
  private readonly catalog: Bean[];
  private readonly photos: Set<string>;
  private learned: { key: string; model: Model; guesses: Map<string, Guess | null> } | null = null;

  constructor(root: HTMLElement, catalog: Bean[], photos: string[]) {
    this.root = root;
    this.catalog = catalog;
    this.photos = new Set(photos);

    for (const id of ["bean-search", "bean-roaster", "bean-process", "bean-rated", "bean-sort"]) {
      this.find(id).addEventListener("input", () => this.drawBeans());
    }
    this.watchNotes();
    this.watchBeans();
    this.watchMap();
  }

  find<T extends HTMLElement = HTMLElement>(id: string) {
    return this.root.querySelector<T>(`#${id}`)!;
  }
  private select(id: string) {
    return this.find<HTMLSelectElement>(id);
  }
  private value(id: string) {
    return this.find<HTMLInputElement | HTMLSelectElement>(id).value.trim();
  }

  get beans() {
    return this.catalog.filter((bean) => !this.state.removed[bean.id]);
  }

  draw() {
    this.drawBeans();
  }

  private logs(bean: Bean) {
    return this.state.ratings.filter((rating) => rating.bean === bean.id);
  }
  private scores(bean: Bean): Scores {
    const logs = this.logs(bean);
    return { mine: averageOf(logs.map((rating) => rating.mine)), quality: averageOf(logs.map(quality)), fit: averageOf(logs.map(score)) };
  }

  /** Predictions for every unrated bean, redone only when a rating or setting changes, not on each search. */
  private predict() {
    const { ratings, match, removed } = this.state;
    const key = JSON.stringify([ratings, match, removed]);
    if (this.learned?.key !== key) {
      const model = learn(ratings, this.beans, match);
      const unrated = this.beans.filter((bean) => this.scores(bean).fit === null);
      this.learned = { key, model, guesses: new Map(unrated.map((bean) => [bean.id, guess(bean, model)])) };
    }
    return this.learned;
  }

  private fillSelect(id: string, values: (string | undefined)[]) {
    const element = this.select(id);
    const current = element.value;
    const options = [...new Set(values.filter(Boolean))].sort();
    paint(element, [html`<option value="">All</option>`, ...options.map((value) => html`<option>${value}</option>`)]);
    element.value = current;
    if (element.selectedIndex < 0) element.value = "";
  }

  private drawBeans() {
    const { match } = this.state;
    const beans = this.beans;
    const { model, guesses } = this.predict();
    const learnedFrom = model.rated.length;
    const scores = new Map(beans.map((bean) => [bean.id, this.scores(bean)]));
    const isRated = (bean: Bean) => scores.get(bean.id)!.fit !== null;
    const fit = (bean: Bean) => scores.get(bean.id)!.fit ?? guesses.get(bean.id)?.v ?? -1;

    this.fillSelect("bean-roaster", beans.map((bean) => bean.roaster));
    this.fillSelect("bean-process", beans.map((bean) => bean.family));

    const query = this.value("bean-search").toLowerCase();
    const roaster = this.value("bean-roaster");
    const family = this.value("bean-process");
    const rated = this.value("bean-rated");
    const visible = beans.filter(
      (bean) =>
        (!roaster || bean.roaster === roaster) &&
        (!family || bean.family === family) &&
        (!rated || isRated(bean) === (rated === "yes")) &&
        (!query ||
          [bean.name, bean.roaster, bean.notes, bean.process, bean.region, bean.farm, bean.producer, bean.variety]
            .join(" ").toLowerCase().includes(query))
    );

    const order: Record<string, (a: Bean, b: Bean) => number> = {
      match: (a, b) => fit(b) - fit(a),
      score: (a, b) => (scores.get(b.id)!.mine ?? -1) - (scores.get(a.id)!.mine ?? -1),
      quality: (a, b) => (scores.get(b.id)!.quality ?? -1) - (scores.get(a.id)!.quality ?? -1),
      low: (a, b) => (unitPrice(a) ?? 1e12) - (unitPrice(b) ?? 1e12),
      high: (a, b) => (unitPrice(b) ?? -1) - (unitPrice(a) ?? -1),
      masl: (a, b) => topAltitude(b) - topAltitude(a),
      name: () => 0,
    };
    const by = order[this.value("bean-sort")] ?? order.name;
    visible.sort((a, b) => by(a, b) || a.name.localeCompare(b.name));

    const ratedCount = beans.filter(isRated).length;
    this.find("bean-count").textContent =
      `${beans.length} beans` +
      (this.online ? `, ${ratedCount} rated` : ". Scores can't be loaded right now.") +
      (visible.length < beans.length ? ` / showing ${visible.length}` : "");
    this.find("match-explainer").textContent =
      (learnedFrom < 2
        ? "Once two coffees are rated, every other bean gets a predicted score. "
        : `Learned from ${learnedFrom} rated coffees, and recalculated each time I rate one. `) +
      "A bean scores high when it resembles coffees I scored high: tasting notes are compared by flavour, so raspberry counts as close to strawberry and far from chocolate, and the first notes on a bag count a bit more. "
      + "My ratings also decide whether notes, process, altitude, country or roaster matters most. "
      + `Confidence is Low until I have rated ${FROM_MEDIUM} coffees, and High needs at least ${FROM_HIGH}. After that it depends on how many similar coffees I have rated, and how well they agree. My own score always replaces a prediction, and only my score teaches it. Until an older coffee has one, its Quality stands in.`;
    const favourites = favouriteNotes(model);
    this.find("favourite-notes").hidden = !favourites.length;
    paint(this.find("favourite-notes").querySelector("ul")!, favourites.map((note) => html`<li>${note}</li>`));
    const settings = this.root.querySelector("#match-settings");
    if (settings) paint(settings, FEATURES.map(([id, label]) => html`<li>${label} ×${match[id]}</li>`));
    const high = (by: "mine" | "quality") => (bean: Bean) => (scores.get(bean.id)![by] ?? 0) >= MAP_FROM;
    const goBy = this.mapBy ?? (beans.some(high("mine")) ? "mine" : "quality");
    this.root.querySelectorAll<HTMLElement>("[data-by]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.by === goBy)));
    this.find("map-points").dataset.shows = goBy;
    this.onMap = visible.filter(high(goBy));
    this.drawMap();
    if (this.opened && this.find<HTMLDialogElement>("bean-dialog").open) this.openBean(this.opened);

    const shown = this.showMap ? this.onMap : visible;
    const empty = this.find("bean-empty");
    empty.hidden = shown.length > 0;
    empty.textContent = this.showMap ? `No coffee with ${goBy === "mine" ? "my score" : "Quality"} at ${MAP_FROM.toFixed(2)} or higher matches these filters.` : "No bean matches these filters.";
    paint(this.find("bean-list"), visible.map((bean) => this.beanCard(bean)));
  }

  /** Tasting notes pop up on hover (see coffee.css). A click or tap pins them, for touch and keyboard. */
  private watchNotes() {
    const place = (notes: HTMLElement) => {
      const panel = notes.querySelector<HTMLElement>(".coffee-notes-panel")!;
      notes.classList.toggle("is-below", notes.getBoundingClientRect().top - panel.offsetHeight < 80);
    };
    const pin = (target: Element | null) =>
      this.root.querySelectorAll<HTMLElement>(".coffee-tasting").forEach((notes) => {
        const open = notes === target;
        notes.classList.toggle("is-open", open);
        notes.querySelector("button")!.setAttribute("aria-expanded", String(open));
      });
    this.root.addEventListener("pointerover", (event) => {
      const notes = (event.target as Element).closest<HTMLElement>(".coffee-tasting");
      if (notes && !notes.contains(event.relatedTarget as Node | null)) place(notes);
    });
    this.root.addEventListener("click", (event) => {
      const target = event.target as Element;
      const notes = target.closest<HTMLElement>(".coffee-tasting");
      if (notes && target.closest(".coffee-notes-panel")) return;
      if (notes) place(notes);
      pin(notes?.classList.contains("is-open") ? null : notes);
    });
    this.root.addEventListener("keydown", (event) => {
      if (event.key === "Escape") pin(null);
    });
  }

  private photo(bean: Bean) {
    if (bean.img && this.photos.has(bean.img)) {
      return html`<img src="/tools/coffee/img/${bean.img}" alt="Bag of ${bean.name}" loading="lazy" decoding="async" />`;
    }
    const initials = bean.name.split(/\s+/).filter((word) => /^[A-Za-z0-9]/.test(word)).slice(0, 2).map((word) => word[0]).join("");
    return html`<div class="coffee-placeholder" aria-hidden="true"><b>${initials}</b></div>`;
  }

  private logo(bean: Bean) {
    const src = roasterLogos[bean.roaster];
    return src && html`<img class="coffee-logo" src="${src}" alt="${bean.roaster} logo" decoding="async" />`;
  }

  private bars(rating: Rating) {
    const scored = ASPECTS.filter(([id]) => rating.r[id] > 0);
    if (!scored.length) return "";
    return html`<ul class="coffee-bars">${scored.map(([id, label]) => html`<li><span>${label}</span><i style="--value:${rating.r[id] * 20}%"></i><b>${rating.r[id]}</b></li>`)}</ul>`;
  }

  /** My score and Quality, at the same size. */
  private pair({ mine, quality }: Scores) {
    return html`<dl class="coffee-scores">
      <div class="is-mine"><dt>My score</dt><dd>${mine?.toFixed(2) ?? "–"}</dd></div>
      <div><dt>Quality</dt><dd>${quality?.toFixed(2) ?? "–"}</dd></div>
    </dl>`;
  }

  private popup(label: string, content: Markup | Markup[]) {
    return html`<div class="coffee-tasting">
      <button type="button" aria-expanded="false">${label}</button>
      <div class="coffee-notes-panel">${content}</div>
    </div>`;
  }

  private why(guessed: Guess) {
    return html`<div>
      <p class="coffee-why">A guess at my score, not a tasting. ${guessed.confidence} confidence.</p>
      <p class="coffee-why">Most like ${guessed.top.name}, which got ${guessed.top.s.toFixed(2)}.</p>
    </div>`;
  }

  private tasting(ratings: Rating[]) {
    return ratings.map((rating) => {
      const rated = quality(rating);
      return html`<div data-rating="${rating.id}">
        ${ratings.length > 1 && html`<p class="coffee-why">My score ${rating.mine ? rating.mine.toFixed(2) : "–"} / Quality ${rated?.toFixed(2) ?? "–"}</p>`}
        ${this.bars(rating)}
        ${rated !== null && !hasQuality(rating) && html`<p class="coffee-why">This Quality is from my first form, which also counted fruitiness and bitterness.</p>`}
        ${rating.notes && html`<p class="coffee-say">${rating.notes}</p>`}
        ${rating.recipe && html`<p class="coffee-why">Recipe: ${rating.recipe}</p>`}
        ${rating.again && html`<p class="coffee-why">Buy again: ${rating.again.toLowerCase()}</p>`}
        <p class="coffee-why">${[rating.how, rating.served, rating.price && `Paid ${rupiah(+rating.price)} per 100 g`, niceDate(rating.date)].filter(Boolean).join(" / ")}</p>
        ${this.owner && html`<div class="coffee-actions">${this.owner.ratingActions(rating)}</div>`}
      </div>`;
    });
  }

  /** Everything a shopper rarely needs. */
  private details(bean: Bean) {
    const rows = [
      ["Altitude", bean.masl && `${bean.masl} masl`],
      ["Region", bean.region],
      ["Farm", bean.farm],
      ["Producer", bean.producer],
      ["Variety", bean.variety],
      ...packs(bean).map((pack) => [`${+pack.g} g`, rupiah(pack.p)]),
    ].filter(([, value]) => value);
    const remove = this.owner?.removeAction(bean);
    if (!rows.length && !remove) return null;
    return html`<div>
      ${rows.length > 0 && html`<dl>${rows.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`}
      ${remove && html`<div class="coffee-actions">${remove}</div>`}
    </div>`;
  }

  private foot(bean: Bean) {
    const big = biggestPack(bean);
    const shop = /^https:\/\//.test(bean.url ?? "") ? bean.url : "";
    return html`<div class="coffee-foot">
      <div class="coffee-price">
        ${big
          ? html`<p><b>${rupiah(unitPrice(bean)!)}</b> <span>per 100 g</span></p>
            <p class="coffee-why coffee-pack">${+big.g === 100 ? "Price of the 100 g pack" : `Buying the ${+big.g} g pack at ${rupiah(big.p)}`}</p>`
          : html`<p class="coffee-why">No price listed</p>`}
      </div>
      <div class="coffee-actions">
        ${shop && html`<a class="inline-link" href="${shop}" target="_blank" rel="noopener"><span>Shop<i> page</i></span> <b>↗</b></a>`}
        ${this.owner?.beanActions(bean, this.logs(bean))}
      </div>
    </div>`;
  }

  /** On top of the photo: the prediction, in a color for how sure it is. */
  private badge(bean: Bean, scores: Scores) {
    if (scores.fit !== null) return "";
    const guessed = this.predict().guesses.get(bean.id);
    if (guessed) return html`<strong class="is-${guessed.confidence.toLowerCase()}">Predicted ~${guessed.v.toFixed(1)}<small>${guessed.confidence} confidence</small></strong>`;
    return html`<strong>${this.logs(bean).length ? "Needs my score" : "Not rated"}</strong>`;
  }

  // The big pop-up

  private watchBeans() {
    const dialog = this.find<HTMLDialogElement>("bean-dialog");
    this.root.addEventListener("click", (event) => {
      const target = event.target as Element;
      if (target === dialog || target.closest("[data-close]")) return dialog.close();
      const id = target.closest<HTMLElement>("[data-open]")?.dataset.open
        // Anywhere on a card, except its links, buttons and small pop-ups, or while selecting text.
        ?? (target.closest("a, button, .coffee-tasting") || String(getSelection()) ? "" : target.closest<HTMLElement>(".coffee-card")?.dataset.bean);
      const bean = this.beans.find((item) => item.id === id);
      if (!bean || this.root.querySelector(".coffee-tasting.is-open")) return;
      this.openBean(bean);
      dialog.scrollTop = 0;
    }, true);
  }

  closeBean() {
    this.find<HTMLDialogElement>("bean-dialog").close();
  }

  private openBean(bean: Bean) {
    const dialog = this.find<HTMLDialogElement>("bean-dialog");
    const scores = this.scores(bean);
    const logs = this.logs(bean);
    const guessed = scores.fit === null && !logs.length ? this.predict().guesses.get(bean.id) : null;
    const details = this.details(bean);
    this.opened = bean;
    paint(dialog, html`<div class="coffee-bean">
      <button type="button" class="coffee-close" data-close aria-label="Close">×</button>
      <div class="coffee-bean-side">
        <div class="coffee-photo">${this.photo(bean)}${this.logo(bean)}${this.badge(bean, scores)}${bean.stock && html`<span>${bean.stock}</span>`}</div>
        ${scores.fit !== null && this.pair(scores)}
        ${this.foot(bean)}
      </div>
      <div class="coffee-bean-body">
        <p class="coffee-meta">${[bean.roaster, bean.series].filter(Boolean).join(" / ")}</p>
        <h2 id="bean-title">${bean.name}</h2>
        <p class="coffee-notes">${bean.notes}</p>
        ${bean.process && html`<p class="coffee-why">${bean.process}</p>`}
        ${logs.length > 0 && html`<section><h3>My tasting notes</h3>${this.tasting(logs)}</section>`}
        ${guessed && html`<section><h3>Why this prediction</h3>${this.why(guessed)}</section>`}
        ${details && html`<section><h3>Details</h3>${details}</section>`}
      </div>
    </div>`);
    if (!dialog.open) dialog.showModal();
  }

  // The map

  private watchMap() {
    const buttons = this.root.querySelectorAll<HTMLButtonElement>("[data-view]");
    buttons.forEach((button) => button.addEventListener("click", () => {
      this.showMap = button.dataset.view === "map";
      buttons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
      this.find("bean-list").hidden = this.showMap;
      this.find("bean-legend").hidden = this.showMap;
      this.find("bean-map").hidden = !this.showMap;
      this.drawBeans();
    }));
    this.root.querySelectorAll<HTMLButtonElement>("[data-by]").forEach((button) => button.addEventListener("click", () => {
      this.mapBy = button.dataset.by as "mine" | "quality";
      this.drawBeans();
    }));
    // The coffees keep their size when the map shrinks, so what overlaps changes with it.
    new ResizeObserver(() => this.drawMap()).observe(this.find("map-area"));
  }

  /** Where I put the coffee last, or a guess from its bag. */
  spotOf(bean: Bean): Spot {
    const placed = this.logs(bean).filter((rating) => rating.spot).sort((a, b) => b.at - a.at)[0];
    return placed?.spot ?? place(bean);
  }

  private drawMap() {
    const area = this.find("map-area");
    if (!this.showMap || !area.clientWidth) return;
    const size = parseFloat(getComputedStyle(area).getPropertyValue("--point")) * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const centres = this.onMap.map((bean) => this.spotOf(bean)).map(([x, y]): Spot => [50 + x * 50, 50 - y * 50]);
    // The name under each photo needs some room too.
    const places = spread(centres, (size * 1.1 / area.clientWidth) * 100, (size * 1.45 / area.clientHeight) * 100);
    const by = this.find("map-points").dataset.shows as "mine" | "quality";
    paint(this.find("map-points"), this.onMap.map((bean, i) => html`<li style="left:${places[i][0]}%;top:${places[i][1]}%">
      <button type="button" data-open="${bean.id}"><span class="coffee-point-photo">${this.photo(bean)}<b>${this.scores(bean)[by]!.toFixed(2)}</b></span><span>${bean.name}</span></button>
    </li>`));
  }

  private beanCard(bean: Bean) {
    const scores = this.scores(bean);
    const logs = this.logs(bean);
    const guessed = logs.length ? null : this.predict().guesses.get(bean.id);
    const said = [...logs].sort((a, b) => b.at - a.at).find((rating) => rating.notes)?.notes;
    const mark = roasterLogos[bean.roaster];
    const details = this.details(bean);

    return html`<li class="coffee-card" data-bean="${bean.id}">
      <div class="coffee-photo">${this.photo(bean)}${this.logo(bean)}${this.badge(bean, scores)}${bean.stock && html`<span>${bean.stock}</span>`}${scores.fit !== null && this.pair(scores)}</div>
      <div class="coffee-card-body">
        <div class="coffee-head">
          <p class="coffee-meta">${mark && html`<img src="${mark}" alt="" decoding="async" />`}<span>${[bean.roaster, bean.series].filter(Boolean).join(" / ")}</span></p>
          <h2><button type="button" data-open="${bean.id}">${bean.name}</button></h2>
          <p class="coffee-notes">${bean.notes}</p>
          ${bean.process && html`<p class="coffee-why">${bean.process}</p>`}
        </div>
        ${said && html`<blockquote class="coffee-quote">${said}</blockquote>`}
        <div class="coffee-popups">
          ${logs.length > 0 && this.popup("My tasting notes", this.tasting(logs))}
          ${guessed && this.popup("Why this score", this.why(guessed))}
          ${details && this.popup("Details", details)}
        </div>
        ${this.foot(bean)}
      </div>
    </li>`;
  }
}
