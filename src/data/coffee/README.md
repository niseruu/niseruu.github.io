# Coffee Bank

The page is `/tools/coffee`. Beans are JSON files in this folder. Ratings, settings and removed beans live in the Cloudflare D1 database `coffee-bank`.

## Add a roaster

1. Put one JSON file in `src/data/coffee/beans/`, e.g. `my-roaster.json`. It holds a list of beans.
2. Put its photos in `src/assets/coffee/`, as `.webp`.
3. Run `npm run build`. It stops with a clear message if an id is invalid or used twice.

```json
[
  {
    "id": "my-roaster-gayo-honey",
    "name": "Gayo Honey",
    "roaster": "My Roaster",
    "series": "Filter roast",
    "process": "Anaerobic honey",
    "family": "Honey",
    "masl": "1500-1700",
    "region": "Bener Meriah, Aceh",
    "farm": "",
    "producer": "",
    "variety": "Bourbon",
    "notes": "Peach, Honey, Black Tea",
    "packs": [{ "g": 100, "p": 105000 }, { "g": 200, "p": 159000 }],
    "url": "https://example.com/gayo-honey",
    "img": "my-roaster-gayo-honey.webp"
  }
]
```

- `id`, `name` and `roaster` are required. Ids use lowercase letters, digits and hyphens. Never change one later: ratings link to it.
- `family` fills the Process filter, so reuse an existing value where one fits.
- `notes` is separated by commas. The match prediction reads it, along with `process`, `masl` and `region`. If a note is new, see [Tasting notes](#tasting-notes).
- `packs` holds grams (`g`) and the price in rupiah (`p`).

## Tasting notes

Predictions compare tasting notes by flavour. `notes.json` describes each note in a few words, and `note-similarity.json` holds how alike they are, from 0 to 100. Notes with the same description count as the same flavour. `npm run test:coffee` names any bean note that is missing.

To add one, put it in `notes.json`, describe the flavour (not the word itself), then run this and commit both files. It needs [uv](https://docs.astral.sh/uv/), and downloads a 23 MB text-similarity model the first time. The site never runs the model, it only reads the numbers.

```bash
npm run coffee:notes
```

## Photos

The photos belong to the roasters. They are published while `SHOW_ROASTER_PHOTOS` in `config.ts` is `true`. If a roaster asks for theirs to come down, delete those files from `src/assets/coffee/`: the cards fall back to a placeholder. Set the flag to `false` to publish no photo at all.

## Roaster logos

The logo at the top right of a card comes from `src/assets/coffee/logos/`. To add one, put a transparent `.webp` with a dark outline there, about 160 px high, and add the roaster's name to `logos.ts`, spelled as in the bean file. A roaster without a logo shows none.

## First-time setup

Create the database and paste the printed id into `database_id` in `wrangler.toml`:

```bash
npx wrangler@4 d1 create coffee-bank
```

Create the tables, then load the first ratings. The seed only ever loads once, so running it again changes nothing.

```bash
npm run coffee:migrate -- --remote
npm run coffee:seed -- --remote
```

Set the two secrets (the passphrase needs at least 12 characters, the session key at least 20). Find the project name with `npx wrangler@4 pages project list`.

```bash
npx wrangler@4 pages secret put COFFEE_PASSPHRASE --project-name <project>
npx wrangler@4 pages secret put COFFEE_SESSION_KEY --project-name <project>
```

Secrets take effect on the next deployment. Log in at `/tools/coffee/login`. A session lasts 7 days, and changing either secret ends every session.

## Local preview

Put `COFFEE_PASSPHRASE=...` and `COFFEE_SESSION_KEY=...` in `.dev.vars` (ignored by git), then:

```bash
npm run coffee:migrate -- --local
npm run coffee:seed -- --local
npm run coffee:preview
```

`npm run dev` shows the beans but not the ratings, because it doesn't run the functions. Run the tests with `npm run test:coffee`.

## Backups and removed beans

In the export and the database, `mine` is my score. The six parts of Quality are `aroma`, `flavor`, `finish` (aftertaste), `acid`, `sweet` and `body` (mouthfeel). 0 means not scored. `spot` is the place on the coffee map, from -1 to 1: acidity leads to sweetness leads, then delicate to intense. It is `null` until I place the coffee, and the page then guesses it from the bag (`src/scripts/coffee/map.ts`).

`fruit` and `clean` (bitterness the other way round: 5 is not bitter) are from the first form. They only count in the Quality of coffees that don't have all six parts yet. Saved recipes are the `recipes` setting. A `weights` setting from that time may still be there, and nothing reads it.

Ratings live in `coffee_ratings_v2`. The older `coffee_ratings` table is only a copy from before scores had decimals.

**Export JSON** on the page (owner only) downloads the ratings, settings and removed beans. To bring back a removed bean after its Undo button is gone:

```bash
npx wrangler@4 d1 execute coffee-bank --remote --command "DELETE FROM coffee_removed_beans WHERE id = 'the-bean-id'"
```
