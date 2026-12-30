// Loaded only after the server confirms the owner session. Visitors never download this file,
// and the server checks the session again on every write.
import { html, paint } from "./html";
import { ASPECTS, FEATURES, per100, score } from "./match";
import { place } from "./map";
import type { Bean, Rating } from "./types";
import type { CoffeeView } from "./view";

const API = "/api/coffee";
const CHOICES: Record<string, [string, string[]]> = {
  how: ["How I had it", ["Brewed", "Tasted"]],
  served: ["Served", ["Iced", "Hot"]],
  again: ["Would I buy it again?", ["Yes", "Maybe", "No"]],
};
const FIELDS = ["name", "roaster", "process", "notes", "bag", "recipe", "paid", "grams", "date"] as const;
/** Everything scored 1 to 5 in the form. */
const SCORES = ["mine", ...ASPECTS.map(([id]) => id)];
const PROCESSES = ["Natural", "Anaerobic natural", "Honey", "Anaerobic honey", "Washed", "Carbonic maceration", "Infused"];

async function send(method: string, path: string, body?: unknown) {
  let response: Response;
  try {
    response = await fetch(API + path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("The server can't be reached. Try again.");
  }
  const data = await response.json().catch(() => null);
  if (response.status === 401) throw new Error("Your session has ended. Log in again in another tab, then retry.");
  if (!response.ok) throw new Error(data?.error ?? "That did not work. Try again.");
  return data;
}

const pick = (name: string, legend: string, values: (string | number)[], ends?: [string, string]) => html`
  <fieldset class="coffee-pick">
    <legend>${legend}</legend>
    <div>${values.map((value) => html`<label><input type="radio" name="${name}" value="${value}" /><span>${value}</span></label>`)}${ends && html`<label class="coffee-decimals" hidden><b></b><input name="${name}-decimals" inputmode="numeric" maxlength="2" placeholder="00" aria-label="${legend}: decimals, optional" /></label>`}</div>
    ${ends && html`<p><span>${ends[0]}</span><span>${ends[1]}</span></p>`}
  </fieldset>`;

const slider = (name: string, label: string, low: string, high: string) => html`
  <label class="coffee-slider"><span>${label}</span><input type="range" name="${name}" min="-100" max="100" step="5" /><span><i>${low}</i><i>${high}</i></span></label>`;

const formMarkup = html`
  <form class="coffee-form" id="rating-form" autocomplete="off">
    <h2 id="form-title">Log a coffee</h2>
    <label class="coffee-field"><span>Coffee name</span><input name="name" required maxlength="120" placeholder="e.g. Gayo Honey Anaerobic 96H" /></label>
    <div class="coffee-pair">
      <label class="coffee-field"><span>Roaster</span><input name="roaster" maxlength="80" list="form-roasters" /></label>
      <label class="coffee-field"><span>Process</span><input name="process" maxlength="80" list="form-processes" /></label>
    </div>
    <datalist id="form-roasters"></datalist>
    <datalist id="form-processes">${PROCESSES.map((value) => html`<option>${value}</option>`)}</datalist>
    <div class="coffee-pair">${pick("how", ...CHOICES.how)}${pick("served", ...CHOICES.served)}</div>
    <p class="coffee-why"><b>Quality:</b> how good each one is, even if it's not my thing. 3 is fine, nothing special.</p>
    ${ASPECTS.map(([id, label, low, high]) => pick(id, label, [1, 2, 3, 4, 5], [low, high]))}
    <label class="coffee-field"><span>What I tasted</span><textarea name="notes" rows="3" maxlength="1500" placeholder="First sip, middle, finish"></textarea></label>
    <div class="coffee-pair">
      ${slider("spot-x", "What leads?", "Acidity", "Sweetness")}
      ${slider("spot-y", "How intense?", "Delicate", "Intense")}
    </div>
    ${pick("again", ...CHOICES.again)}
    <div class="coffee-mine-pick">${pick("mine", "My score", [1, 2, 3, 4, 5], ["Not for me", "Love it"])}
      <p class="coffee-why">How much I like it. Predictions learn only from this one.</p></div>
    <details class="coffee-details">
      <summary>Recipe, price and date</summary>
      <div>
        <label class="coffee-field"><span>Notes on the bag</span><input name="bag" maxlength="200" /></label>
        <div class="coffee-recipe">
          <label class="coffee-field" id="recipe-saved" hidden><span>Saved recipes</span><select></select></label>
          <label class="coffee-field"><span>Recipe</span><input name="recipe" maxlength="200" placeholder="20 g, 93°C, immersion, 175 g + 125 g ice" /></label>
          <button type="button" class="coffee-button" id="recipe-keep" hidden></button>
          <p class="coffee-why" id="recipe-message" role="status"></p>
        </div>
        <div class="coffee-pair">
          <label class="coffee-field"><span>Price paid (Rp)</span><input name="paid" inputmode="numeric" maxlength="12" aria-describedby="form-per" /></label>
          <label class="coffee-field"><span>For how many grams</span><input name="grams" inputmode="numeric" maxlength="7" aria-describedby="form-per" /></label>
        </div>
        <p class="coffee-why" id="form-per" aria-live="polite"></p>
        <label class="coffee-field"><span>Date (blank = today)</span><input name="date" type="date" /></label>
      </div>
    </details>
    <div class="coffee-actions">
      <button class="action-button action-button--dark" id="form-save"><span>Save coffee</span><b>↗</b></button>
      <button class="action-button" type="button" id="form-clear"><span>Cancel</span></button>
    </div>
    <p class="coffee-why" id="form-message" role="status"></p>
  </form>`;

export function enableOwner(view: CoffeeView) {
  const { root } = view;
  const slot = (selector: string) => root.querySelector<HTMLElement>(selector)!;

  slot(".coffee-filters").insertAdjacentHTML(
    "beforebegin",
    html`<div class="coffee-owner-bar"><span>OWNER SESSION</span>
      <div><button type="button" id="owner-export">Export JSON</button><button type="button" id="owner-logout">Log out</button></div></div>`.text
  );
  const dialog = document.createElement("dialog");
  dialog.className = "coffee-dialog";
  dialog.setAttribute("aria-labelledby", "form-title");
  dialog.setAttribute("data-lenis-prevent", "");
  paint(dialog, formMarkup);
  root.append(dialog);

  const toast = document.createElement("div");
  toast.className = "coffee-toast";
  toast.setAttribute("role", "status");
  toast.hidden = true;
  paint(toast, html`<span></span><button type="button">Undo</button>`);
  root.append(toast);
  const [toastText, toastUndo] = [...toast.children] as [HTMLElement, HTMLButtonElement];
  let undo: (() => Promise<void>) | undefined;
  let toastTimer = 0;
  const say = (message: string, action?: () => Promise<void>) => {
    clearTimeout(toastTimer);
    undo = action;
    toastText.textContent = message;
    toastUndo.hidden = !action;
    toast.hidden = false;
    toastTimer = window.setTimeout(() => (toast.hidden = true), 8000);
  };
  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      say((error as Error).message);
    }
  };
  toastUndo.addEventListener("click", () => {
    toast.hidden = true;
    if (undo) attempt(undo);
  });

  // Form
  const form = view.find<HTMLFormElement>("rating-form");
  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const radio = (name: string) => form.elements.namedItem(name) as RadioNodeList;
  const message = (text: string) => (view.find("form-message").textContent = text);
  // Each score is a whole number from the buttons plus up to 2 optional decimals: 4 and "25" is 4.25.
  // Only my own score can go past 5.
  const decimals = (name: string) => input(`${name}-decimals`);
  const showDecimals = () => {
    for (const name of SCORES) {
      const label = decimals(name).parentElement!;
      const { value } = radio(name);
      label.hidden = !value || (value === "5" && name !== "mine");
      label.firstElementChild!.textContent = `${value}.`;
      label.style.setProperty("--pick", value || "1");
    }
  };
  const readScore = (name: string) => (radio(name).value ? Number(`${radio(name).value}.${decimals(name).value || 0}`) : 0);
  const writeScore = (name: string, value: number) => {
    const [whole, rest] = value.toFixed(2).split(".");
    radio(name).value = whole === "0" ? "" : whole;
    decimals(name).value = rest === "00" ? "" : rest;
  };
  let editing = "";
  let bean = "";
  /** The two scores from the first form. The form no longer asks for them, but saving must keep them. */
  let first = { fruit: 0, clean: 0 };
  /** False while the sliders still show the guess from the bag, which is not saved. */
  let placed = false;

  const showPer100 = () => {
    const [paid, grams] = [input("paid").value, input("grams").value];
    const price = per100(paid, grams);
    view.find("form-per").textContent = price
      ? `= Rp${(+price).toLocaleString("id-ID")} per 100 g`
      : /[1-9]/.test(paid) ? "Add the grams to get the price per 100 g."
      : /[1-9]/.test(grams) ? "Add the price to get the price per 100 g."
      : "The price per 100 g is worked out from these two.";
  };
  // Saved recipes: pick one to fill the field. The button saves what is typed, or forgets it if already saved.
  const recipePicker = view.find("recipe-saved").querySelector("select")!;
  const recipeButton = view.find<HTMLButtonElement>("recipe-keep");
  const recipeMessage = (text: string) => (view.find("recipe-message").textContent = text);
  const showRecipes = () => {
    const { recipes } = view.state;
    const typed = input("recipe").value.trim();
    view.find("recipe-saved").hidden = !recipes.length;
    paint(recipePicker, [html`<option value="">Choose a recipe</option>`, ...recipes.map((recipe) => html`<option value="${recipe}">${recipe}</option>`)]);
    recipePicker.value = recipes.includes(typed) ? typed : "";
    recipeButton.hidden = !typed;
    recipeButton.textContent = recipes.includes(typed) ? "Forget this recipe" : "Save this recipe";
  };
  recipePicker.addEventListener("change", () => {
    if (recipePicker.value) input("recipe").value = recipePicker.value;
    recipeMessage("");
    showRecipes();
  });
  input("recipe").addEventListener("input", () => {
    recipeMessage("");
    showRecipes();
  });
  recipeButton.addEventListener("click", async () => {
    const typed = input("recipe").value.trim();
    const { recipes } = view.state;
    const saved = recipes.includes(typed);
    recipeButton.disabled = true;
    try {
      const list = saved ? recipes.filter((recipe) => recipe !== typed) : [...recipes, typed];
      view.state.recipes = (await send("PUT", "/settings/recipes", { list })).value.list;
      recipeMessage(saved ? "Recipe forgotten. Coffees logged with it keep it." : "Recipe saved. Pick it next time.");
    } catch (error) {
      recipeMessage((error as Error).message);
    }
    recipeButton.disabled = false;
    showRecipes();
  });

  const fill = (rating: Partial<Rating>, id = "", beanId = "") => {
    form.reset();
    editing = id;
    bean = beanId;
    // Older entries only hold a price per 100 g, so show that as 100 g bought.
    const data = rating.price && !rating.paid ? { ...rating, paid: rating.price, grams: "100" } : rating;
    for (const field of FIELDS) input(field).value = data[field] ?? "";
    for (const name of Object.keys(CHOICES)) radio(name).value = String(data[name as "how"] ?? "");
    writeScore("mine", data.mine ?? 0);
    for (const [aspect] of ASPECTS) writeScore(aspect, data.r?.[aspect] ?? 0);
    first = { fruit: data.r?.fruit ?? 0, clean: data.r?.clean ?? 0 };
    placed = !!data.spot;
    const [x, y] = data.spot ?? place(view.beans.find((item) => item.id === beanId) ?? { notes: data.bag, process: data.process });
    input("spot-x").value = String(x * 100);
    input("spot-y").value = String(y * 100);
    showDecimals();
    recipeMessage("");
    showRecipes();
    form.querySelector("details")!.open = !!(id && (data.bag || data.recipe || data.paid || data.date));
    view.find("form-title").textContent = id ? "Edit coffee" : "Log a coffee";
    view.find("form-save").firstElementChild!.textContent = id ? "Save changes" : "Save coffee";
    message("");
    showPer100();
  };
  const openForm = () => {
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  const read = () => ({
    bean,
    ...Object.fromEntries(FIELDS.map((field) => [field, input(field).value.trim()])),
    ...Object.fromEntries(Object.keys(CHOICES).map((name) => [name, radio(name).value])),
    mine: readScore("mine"),
    spot: placed ? [Number(input("spot-x").value) / 100, Number(input("spot-y").value) / 100] : null,
    r: { ...first, ...Object.fromEntries(ASPECTS.map(([aspect]) => [aspect, readScore(aspect)])) },
  }) as Omit<Rating, "id" | "at" | "price">;

  const store = (rating: Rating) => {
    view.state.ratings = [...view.state.ratings.filter((item) => item.id !== rating.id), rating]
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    refresh();
  };
  const refresh = () => {
    view.draw();
    const roasters = [...new Set([...view.state.ratings, ...view.beans].map((item) => item.roaster).filter(Boolean))].sort();
    paint(view.find("form-roasters"), roasters.map((value) => html`<option>${value}</option>`));
  };

  form.addEventListener("input", (event) => {
    showPer100();
    const field = event.target as HTMLInputElement;
    if (field.name.endsWith("-decimals")) field.value = field.value.replace(/\D/g, "");
    // A new whole number starts without decimals.
    else if (SCORES.includes(field.name)) decimals(field.name).value = "";
    else if (field.name.startsWith("spot-")) placed = true;
    showDecimals();
  });
  view.find("form-clear").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = view.find<HTMLButtonElement>("form-save");
    if (save.disabled) return;
    const rating = read();
    if (!rating.name) {
      message("Give the coffee a name first.");
      input("name").focus();
      return;
    }
    if (!rating.date && !editing) {
      const now = new Date();
      rating.date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
    }
    save.disabled = true;
    message("Saving…");
    try {
      const data = await (editing ? send("PUT", `/ratings/${editing}`, rating) : send("POST", "/ratings", rating));
      fill({});
      store(data.rating);
      dialog.close();
      say(data.rating.mine ? `Saved ${data.rating.name}` : `Saved ${data.rating.name}. Add my score so predictions can learn from it.`);
    } catch (error) {
      message(`${(error as Error).message} Your entry is still in the form.`);
    }
    save.disabled = false;
  });

  // Buttons inside the cards
  view.owner = {
    beanActions: (item: Bean, logs: Rating[]) => {
      const unscored = logs.find((rating) => !rating.mine);
      return unscored
        ? html`<button type="button" class="coffee-button is-main" data-edit="${unscored.id}">Add score</button>`
        : html`<button type="button" class="coffee-button is-main" data-rate="${item.id}">${logs.length ? "Rate again" : "Rate it"}</button>`;
    },
    removeAction: (item: Bean) => html`<button type="button" class="coffee-button" data-remove="${item.id}">Remove bean</button>`,
    ratingActions: (rating: Rating) => html`
      <button type="button" class="coffee-button is-main" data-edit="${rating.id}">${score(rating) !== null ? "Edit" : "Rate"}</button>
      <button type="button" class="coffee-button" data-delete="${rating.id}">Delete</button>`,
  };
  root.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button");
    if (!button) return;
    const { rate, remove, edit, delete: discard } = button.dataset;
    const item = view.beans.find((entry) => entry.id === (rate ?? remove));
    const rating = view.state.ratings.find((entry) => entry.id === (edit ?? discard));

    if (rate && item) {
      fill({ name: item.name, roaster: item.roaster, process: item.process, bag: item.notes }, "", item.id);
      openForm();
    } else if (edit && rating) {
      fill(rating, rating.id, rating.bean);
      openForm();
    } else if (remove && item) {
      attempt(async () => {
        await send("DELETE", `/beans/${item.id}`);
        view.closeBean();
        view.state.removed[item.id] = 1;
        refresh();
        say(`Removed ${item.name}`, async () => {
          await send("PUT", `/beans/${item.id}`);
          delete view.state.removed[item.id];
          refresh();
        });
      });
    } else if (discard && rating) {
      attempt(async () => {
        await send("DELETE", `/ratings/${rating.id}`);
        view.closeBean();
        view.state.ratings = view.state.ratings.filter((entry) => entry.id !== rating.id);
        if (editing === rating.id) fill({});
        refresh();
        say(`Deleted ${rating.name}`, async () => store((await send("PUT", `/ratings/${rating.id}`, rating)).rating));
      });
    }
  });

  // Settings: swap the read-only lists for selects
  const settings = (listId: string, items: [string, string][], current: () => Record<string, unknown>, change: (key: string, value: number) => Promise<unknown>) => {
    const grid = document.createElement("div");
    grid.className = "coffee-settings";
    paint(grid, items.map(([id, label]) => html`<label class="coffee-field"><span>${label}</span>
      <select data-key="${id}">${[0, 1, 2, 3].map((value) => html`<option value="${value}">×${value}</option>`)}</select></label>`));
    const show = () => grid.querySelectorAll("select").forEach((select) => (select.value = String(current()[select.dataset.key!])));
    show();
    slot(`#${listId}`).replaceWith(grid);
    let queue = Promise.resolve();
    grid.addEventListener("change", (event) => {
      const select = event.target as HTMLSelectElement;
      const key = select.dataset.key!;
      const before = current()[key] as number;
      queue = queue.then(() => attempt(async () => {
        try {
          await change(key, Number(select.value));
        } catch (error) {
          select.value = String(before);
          throw error;
        }
        view.draw();
      }));
    });
  };
  settings("match-settings", FEATURES, () => view.state.match, async (key, value) => {
    view.state.match = (await send("PUT", "/settings/match", { ...view.state.match, [key]: value })).value;
  });

  // Export and log out
  view.find("owner-export").addEventListener("click", () =>
    attempt(async () => {
      const data = await send("GET", "/export");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      link.download = `coffee-bank-${data.exportedAt.slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    })
  );
  view.find("owner-logout").addEventListener("click", () =>
    attempt(async () => {
      await send("POST", "/logout");
      location.reload();
    })
  );

  fill({});
  refresh();
}
