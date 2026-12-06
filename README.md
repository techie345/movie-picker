# Movie Picker

A small Next.js app that picks something to watch from your Jellyfin
library. Answer a few questions (genre, decade, minimum rating) and it
randomly suggests a **movie** or a **TV show** from the titles that match —
with the matches also grouped by genre, decade, and rating for context.

Titles you mark as watched are remembered in your browser and excluded
from future suggestions.

## Features

- **Movies and TV shows** — toggle between the two; shows display their
  season count and status (Continuing/Ended) from Jellyfin.
- **Watched tracking (localStorage)** — "Mark as watched" on a pick saves
  it under `movie-picker:watched:v1` in the browser. Watched titles are
  sent to the pick API as exclusions, so they are not suggested again.
  The "Exclude watched" checkbox can be unticked to allow them back in.
- **Watched list panel** — shows everything you've marked watched
  (across both media types), with per-title remove and a clear-all
  action. Entries are stored only in this browser — they are not synced
  to Jellyfin or any server account, and clearing site data resets them.
- **Pick another** never repeats the previous title while other
  candidates match.

## Getting started

Requires Node.js 26+.

```bash
npm install
cp .env.example .env.local   # then fill in your Jellyfin details
npm run dev                  # http://localhost:3000
```

### Environment

Set these in `.env.local` (see `.env.example`):

| Variable              | Description                                             |
| --------------------- | ------------------------------------------------------- |
| `JELLYFIN_SERVER_URL` | Base URL of your Jellyfin server, e.g. `http://localhost:8096` |
| `JELLYFIN_API_KEY`    | API key from Jellyfin Dashboard → API Keys              |
| `JELLYFIN_USER_ID`    | _(Optional)_ restrict library queries to one user       |

The API key stays server-side; the browser only talks to this app's API
routes.

## Usage

1. Choose **Movies** or **TV Shows**.
2. Optionally pick genres, a decade, and a minimum community rating.
3. Hit **Pick a movie / Pick a show**.
4. Watch it, then **Mark as watched** — it will be excluded from future
   picks (and listed in the Watched panel, where you can undo it).

If every matching title is already watched, the app says so instead of
suggesting a repeat.

## API

- `GET /api/jellyfin/filters?type=movie|series` — filter options
  (genre/decade/rating counts) for a media type. `kind` is also accepted;
  the default is `movie`.
- `POST /api/jellyfin/pick` — body:
  `{ kind?, genres?, decade?, minRating?, excludeIds? }`
  (`type` is accepted as an alias for `kind`). Returns the pick plus
  match counts, the number of titles excluded via `excludeIds`, and
  matches grouped by genre/decade/rating.

## Project structure

```
src/
  app/
    page.tsx                       page shell
    api/jellyfin/filters/route.ts  thin route handler -> controller
    api/jellyfin/pick/route.ts     thin route handler -> controller
  components/
    MoviePicker.tsx                picker UI (filters, pick, watched list)
  lib/
    media.ts                       shared media types (client-safe)
    watched.ts                     localStorage watched store (React external store)
  server/
    controllers/                   HTTP layer: parse/validate -> service -> JSON
      filters.controller.ts
      pick.controller.ts
    services/
      media-picker.service.ts      filtering, exclusion, grouping, random pick
    jellyfin/
      jellyfin-client.ts           Jellyfin SDK config, library fetch, DTO mapping
```

## Scripts

```bash
npm run dev            # development server
npm run build          # production build
npm run start          # serve the production build
npm run lint           # ESLint
npm test               # Vitest suite (unit + component tests)
npm run test:coverage  # Vitest with coverage report
```

Tests live next to the code they cover (`*.test.ts(x)`): the watched
localStorage store, shared media helpers, the Jellyfin client (SDK
mocked), the picker service, the API controllers and route handlers,
and the `MoviePicker` component (fetch mocked, jsdom).

## Deployment

A `Dockerfile` (Node 26, standalone Next.js output) is included, and
pushes to `main` build and push `ghcr.io/<owner>/movie-picker` images
(`latest` + commit SHA) via GitHub Actions. Pull requests run lint,
test, and build checks. Pass the `JELLYFIN_*` variables to the container
at runtime.
