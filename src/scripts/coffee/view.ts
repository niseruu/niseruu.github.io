import { html, paint } from "./html";
import type { Markup } from "./html";
import {
  ASPECTS, DEFAULT_MATCH, FEATURES, FROM_HIGH, FROM_MEDIUM,
  biggestPack, favouriteNotes, flipBitter, guess, isFull, isRated, learn, learnTaste, packs, score, suggest, topAltitude, unitPrice,
} from "./match";
import type { Guess, Model, Taste } from "./match";
import { roasterLogos } from "../../data/coffee/logos";
import type { Aspect, Bean, MatchSettings, Rating } from "./types";

export type State = { ratings: Rating[]; match: MatchSettings; removed: Record<string, 1> };

/** Extra controls the owner module adds. Visitors never load that module, so this stays null for them. */
export type OwnerControls = {
  beanActions: (bean: Bean, logs: Rating[]) => Markup;
  removeAction: (bean: Bean) => Markup;
  ratingActions: (rating: Rating) => Markup;
};

const rupiah = (value: number) => `Rp${Math.round(value).toLocaleString("id-ID")}`;
const niceDate = (value?: string) => {
  const [year, month, day] = String(value || "").split("-").map(Number);
  return year && month && day
    ? new Date(year, month - 1, day).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
};

export class CoffeeView {
  state: State = { ratings: [], match: { ...DEFAULT_MATCH }, removed: {} };
  owner: OwnerControls | null = null;
  /** False when the API could not be reached: beans still show, without scores. */
  online = false;

  readonly root: HTMLElement;
  private readonly catalog: Bean[];
  private readonly photos: Set<string>;
  private learned: { key: string; model: Model; taste: Taste; guesses: Map<string, Guess | null> } | null = null;

