# Chalkstream Watch

[Open Chalkstream Watch](https://charliercooper00.github.io/chalkstream-watch/) · River conditions, updated hourly

A mobile-friendly environmental data prototype for exploring river conditions around Salisbury and west Hampshire, with an experimental private fishing diary. It brings Environment Agency observations together for the Hampshire Avon, Nadder, Wylye, Bourne, Ebble, Test and Itchen and provides a foundation for a more fishing-focused product.

**Status: prototype, not a safety service.** The public conditions page is live on GitHub Pages and refreshed hourly by a scheduled workflow. The diary has been tested against a private Supabase project but is not ready for real personal records or public use. The diary on the published site is for invited test accounts only.

| Rivers | Diary | Look back |
| --- | --- | --- |
| <img src="docs/screenshots/rivers.png" width="250" alt="River levels on the Test, with a seven-day chart for Longbridge"> | <img src="docs/screenshots/diary.png" width="250" alt="A diary entry with the weather and river levels during the trip"> | <img src="docs/screenshots/look-back.png" width="250" alt="A year of catches as a monthly chart and a calendar"> |

River readings are real, from 30 December 2026. The diary trips and their weather are made-up examples.

## What it demonstrates

- A Python collector retrieves and validates station metadata, levels and flows from two Environment Agency APIs. Requests have bounded retries; earlier cached observations are labelled when a refresh fails.
- A centrally generated JSON snapshot serves all visitors, avoiding separate requests to the upstream APIs for each user. Each observation retains its timestamp, units and source.
- A responsive browser interface filters seven rivers and plots 24-hour, seven-day or 28-day histories, including separate instantaneous and daily-mean flow series. Chart lines break across gaps; actual coverage is shown. Each current reading is marked rising, steady or falling against the day before, and low, normal or high against the Environment Agency's typical range where one exists. Each river has a five-day rain forecast from Open-Meteo.
- Flow gauges say whether the river is low, normal or high for the time of year, against daily records that mostly go back to 1985. Six rivers also have a short outlook: whether flow is likely to rise over the next few days. It is a ridge regression on recent flow, recent rain and forecast rain, fitted on 1985 to 2023. On 2024 to 2026, using the rain forecasts made at the time, "likely to rise" was right 72% to 91% of the time and "no real rise" 92% to 95%, with errors 17% to 30% smaller than assuming no change. The Wylye did not pass and is left out. See `research/build_river_model.py`.
- Each river shows whether any of its storm overflows are discharging now or did in the last two days, from Wessex Water's and Southern Water's live feeds (CC BY 4.0). `data/overflows.json` matches 93 overflows to the seven rivers. It never says the water is clean: only that no discharge was reported.
- A trip can keep a pin, from the phone's location or a tap on a small river map that works without signal. It is private like the rest of the trip.
- Any trip can be turned into a picture to share, drawn on the phone, with the place, notes, river map and a photo optional. `river-shapes.mjs` holds the river lines, from Environment Agency water body data.
- A short tour points out the buttons on the first visit to each tab. Help shows it again, answers common questions and, for people who are signed in, opens a ready-written email for reporting a problem. The address is a row in the `app_settings` table, so it is not in the public code.
- A trip can have up to three photos. The phone shrinks them to about 1600 pixels, which also drops hidden details such as location, and keeps them until they can be sent to a private Supabase Storage bucket. Each account can reach only its own folder.
- An experimental diary uses Supabase Auth, PostgreSQL row-level security and a per-user IndexedDB outbox. Favourites and diary entries are separate from the shared environmental snapshot. The code includes a database migration and isolation test script.
- The page has two tabs, Rivers and Diary. `design/make_knit.py` (needs `fonttools` and `brotli`) draws the logo and the knitted heading font in `icons/`.
- Once a synced trip is over, the app adds the river levels at the time (from its own snapshot, for trips in the last 28 days) and a weather summary. Weather comes from the [Open-Meteo](https://open-meteo.com/) API, which is free for non-commercial use and licensed CC BY 4.0. It is a model estimate for one fixed point per river. The browser sends only that point and the dates. **Look back** charts the diary by month, day, river and conditions.

## Architecture

```text
EA flood-monitoring + Hydrology APIs
        │
        ▼
Python collector ── validation, retries, cache ──▶ public JSON snapshot
                                                     │
                                          static HTML / CSS / JavaScript
                                                     │
                       experimental diary: Supabase Auth + PostgreSQL RLS
                                                     │
                                         IndexedDB pending-trip outbox
```

[`publish.yml`](.github/workflows/publish.yml) runs the collector hourly and publishes the page and snapshot to GitHub Pages. To run it in a fork, enable Pages with **GitHub Actions** as the source. Snapshots are published as a site artifact, not committed, and nothing is written to a database. If a run fails, the site keeps its previous snapshot; if a single gauge fails, its last reading is reused and labelled **Earlier reading**. GitHub can delay scheduled runs, and turns schedules off after 60 days without repository activity. The copy in `data/` is a point-in-time example for local use. Each run also asks the diary database a harmless question, because Supabase pauses free projects after about a week without use. The page reports when it was collected and each reading's observation time.

## Run locally

Requires Python 3.10+ and a modern browser. No Python packages are needed for the conditions view. From this project's directory:

```sh
test -f config.js || cp config.example.js config.js
python3 -m http.server 8791 --bind 127.0.0.1
```

Open [http://127.0.0.1:8791/](http://127.0.0.1:8791/). The empty configuration keeps the private diary disabled while the conditions view remains available. A local web server is required; opening the HTML file directly is not supported. To refresh the snapshot, run `python3 collector.py` in a second terminal with internet access, then reload the page. The collector retains the previous snapshot if the overall run fails.

The published site switches the diary on only when the repository variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are both set under **Settings → Secrets and variables → Actions → Variables**. [`write_config.py`](write_config.py) refuses secret keys.

For private development only, `config.js` can contain a **publishable** Supabase key and project URL. It is ignored by Git. Never put a secret or service-role key in browser-side code. Configure an isolated test project, disable public signup, apply the migration, configure email and redirects, and complete the security tests before use. The bundled Supabase JavaScript client is MIT licensed; see [its licence](vendor/SUPABASE-LICENSE).

## Tests and current evidence

```sh
python3 -m unittest discover -s tests -v
node --test tests/diary-core.test.mjs tests/freshness.test.mjs
node --check app.js && node --check freshness.js && node --check diary.mjs && node --check service-worker.js
```

The latest local run passed **31 Python collector tests**, **4 configuration tests**, **44 JavaScript diary tests**, **11 freshness tests** and **40 database rule tests** on a local PostgreSQL. The migration was applied to a Supabase test project; selected database checks denied another user's reads, inserts and deletes. A test account signed in, favourites were added and removed, and a Safari test simulated an application-level connection failure: queued test trips survived a reload and each appeared once in the database after reconnecting. Test records were removed afterwards. A GitHub Actions workflow runs the Python, JavaScript and database rule checks on pushes and pull requests.

These results do **not** establish production security or complete offline support. A real network-loss test of the diary on a phone, cross-device testing, and an invitation-email test are outstanding. The two-account API check passed against the test project on 30 December 2026. Browser storage for unsent trips is unencrypted and relies on device security. Initial sign-in requires connectivity, favourites currently require connectivity, and synced trips are not cached for offline viewing. Trips can be edited, deleted and exported as CSV or JSON. Account deletion and email backups remain planned.

To check that two real accounts are kept apart, create two throwaway accounts in a test project, fill in `config.js`, and run `python3 supabase/tests/two_accounts.py`. It asks for both logins, tries to read and change the other account's records through the API, and removes its own test records afterwards.

## Data and limitations

The live page tracks 26 selected measures from the EA flood-monitoring and Hydrology APIs. The example snapshot in this repository holds 24 of them, collected on 30 December 2026 before the Stockbridge and Winchester gauges were added. The six Hydrology series in it (Avon, Nadder and Bourne flows) are earlier readings from 28 December, because that API refused the refresh. Availability varies by gauge and gaps can occur; a missing reading is not evidence of safe or dry conditions. River level is gauge-relative and should not be directly compared across gauges. Flow and level are distinct quantities. Some readings are unchecked and can be revised. No independent scientific validation or water-quality inference has been performed.

EA Hydrology returns some timestamps without an offset; the EA states its hydrological data are recorded in GMT year-round. The app interprets them as GMT and displays UK local time. The EA water day runs from 09:00 GMT to 09:00 GMT the next day; a daily mean is not an instantaneous reading. See the [EA GMT guidance](https://environment.data.gov.uk/support/faqs/275875350/275875667) and [water-day definition](https://environment.data.gov.uk/support/faqs/275875350/275875633).

The app uses Environment Agency flood and river level data from the [real-time data API (Beta)](https://environment.data.gov.uk/flood-monitoring/doc/reference) and the [Hydrology API](https://environment.data.gov.uk/hydrology/doc/reference), under the [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). See [DATA_AUDIT.md](DATA_AUDIT.md) for station selection, source details and coverage, and [ROADMAP.md](ROADMAP.md) for planned work.

## Copyright

© 2026 Charlie Cooper. All rights reserved. The code, design and artwork can be viewed here but not reused without permission. See [LICENSE](LICENSE), which also lists the data and library that belong to others.
