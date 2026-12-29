<p align="center">
  <img src="docs/logo.png" width="112" alt="Watch Tracker logo">
</p>

<h1 align="center">Watch Tracker</h1>

<p align="center">
  A Brave / Chrome extension that logs what I watch on FaselPlus by itself, keeps half-star ratings,
  tracks shows, anime and movie series, and recommends what to watch next. Everything stays in the browser.
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-ff2e88">
  <img alt="Vanilla JS" src="https://img.shields.io/badge/JavaScript-vanilla-b98cff">
  <img alt="No server" src="https://img.shields.io/badge/backend-none-5eead4">
  <img alt="Tests" src="https://github.com/qamarkadii/watch-tracker/actions/workflows/test.yml/badge.svg">
</p>

<!-- Add screenshots to docs/screenshots (see the list there), then uncomment:
<p align="center"><img src="docs/screenshots/demo.gif" width="720" alt="An episode being logged at 90%"></p>
| Library | Title page | Stats |
|---|---|---|
| ![](docs/screenshots/library.png) | ![](docs/screenshots/title.png) | ![](docs/screenshots/stats.png) |
| Calendar | Popup | Rate it |
| ![](docs/screenshots/calendar.png) | ![](docs/screenshots/popup.png) | ![](docs/screenshots/rate.png) |
-->

## Why

I watch shows, anime and films on one streaming site that has no ratings, no "what did I finish" list and no
recommendations. Instead of keeping a spreadsheet by hand, this extension watches the player and does it for me.

## Features

| | |
|---|---|
| **Automatic logging** | When a video passes 90%, the episode or film is saved. The site's player shows the title and "season x episode y" in Arabic or English; a small reader turns that into a show, season and episode. |
| **Library** | Watching, Finished, Dropped, Plan to watch, Not rated. Posters, genres and episode counts from TMDB (movies and shows) and AniList (anime), matched by fuzzy title search with a confidence threshold. |
| **Open on the site** | Press ▶ on a poster, pick or search result: the extension finds that title on the site, usually in a few seconds, and follows its play button. |
| **Search** | The search box covers your library first, then any other movie or show on TMDB, each with ▶ and "Plan to watch". |
| **Title pages** | Seasons and episodes with names and air dates; tick episodes one by one, a whole season, or "I've watched it all". |
| **Half-star ratings** | 0.5 to 5 stars, in the popup, on title pages, and in a card that pops up over the player when something ends. |
| **Movie series** | Harry Potter, Toy Story and any other TMDB collection: progress, next film, your average stars. |
| **For you** | Recommendations scored from your own ratings: a genre-taste profile (cosine similarity) plus how many of your liked titles point to each pick. Titles you've seen on the site get an "On FaselPlus" badge. |
| **Calendar** | Next episodes of what you're watching (TMDB season dates, AniList airing times) and new movies, shows and anime that month, with the ones that fit your taste highlighted. |
| **New episode alerts** | Twice a day, a Windows notification when a show you're watching gets a new episode. |
| **Stats** | Hours watched, a 6-month activity heatmap, genre and format donuts, when in the day you watch, rating spread, 12 badges, top-rated wall. |
| **History import** | Reads the site's own watch-history page to back-fill what you watched before installing. |
| **Backup** | Export and restore your library as JSON. The TMDB key is never included. |

## How it works

```mermaid
flowchart LR
  subgraph Site[FaselPlus tab]
    CS[content.js<br/>player at 90% · page reader<br/>history import · rate card]
  end
  CS -- watched / page info --> BG[background.js<br/>service worker]
  BG -- save --> ST[(chrome.storage.local)]
  BG -- match + details --> TMDB[TMDB API]
  BG -- match + details --> AL[AniList GraphQL]
  BG -- alarms every 12h --> N[Windows notifications]
  ST --> UI[Popup · Library · Calendar · Stats · Settings]
  UI -- season lists, new releases --> TMDB
  UI --> AL
```

- **No server, no account.** Data lives in `chrome.storage.local`; only title searches go to TMDB and AniList.
- **No background crawling.** Logging only reads pages you open. The one time the extension asks the site for more is when you press ▶ on a title whose page it doesn't know yet: it then reads the site's own Browse lists for that year until it finds the name.
- **Polite to the APIs.** AniList calls go through a queue (2.5 s apart, honours `Retry-After`); calendar data is cached for 12 hours.

## Project layout

```
manifest.json
src/
  reader/site-reader.js   the only file that knows how the site's pages look
  content.js              runs in the site's tabs: video progress, history import, rate card
  background.js           service worker: saving, details, plan joining, episode alerts
  db.js                   storage helpers
  meta/                   TMDB + AniList clients and title matching
  recs/                   recommendations, movie series, availability, calendar data
  popup/ library/ options/  the three pages (neon theme in shared.css, helpers in ui.js)
tests/                    reader fixtures + smoke checks with jsdom and fake APIs
tools/make-logo.py        draws the logo and icons (Pillow)
```

## Install (developer mode)

1. Download or clone this repo.
2. Open `brave://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
3. **Load unpacked** and pick the folder that holds `manifest.json`.
4. Open the extension's **Settings** and paste a free TMDB *API Read Access Token* (themoviedb.org > Settings > API) for posters and recommendations. Anime works without a key.

## Tests

```
npm install
npm test
```

Runs the page-reader fixtures, storage checks, the background worker (alerts, plan joining, ratings), the
history importer, the rate card, and renders every page in jsdom with fake TMDB/AniList answers.

## Credits

- This product uses the TMDB API but is not endorsed or certified by TMDB.
- Anime data from [AniList](https://anilist.co).
- Fonts: Inter and Chakra Petch (SIL Open Font License).
- Personal project, not affiliated with FaselPlus.
