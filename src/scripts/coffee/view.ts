import { html, paint } from "./html";
import type { Markup } from "./html";
import {
  ASPECTS, DEFAULT_MATCH, DEFAULT_WEIGHTS, FEATURES,
  biggestPack, guess, isFull, learn, packs, score, topAltitude, unitPrice,
} from "./match";
import type { Guess } from "./match";
import { roasterLogos } from "../../data/coffee/logos";
import type { Aspect, Bean, MatchSettings, Rating, Weights } from "./types";

export type State = { ratings: Rating[]; weights: Weights; match: MatchSettings; removed: Record<string, 1> };

/** Extra controls the owner module adds. Visitors never load that module, so this stays null for them. */
export type OwnerControls = {
  beanActions: (bean: Bean, logged: boolean) => Markup;
  ratingActions: (rating: Rating, ranked: boolean) => Markup;
};

const rupiah = (value: number) => `Rp${Math.round(value).toLocaleString("id-ID")}`;
const niceDate = (value?: string) => {
  const [year, month, day] = String(value || "").split("-").map(Number);
  return year && month && day
    ? new Date(year, month - 1, day).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
};

export class CoffeeView {
  state: State = { ratings: [], weights: { ...DEFAULT_WEIGHTS }, match: { ...DEFAULT_MATCH }, removed: {} };
  owner: OwnerControls | null = null;
  /** False when the API could not be reached: beans still show, without scores. */
  online = false;

  readonly root: HTMLElement;
  private readonly catalog: Bean[];
  private readonly photos: Set<string>;