  constructor(root: HTMLElement, catalog: Bean[], photos: string[]) {
    this.root = root;
    this.catalog = catalog;
    this.photos = new Set(photos);

    for (const id of ["bean-search", "bean-roaster", "bean-process", "bean-rated", "bean-sort"]) {
      this.find(id).addEventListener("input", () => this.drawBeans());
    }
    this.watchNotes();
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
  private myScore(bean: Bean) {
    const scores = this.logs(bean).filter(isRated).map(score);
    return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  }

  /** Predictions for every unrated bean, redone only when a rating or setting changes, not on each search. */
  private predict() {
    const { ratings, match, removed } = this.state;
    const key = JSON.stringify([ratings, match, removed]);
    if (this.learned?.key !== key) {
      const model = learn(ratings, this.beans, match);
      const unrated = this.beans.filter((bean) => this.myScore(bean) === null);
      this.learned = { key, model, taste: learnTaste(ratings), guesses: new Map(unrated.map((bean) => [bean.id, guess(bean, model)])) };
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
    const { model, taste, guesses } = this.predict();
    const learnedFrom = model.rated.length;
    const mine = new Map(beans.map((bean) => [bean.id, this.myScore(bean)]));
    const fit = (bean: Bean) => mine.get(bean.id) ?? guesses.get(bean.id)?.v ?? -1;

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
        (!rated || (mine.get(bean.id) !== null) === (rated === "yes")) &&
        (!query ||
          [bean.name, bean.roaster, bean.notes, bean.process, bean.region, bean.farm, bean.producer, bean.variety]
            .join(" ").toLowerCase().includes(query))
    );

    const order: Record<string, (a: Bean, b: Bean) => number> = {
      match: (a, b) => fit(b) - fit(a),
      score: (a, b) => (mine.get(b.id) ?? -1) - (mine.get(a.id) ?? -1),
      low: (a, b) => (unitPrice(a) ?? 1e12) - (unitPrice(b) ?? 1e12),
      high: (a, b) => (unitPrice(b) ?? -1) - (unitPrice(a) ?? -1),
      masl: (a, b) => topAltitude(b) - topAltitude(a),
      name: () => 0,
    };
    const by = order[this.value("bean-sort")] ?? order.name;
    visible.sort((a, b) => by(a, b) || a.name.localeCompare(b.name));

    const ratedCount = beans.filter((bean) => mine.get(bean.id) !== null).length;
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
      + `Confidence is Low until I have rated ${FROM_MEDIUM} coffees, and High needs at least ${FROM_HIGH}. After that it depends on how many similar coffees I have rated, and how well they agree. My own score always replaces a prediction.`;
    const favourites = favouriteNotes(model);
    this.find("favourite-notes").hidden = !favourites.length;
    paint(this.find("favourite-notes").querySelector("ul")!, favourites.map((note) => html`<li>${note}</li>`));
    const settings = this.root.querySelector("#match-settings");
    if (settings) paint(settings, FEATURES.map(([id, label]) => html`<li>${label} ×${match[id]}</li>`));
    this.find("taste-explainer").textContent =
      taste.from < 20
        ? `Still learning, from ${taste.from} of the 20 or so coffees it needs with both my score and all five aspects. They all start equal at ×1, with bitterness as a minus.`
        : `Learned from ${taste.from} coffees that have both my score and all five aspects.`;
    // Bitterness is stored the other way round, so what it adds to my score flips with it.
    paint(this.find("taste-weights"), ASPECTS.map(([id, label]) => {
      const weight = (id === "clean" ? -1 : 1) * taste.weights[id];
      return html`<li>${label} ×${(Math.round(weight * 10) / 10 || 0).toFixed(1).replace("-", "−")}</li>`;
    }));

    const empty = this.find("bean-empty");
    empty.hidden = visible.length > 0;
    empty.textContent = "No bean matches these filters.";
    paint(this.find("bean-list"), visible.map((bean) => this.beanCard(bean, mine.get(bean.id) ?? null, guesses.get(bean.id) ?? null)));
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

  private bars(scores: Record<Aspect, number>, digits = 2) {
    return html`<ul class="coffee-bars">${ASPECTS.map(([id, label]) => [label, flipBitter(id, scores[id])] as const).map(([label, value]) => html`<li><span>${label}</span><i style="--value:${value * 20}%"></i><b>${Number.isInteger(value) && digits === 2 ? value : value.toFixed(digits)}</b></li>`)}</ul>`;
  }

  /** What I'd probably taste in a coffee I haven't rated, in the same pop-up as my own notes. */
  private expected(guessed: Guess) {
    return html`<div class="coffee-tasting">
      <button type="button" aria-expanded="false">Predicted taste</button>
      <div class="coffee-notes-panel"><div>
        ${this.bars(guessed.r, 1)}
        <p class="coffee-why">A guess from my ratings, not a tasting. ${guessed.confidence} confidence.</p>
        <p class="coffee-why">Most like ${guessed.top.name}, which I gave ${guessed.top.s.toFixed(2)}.</p>
      </div></div>
    </div>`;
  }

  private tasting(ratings: Rating[]) {
    if (!ratings.length) return "";
    return html`<div class="coffee-tasting">
      <button type="button" aria-expanded="false">My tasting notes</button>
      <div class="coffee-notes-panel">${ratings.map((rating) => html`<div data-rating="${rating.id}">
        ${rating.mine > 0 && html`<p class="coffee-mine">My score <b>${rating.mine.toFixed(2)}</b></p>`}
        ${isFull(rating) && this.bars(rating.r)}
        ${isFull(rating) && html`<p class="coffee-why">${rating.mine > 0 ? `The aspects alone suggest ${suggest(rating.r, this.predict().taste).toFixed(2)}.` : "The score is the average of these, until I add my own."}</p>`}
        ${rating.notes && html`<p class="coffee-say">${rating.notes}</p>`}
        ${rating.recipe && html`<p class="coffee-why">Recipe: ${rating.recipe}</p>`}
        ${rating.again && html`<p class="coffee-why">Buy again: ${rating.again.toLowerCase()}</p>`}
        <p class="coffee-why">${[rating.how, rating.served, rating.price && `Paid ${rupiah(+rating.price)} per 100 g`, niceDate(rating.date)].filter(Boolean).join(" / ")}</p>
        ${this.owner && html`<div class="coffee-actions">${this.owner.ratingActions(rating)}</div>`}
      </div>`)}</div>
    </div>`;
  }

  /** Everything a shopper rarely needs, one tap away. */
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
    if (!rows.length && !remove) return "";
    return html`<div class="coffee-tasting">
      <button type="button" aria-expanded="false">Details</button>
      <div class="coffee-notes-panel"><div>
        ${rows.length > 0 && html`<dl>${rows.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`}
        ${remove && html`<div class="coffee-actions">${remove}</div>`}
      </div></div>
    </div>`;
  }

  private beanCard(bean: Bean, mine: number | null, predicted: Guess | null) {
    const logs = this.logs(bean);
    const logged = logs.length > 0;
    const guessed = mine === null ? predicted : null;
    // Predictions show 1 decimal and a color for how sure they are. Only my own scores get 2 decimals.
    const badge =
      mine !== null ? html`<strong class="is-rated">${mine.toFixed(2)} / 5</strong>`
      : guessed ? html`<strong class="is-${guessed.confidence.toLowerCase()}">Predicted ~${guessed.v.toFixed(1)}<small>${guessed.confidence} confidence</small></strong>`
      : html`<strong>${logged ? "Needs my score" : "Not rated"}</strong>`;
    const said = [...logs].sort((a, b) => b.at - a.at).find((rating) => rating.notes)?.notes;
    const big = biggestPack(bean);
    const mark = roasterLogos[bean.roaster];
    const shop = /^https:\/\//.test(bean.url ?? "") ? bean.url : "";

    return html`<li class="coffee-card" data-bean="${bean.id}">
      <div class="coffee-photo">${this.photo(bean)}${this.logo(bean)}${badge}${bean.stock && html`<span>${bean.stock}</span>`}</div>
      <div class="coffee-card-body">
        <div class="coffee-head">
          <p class="coffee-meta">${mark && html`<img src="${mark}" alt="" decoding="async" />`}<span>${[bean.roaster, bean.series].filter(Boolean).join(" / ")}</span></p>
          <h2>${bean.name}</h2>
          <p class="coffee-notes">${bean.notes}</p>
          ${bean.process && html`<p class="coffee-why">${bean.process}</p>`}
        </div>
        ${said && html`<blockquote class="coffee-quote">${said}</blockquote>`}
        <div class="coffee-popups">
          ${guessed && !logged ? this.expected(guessed) : this.tasting(logs)}
          ${this.details(bean)}
        </div>
        <div class="coffee-foot">
          <div class="coffee-price">
            ${big
              ? html`<p><b>${rupiah(unitPrice(bean)!)}</b> <span>per 100 g</span></p>
                <p class="coffee-why coffee-pack">${+big.g === 100 ? "Price of the 100 g pack" : `Buying the ${+big.g} g pack at ${rupiah(big.p)}`}</p>`
              : html`<p class="coffee-why">No price listed</p>`}
          </div>
          <div class="coffee-actions">
            ${shop && html`<a class="inline-link" href="${shop}" target="_blank" rel="noopener"><span>Shop<i> page</i></span> <b>↗</b></a>`}
            ${this.owner?.beanActions(bean, logs)}
          </div>
        </div>
      </div>
    </li>`;
  }
}