  constructor(root: HTMLElement, catalog: Bean[], photos: string[]) {
    this.root = root;
    this.catalog = catalog;
    this.photos = new Set(photos);

    this.select("rank-by").insertAdjacentHTML(
      "beforeend",
      ASPECTS.map(([id, label]) => `<option value="${id}">${label}</option>`).join("") + '<option value="new">Newest first</option>'
    );
    for (const id of ["bean-search", "bean-roaster", "bean-process", "bean-rated", "bean-sort"]) {
      this.find(id).addEventListener("input", () => this.drawBeans());
    }
    for (const id of ["rank-by", "rank-search"]) this.find(id).addEventListener("input", () => this.drawRatings());
    root.querySelectorAll<HTMLButtonElement>("[data-coffee-tab]").forEach((tab) =>
      tab.addEventListener("click", () => this.show(tab.dataset.coffeeTab!))
    );
    this.show(/^#(log|ranking)$/.test(location.hash) ? "log" : "beans", false);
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

  show(tab: string, remember = true) {
    this.root.querySelectorAll<HTMLButtonElement>("[data-coffee-tab]").forEach((button) => {
      const active = button.dataset.coffeeTab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    this.root.querySelectorAll<HTMLElement>("[data-coffee-view]").forEach((view) => {
      view.hidden = view.dataset.coffeeView !== tab;
    });
    // Keep Astro's own history state so its back/forward handling still works.
    if (remember) history.replaceState(history.state, "", `#${tab}`);
  }

  draw() {
    this.drawBeans();
    this.drawRatings();
  }

  private logs(bean: Bean) {
    return this.state.ratings.filter((rating) => rating.bean === bean.id);
  }
  private myScore(bean: Bean) {
    const scores = this.logs(bean).filter(isFull).map((rating) => score(rating, this.state.weights));
    return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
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
    const { ratings, weights, match } = this.state;
    const beans = this.beans;
    const model = learn(ratings, beans, weights);
    const guesses = new Map(beans.map((bean) => [bean.id, guess(bean, model, match)]));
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
      (model.length < 2
        ? "Once two coffees are rated, every other bean gets a predicted score. "
        : `Learned from ${model.length} rated coffees, and recalculated each time I rate one. `) +
      "A bean scores high when it resembles coffees I scored high. My own score always replaces the prediction.";
    const settings = this.root.querySelector("#match-settings");
    if (settings) paint(settings, FEATURES.map(([id, label]) => html`<li>${label} ×${match[id]}</li>`));

    const empty = this.find("bean-empty");
    empty.hidden = visible.length > 0;
    empty.textContent = "No bean matches these filters.";
    paint(this.find("bean-list"), visible.map((bean) => this.beanCard(bean, mine.get(bean.id) ?? null, guesses.get(bean.id) ?? null)));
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

  private beanCard(bean: Bean, mine: number | null, predicted: Guess | null) {
    const logged = this.logs(bean).length > 0;
    const guessed = mine === null ? predicted : null;
    const badge =
      mine !== null ? html`<strong class="is-rated">${mine.toFixed(1)} / 5</strong>`
      : guessed ? html`<strong>Predicted ${guessed.v.toFixed(1)}</strong>`
      : html`<strong>${logged ? "Needs scores" : "Not rated"}</strong>`;
    const specs = [
      ["Process", bean.process],
      ["Altitude", bean.masl && `${bean.masl} masl`],
      ["Region", bean.region],
      ["Farm", bean.farm],
      ["Producer", bean.producer],
      ["Variety", bean.variety],
    ].filter(([, value]) => value);
    const lowered = guessed?.why.map((tag) => (tag === "tea" ? "tea or herb" : tag)).join(" and ");
    const big = biggestPack(bean);
    const hundred = packs(bean).find((pack) => +pack.g === 100);
    const shop = /^https:\/\//.test(bean.url ?? "") ? bean.url : "";

    return html`<li class="coffee-card" data-bean="${bean.id}">
      <div class="coffee-photo">${this.photo(bean)}${this.logo(bean)}${badge}${bean.stock && html`<span>${bean.stock}</span>`}</div>
      <div class="coffee-card-body">
        <p class="coffee-meta">${[bean.roaster, bean.series].filter(Boolean).join(" / ")}</p>
        <h2>${bean.name}</h2>
        <p class="coffee-notes">${bean.notes}</p>
        ${guessed && html`<p class="coffee-why">Most like ${guessed.top.name}, which I gave ${guessed.top.s.toFixed(1)}.${lowered && ` Lowered for ${lowered} notes.`}</p>`}
        <dl>${specs.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>
        <div class="coffee-price">
          ${big
            ? html`<p><b>${rupiah(unitPrice(bean)!)}</b> per 100 g</p>
              <p class="coffee-why">${+big.g === 100 ? "Price of the 100 g pack" : `Buying the ${+big.g} g pack at ${rupiah(big.p)}`}</p>
              ${hundred && hundred !== big && html`<p>100 g pack: <strong>${rupiah(hundred.p)}</strong></p>`}`
            : html`<p class="coffee-why">No price listed</p>`}
        </div>
        <div class="coffee-actions">
          ${shop && html`<a class="inline-link" href="${shop}" target="_blank" rel="noopener">Shop page <b>↗</b></a>`}
          ${this.owner?.beanActions(bean, logged)}
        </div>
      </div>
    </li>`;
  }

  private ratingMeta(rating: Rating) {
    return [
      rating.roaster, rating.process, rating.how, rating.served,
      rating.price && `${rupiah(+rating.price)} per 100 g`,
      niceDate(rating.date),
    ].filter(Boolean).join(" / ");
  }

  private drawRatings() {
    const { ratings, weights } = this.state;
    const query = this.value("rank-search").toLowerCase();
    const by = this.value("rank-by");
    const hits = ratings.filter(
      (rating) => !query || [rating.name, rating.roaster, rating.process, rating.bag, rating.notes].join(" ").toLowerCase().includes(query)
    );
    const overall = (rating: Rating) => score(rating, weights);
    const key = (rating: Rating) => (by === "all" ? overall(rating) : by === "new" ? 0 : rating.r[by as Aspect]);
    const ranked = hits.filter(isFull).sort((a, b) =>
      by === "new"
        ? (b.date || "").localeCompare(a.date || "") || b.at - a.at
        : key(b) - key(a) || overall(b) - overall(a) || a.name.localeCompare(b.name)
    );

    let rank = 0;
    let last = "";
    paint(this.find("rank-list"), ranked.map((rating, index) => {
      const current = key(rating).toFixed(4);
      if (by === "new" || current !== last) {
        rank = index + 1;
        last = current;
      }
      return html`<li data-rating="${rating.id}">
        <span class="coffee-rank">${String(rank).padStart(2, "0")}</span>
        <div class="coffee-rank-head"><h3>${rating.name}</h3><p class="coffee-meta">${this.ratingMeta(rating)}</p></div>
        <p class="coffee-score"><b>${overall(rating).toFixed(1)}</b><small>out of 5</small></p>
        <div class="coffee-rank-body">
          <div class="coffee-bars">${ASPECTS.map(([id, label]) => html`<div class="${by === id && "is-active"}"><span>${label} ${rating.r[id]}</span><i style="--value:${rating.r[id] * 20}%"></i></div>`)}</div>
          ${rating.notes && html`<p class="coffee-say">${rating.notes}</p>`}
          ${rating.bag && html`<p class="coffee-why">Bag says: ${rating.bag}</p>`}
          ${rating.recipe && html`<p class="coffee-why">Recipe: ${rating.recipe}</p>`}
          ${rating.again && html`<p class="coffee-why">Buy again: ${rating.again.toLowerCase()}</p>`}
          ${this.owner && html`<div class="coffee-actions">${this.owner.ratingActions(rating, true)}</div>`}
        </div>
      </li>`;
    }));

    const waiting = hits.filter((rating) => !isFull(rating));
    this.find("rank-waiting").hidden = !waiting.length;
    paint(this.find("waiting-list"), waiting.map((rating) => html`<li data-rating="${rating.id}">
      <div><h3>${rating.name}</h3><p class="coffee-meta">${this.ratingMeta(rating)}</p>${rating.notes && html`<p class="coffee-say">${rating.notes}</p>`}</div>
      ${this.owner && html`<div class="coffee-actions">${this.owner.ratingActions(rating, false)}</div>`}
    </li>`));

    const settings = this.root.querySelector("#weight-settings");
    if (settings) paint(settings, ASPECTS.map(([id, label]) => html`<li>${label} ×${weights[id]}</li>`));

    const empty = this.find("rank-empty");
    empty.hidden = ranked.length > 0;
    empty.textContent = !this.online
      ? "My ratings can't be loaded right now. Reload the page to try again."
      : query && !hits.length ? "No coffee matches that search." : "Nothing ranked yet.";
  }
}
